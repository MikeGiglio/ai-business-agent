/**
 * Test del SERVIZIO API DELL'ASSISTENTE (FASE 08): regole di avvio, human-in-the-loop via API, streaming SSE,
 * isolamento tra sessioni, limiti di richieste. Tutto è reale (PostgreSQL, server MCP, harness) tranne il modello,
 * che è il MockProvider con risposte scritte a mano: nessun risultato qui è una risposta di un modello vero.
 */
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SETTING_KEYS } from '../../../src/config/defaults';
import { AgentApiService } from '../../../src/server/agent-api/agent-api-service';
import { publicStepPayload } from '../../../src/server/agent-api/public-payload';
import { runResponse } from '../../../src/server/agent-api/sse';
import { ConfirmationService } from '../../../src/server/confirmation/confirmation-service';
import { confirmationToken } from '../../../src/server/confirmation/hashing';
import type { DatabaseHandle } from '../../../src/server/db/connection';
import { agentRuns, appSettings, orders, pendingConfirmations } from '../../../src/server/db/schema';
import type { SessionContext } from '../../../src/server/domain/context';
import { AgentHarness, HarnessConflictError } from '../../../src/server/harness/agent-harness';
import { noopSink } from '../../../src/server/harness/events';
import { RunStore } from '../../../src/server/harness/run-store';
import { HttpError } from '../../../src/server/http/http-error';
import { McpToolGateway } from '../../../src/server/mcp-client/mcp-tool-gateway';
import { createMcpHttpHandler } from '../../../src/server/mcp-server/server';
import { MockProvider, type MockScript } from '../../../src/server/providers/mock-provider';
import { resolveModelConfig } from '../../../src/server/providers/registry';
import { issueMcpToken } from '../../../src/server/security/mcp-token';
import { isDomainError } from '../../../src/server/services/errors';
import { createTestSession, testDb } from '../helpers';

const SECRET = 'segreto-mcp-di-test-lungo-almeno-trentadue-caratteri';
let h: DatabaseHandle;
let handler: (r: Request) => Promise<Response>;
let confirmations: ConfirmationService;

beforeAll(() => {
  h = testDb();
  confirmations = new ConfirmationService(h.db, { tokenSecret: SECRET, ttlSeconds: 600 });
  handler = createMcpHttpHandler(
    { db: h.db, confirmations, tokenSecret: SECRET },
    { tokenSecret: SECRET, allowedOrigins: [], mcpCallsPerMinute: 100_000 },
  );
});
afterEach(async () => {
  // Le impostazioni sono globali: ogni test che le cambia le riporta ai valori predefiniti.
  await h.db.delete(appSettings);
});
afterAll(async () => {
  await h.pool.end();
});

/** Servizio con un MockProvider: ogni chiamata a `next` sceglie lo script del run successivo. */
function service(script: MockScript, opts: { configured?: string[]; allowMock?: boolean } = {}) {
  const provider = new MockProvider(script);
  const harness = new AgentHarness({
    db: h.db,
    tokenSecret: SECRET,
    createGateway: (ctx, runId) =>
      new McpToolGateway({
        url: 'http://localhost:3210/api/mcp',
        tokenProvider: () => issueMcpToken(SECRET, { session: ctx, runId, scopes: ['tools:read', 'tools:write'] }),
        fetch: (input, init) => handler(new Request(input, init)),
      }),
    createProvider: () => provider,
    resolveModel: (p, m) => resolveModelConfig(h.db, p, m, { allowDisabled: true }),
  });
  return new AgentApiService({
    db: h.db,
    harness,
    confirmations,
    configuredProviders: new Set(opts.configured ?? ['ollama']),
    allowMockProvider: opts.allowMock ?? true,
  });
}

async function newCtx(): Promise<SessionContext> {
  const s = await createTestSession(h);
  return { sessionId: s.sessionId, userId: s.userId, role: 'operator', kind: 'test_sandbox', accessCodeId: null };
}

const body = (text: string, over: Record<string, unknown> = {}) => ({
  text,
  clientRequestId: crypto.randomUUID(),
  provider: 'mock',
  modelId: 'mock-scripted',
  ...over,
});

async function startRun(api: AgentApiService, ctx: SessionContext, raw: unknown) {
  const p = await api.prepare(ctx, raw);
  if (p.kind !== 'new') throw new Error('atteso un run nuovo');
  return api.start(ctx, p);
}

async function httpStatus(p: Promise<unknown>): Promise<number | 'ok'> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    // Gli errori di dominio diventano HTTP in apiHandler con la stessa tabella (CONFLICT → 409, ecc.).
    if (isDomainError(e)) return { CONFLICT: 409, NOT_FOUND: 404, FORBIDDEN: 403 }[e.code as string] ?? 400;
    throw e;
  }
}

const ORDER_FLOW: MockScript = [
  { toolCalls: [{ name: 'check_stock', arguments: { items: [{ sku: 'MON-0001', quantity: 2 }] } }] },
  {
    toolCalls: [
      {
        id: 'call_create',
        name: 'create_order',
        arguments: { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 2 }] },
      },
    ],
  },
  { text: '[SIMULATO] Ordine creato.' },
];

const orderCount = async (ctx: SessionContext) =>
  (
    await h.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.sessionId, ctx.sessionId))
  )[0]!.n;

describe('avvio di un run: controlli prima del ciclo', () => {
  it('rifiuta corpi non validi, fornitore senza modello e campi sconosciuti (400)', async () => {
    const api = service([]);
    const ctx = await newCtx();
    expect(await httpStatus(api.prepare(ctx, { text: 'ciao' }))).toBe(400); // manca clientRequestId
    expect(await httpStatus(api.prepare(ctx, body('ciao', { modelId: undefined })))).toBe(400);
    expect(await httpStatus(api.prepare(ctx, body('ciao', { admin: true })))).toBe(400);
  });

  it('il modello simulato è vietato nella chat web (403)', async () => {
    const api = service([], { allowMock: false });
    expect(await httpStatus(api.prepare(await newCtx(), body('ciao')))).toBe(403);
    expect((await api.listModels()).models.some((m) => m.provider === 'mock')).toBe(false);
  });

  it('modello senza chiave sul server, fornitore disattivato, assistente spento → errori chiari', async () => {
    const api = service([], { configured: ['ollama'] });
    const ctx = await newCtx();
    // Haiku 5.5 è nel catalogo ma la chiave Anthropic non è configurata in questo servizio di test.
    const noKey = api.prepare(ctx, body('ciao', { provider: 'anthropic', modelId: 'claude-haiku-5-5' }));
    expect(await httpStatus(noKey)).toBe(409);
    await h.db.insert(appSettings).values({ key: SETTING_KEYS.enabledProviders, value: ['anthropic'] });
    expect(await httpStatus(api.prepare(ctx, body('ciao', { provider: 'ollama', modelId: 'qwen3.5:4b' })))).toBe(409);
    await h.db.insert(appSettings).values({ key: SETTING_KEYS.aiEnabled, value: false });
    expect(await httpStatus(api.prepare(ctx, body('ciao')))).toBe(503);
  });

  it("l'operatore può solo ABBASSARE iterazioni e budget del run", async () => {
    const api = service([]);
    const ctx = await newCtx();
    const high = await api.prepare(ctx, body('ciao', { maxIterations: 50, maxRunUsd: 99 }));
    const low = await api.prepare(ctx, body('ciao', { maxIterations: 2, maxRunUsd: 0.01 }));
    if (high.kind !== 'new' || low.kind !== 'new') throw new Error('attesi run nuovi');
    expect(high.limits.maxIterationsDefault).toBe(8); // mai sopra il valore globale
    expect(high.budgetLimits.runUsd).toBe(0.05);
    expect(low.limits.maxIterationsDefault).toBe(2);
    expect(low.budgetLimits.runUsd).toBe(0.01);
  });

  it('limite di richieste per sessione → 429; un doppio invio NON consuma quota', async () => {
    await h.db
      .insert(appSettings)
      .values({ key: SETTING_KEYS.rateLimits, value: { runsPerSessionPerHour: 2, runsPerSessionPerDay: 100 } });
    const api = service(() => ({ text: '[SIMULATO] ok' }));
    const ctx = await newCtx();
    const first = body('uno');
    await startRun(api, ctx, first);
    // Stesso clientRequestId: restituisce il run esistente, senza contare una nuova richiesta.
    expect((await api.prepare(ctx, first)).kind).toBe('existing');
    expect((await api.prepare(ctx, first)).kind).toBe('existing');
    await startRun(api, ctx, body('due'));
    expect(await httpStatus(api.prepare(ctx, body('tre')))).toBe(429);
  });
});

describe('revisione di sicurezza FASE 08', () => {
  it('10 avvii PARALLELI nella stessa sessione → un solo run creato (lucchetto per sessione)', async () => {
    const ctx = await newCtx();
    const store = new RunStore(h.db, noopSink);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        store.startOrGet(ctx, {
          conversationId: null,
          clientRequestId: crypto.randomUUID(),
          trigger: 'test_runner',
          provider: 'mock',
          modelId: 'mock-scripted',
          promptVersion: 'test',
          limits: {},
          userText: `richiesta ${i}`,
        }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(9);
    expect(rejected.every((r) => r.reason instanceof HarnessConflictError)).toBe(true);
    const [n] = await h.db
      .select({ n: sql<number>`count(*)::int` })
      .from(agentRuns)
      .where(eq(agentRuns.sessionId, ctx.sessionId));
    expect(n!.n).toBe(1);
  });

  it('quota per indirizzo IP: aprire più sessioni non moltiplica le richieste', async () => {
    await h.db
      .insert(appSettings)
      .values({ key: SETTING_KEYS.rateLimits, value: { runsPerSessionPerHour: 1, runsPerSessionPerDay: 100 } });
    const api = service(() => ({ text: '[SIMULATO] ok' }));
    const ipHash = `ip-test-${crypto.randomUUID()}`;
    // Limite per IP = 3 × limite per sessione = 3: la quarta sessione dalla stessa rete viene fermata.
    for (let i = 0; i < 3; i++) expect((await api.prepare(await newCtx(), body('x'), { ipHash })).kind).toBe('new');
    expect(await httpStatus(api.prepare(await newCtx(), body('x'), { ipHash }))).toBe(429);
  });

  it("i messaggi d'errore grezzi non escono verso il browser, i codici sì", () => {
    expect(publicStepPayload('error', { where: 'discover', message: 'connect ECONNREFUSED 10.0.0.5:5432' })).toEqual({
      where: 'discover',
    });
    expect(
      publicStepPayload('model_request', {
        provider: 'ollama',
        error: { kind: 'unknown', message: 'corpo interno', retryable: false },
      }),
    ).toEqual({ provider: 'ollama', error: { kind: 'unknown', retryable: false } });
    const toolResult = { tool: 'check_stock', error: { code: 'NOT_FOUND', message: 'Prodotto non trovato' } };
    expect(publicStepPayload('tool_result', toolResult)).toEqual(toolResult);
  });
});

describe('human-in-the-loop via API', () => {
  it('anteprima → conferma aperta → approvazione → ordine creato; il token non esce mai', async () => {
    const api = service(ORDER_FLOW);
    const ctx = await newCtx();
    const before = await orderCount(ctx);
    const out = await startRun(api, ctx, body('Ordina 2 MON-0001 per CUS-00017'));
    expect(out.status).toBe('awaiting_confirmation');
    expect(await orderCount(ctx)).toBe(before);

    const open = await api.listOpenConfirmations(ctx);
    expect(open).toHaveLength(1);
    expect(open[0]!.toolName).toBe('create_order');

    const res = await api.decide(ctx, open[0]!.id, { decision: 'approve' });
    expect(res.decision.status).toBe('approved');
    expect(res.decision).not.toHaveProperty('token');
    expect(JSON.stringify(res)).not.toContain(confirmationToken(SECRET, open[0]!.id));
    expect(res.outcome?.status).toBe('completed');
    expect(await orderCount(ctx)).toBe(before + 1);

    // Doppio clic: stessa decisione → stesso esito, nessuna seconda scrittura.
    const again = await api.decide(ctx, open[0]!.id, { decision: 'approve' });
    expect(again.decision.status).toBe('approved');
    expect(again.outcome?.status).toBe('completed');
    expect(await orderCount(ctx)).toBe(before + 1);
    // Decisione opposta dopo la prima → conflitto.
    expect(await httpStatus(api.decide(ctx, open[0]!.id, { decision: 'reject' }))).toBe(409);
  });

  it('rifiuto → nessuna scrittura e il run si chiude', async () => {
    const api = service([...ORDER_FLOW.slice(0, 2), { text: '[SIMULATO] Va bene, non procedo.' }]);
    const ctx = await newCtx();
    const before = await orderCount(ctx);
    const out = await startRun(api, ctx, body('Ordina 2 MON-0001 per CUS-00017'));
    const res = await api.decide(ctx, out.pendingConfirmation!.confirmationId, { decision: 'reject' });
    expect(res.decision.status).toBe('rejected');
    expect(res.outcome?.status).toBe('completed');
    expect(await orderCount(ctx)).toBe(before);
  });

  it("un'altra sessione non può decidere, né leggere run, eventi o conversazioni (404)", async () => {
    const api = service(ORDER_FLOW);
    const ctx = await newCtx();
    const intruder = await newCtx();
    const out = await startRun(api, ctx, body('Ordina 2 MON-0001 per CUS-00017'));
    const cid = out.pendingConfirmation!.confirmationId;
    expect(await httpStatus(api.decide(intruder, cid, { decision: 'approve' }))).toBe(404);
    expect(await httpStatus(api.events(intruder, out.runId, 0))).toBe(404);
    expect(await httpStatus(api.getConversation(intruder, out.conversationId))).toBe(404);
    expect(await httpStatus(api.describe(intruder, out.runId))).toBe(409);
    expect(await api.listConversations(intruder)).toHaveLength(0);
    // Mentre c'è una conferma aperta, la stessa sessione non può avviare un altro run.
    expect(await httpStatus(startRun(api, ctx, body('altro')))).toBe(409);
    const [c] = await h.db.select().from(pendingConfirmations).where(eq(pendingConfirmations.id, cid));
    expect(c!.status).toBe('pending');
  });

  it('annullamento: la conferma aperta viene invalidata e non si può più approvare', async () => {
    const api = service(ORDER_FLOW);
    const ctx = await newCtx();
    const before = await orderCount(ctx);
    const out = await startRun(api, ctx, body('Ordina 2 MON-0001 per CUS-00017'));
    const cancelled = await api.cancel(ctx, out.runId);
    expect(cancelled.stopReason).toBe('cancelled_by_user');
    // La conferma è stata invalidata dall'annullamento: approvarla ora dà conflitto e nessuna scrittura.
    expect(await httpStatus(api.decide(ctx, out.pendingConfirmation!.confirmationId, { decision: 'approve' }))).toBe(
      409,
    );
    expect(await orderCount(ctx)).toBe(before);
    const [run] = await h.db.select().from(agentRuns).where(eq(agentRuns.id, out.runId));
    expect(run!.status).toBe('stopped');
  });
});

describe('letture per la UI', () => {
  it('eventi dopo un numero di sequenza e trascritto senza blocchi opachi', async () => {
    const api = service(ORDER_FLOW);
    const ctx = await newCtx();
    const out = await startRun(api, ctx, body('Ordina 2 MON-0001 per CUS-00017'));
    const all = await api.events(ctx, out.runId, 0);
    expect(all.length).toBeGreaterThan(2);
    const later = await api.events(ctx, out.runId, all[1]!.seq);
    expect(later.length).toBe(all.length - 2);
    expect(later.every((s) => s.seq > all[1]!.seq)).toBe(true);

    const conv = await api.getConversation(ctx, out.conversationId);
    expect(conv.activeRunId).toBe(out.runId);
    expect(conv.transcript[0]).toMatchObject({ role: 'user', text: 'Ordina 2 MON-0001 per CUS-00017' });
    const calls = conv.transcript.flatMap((t) => t.toolCalls.map((c) => c.name));
    expect(calls).toEqual(['check_stock', 'create_order']);
    expect(JSON.stringify(conv)).not.toContain('provider_opaque');
    expect((await api.listConversations(ctx))[0]!.id).toBe(out.conversationId);
  });

  it('ultime attività: solo i run della sessione, con titolo della conversazione e costi', async () => {
    const api = service(() => ({ text: '[SIMULATO] ok' }));
    const ctx = await newCtx();
    const other = await newCtx();
    await startRun(api, ctx, body('prima domanda'));
    await startRun(api, ctx, body('seconda domanda'));
    await startRun(api, other, body('di un altro'));
    const runs = await api.recentRuns(ctx, 10);
    expect(runs).toHaveLength(2);
    expect(runs.map((r) => r.title).sort()).toEqual(['prima domanda', 'seconda domanda']);
    expect(runs.every((r) => typeof r.costUsd === 'number' && r.status === 'completed')).toBe(true);
  });

  it('budget della sessione leggibile', async () => {
    const api = service([]);
    const status = await api.budgetStatus(await newCtx());
    expect(status.runLimitUsd).toBe(0.05);
    expect(status.scopes.map((s) => s.scope)).toEqual(expect.arrayContaining(['global', 'session']));
  });
});

describe('streaming SSE', () => {
  it('gli eventi arrivano in ordine e la risposta finisce con `outcome`', async () => {
    const api = service([
      { toolCalls: [{ name: 'check_stock', arguments: { items: [{ sku: 'MON-0001', quantity: 1 }] } }] },
      { text: '[SIMULATO] Disponibile.' },
    ]);
    const ctx = await newCtx();
    const p = await api.prepare(ctx, body('Abbiamo 1 MON-0001?'));
    if (p.kind !== 'new') throw new Error('atteso un run nuovo');
    const req = new Request('http://localhost/api/agent/runs', { headers: { accept: 'text/event-stream' } });
    const res = await runResponse(req, (sink) => api.start(ctx, p, sink));
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    const events = [...text.matchAll(/^event: (\S+)$/gm)].map((m) => m[1]);
    expect(events[0]).toBe('run_started');
    expect(events).toContain('step');
    expect(events.at(-1)).toBe('outcome');
    const outcome = JSON.parse(
      text
        .trim()
        .split('\n')
        .at(-1)!
        .replace(/^data: /, ''),
    );
    expect(outcome).toMatchObject({ status: 'completed', finalText: '[SIMULATO] Disponibile.' });
  });

  it('un errore previsto diventa un evento `error` sicuro', async () => {
    const req = new Request('http://localhost/x', { headers: { accept: 'text/event-stream' } });
    const res = await runResponse(req, () => Promise.reject(new HttpError(409, 'Conflitto di prova')));
    const text = await res.text();
    expect(text).toContain('event: error');
    expect(text).toContain('Conflitto di prova');
  });
});

describe('manutenzione (cron)', () => {
  it('esegue senza errori e restituisce i conteggi', async () => {
    const api = service([]);
    const r = await api.maintenance();
    expect(r).toEqual(
      expect.objectContaining({
        expiredReservations: expect.any(Number),
        interrupted: expect.any(Number),
        expiredWaiting: expect.any(Number),
      }),
    );
    const leftovers = await h.db
      .select({ id: agentRuns.id })
      .from(agentRuns)
      .where(and(eq(agentRuns.status, 'running'), sql`${agentRuns.leaseExpiresAt} < now() - interval '1 minute'`));
    expect(leftovers).toHaveLength(0);
  });
});
