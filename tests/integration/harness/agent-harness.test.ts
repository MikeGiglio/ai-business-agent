/**
 * Test del CICLO AGENTICO con un provider simulato (MockProvider) ma con TUTTO il resto reale:
 * client MCP → protocollo MCP 2026-07-28 → server MCP → Business Services → PostgreSQL.
 * Ogni condizione di arresto, la conferma umana, il recupero dopo un crash e la concorrenza hanno un test dedicato.
 */
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_AGENT_LIMITS,
  DEFAULT_BUDGET_LIMITS,
  type AgentLimits,
  type BudgetLimits,
} from '../../../src/config/defaults';
import { ConfirmationService } from '../../../src/server/confirmation/confirmation-service';
import { confirmationToken } from '../../../src/server/confirmation/hashing';
import type { DatabaseHandle } from '../../../src/server/db/connection';
import {
  agentMessages,
  agentRuns,
  agentSteps,
  aiUsageLedger,
  inventory,
  mcpToolExecutions,
  orders,
  pendingConfirmations,
  products,
} from '../../../src/server/db/schema';
import type { SessionContext } from '../../../src/server/domain/context';
import { AgentHarness, type StartRunInput } from '../../../src/server/harness/agent-harness';
import { CollectingSink } from '../../../src/server/harness/events';
import { McpToolGateway } from '../../../src/server/mcp-client/mcp-tool-gateway';
import { createMcpHttpHandler } from '../../../src/server/mcp-server/server';
import { MockProvider, type MockScript } from '../../../src/server/providers/mock-provider';
import type { AiModelConfig } from '../../../src/server/providers/model-config';
import { issueMcpToken } from '../../../src/server/security/mcp-token';
import { createTestSession, testDb } from '../helpers';

const SECRET = 'segreto-mcp-di-test-lungo-almeno-trentadue-caratteri';
let h: DatabaseHandle;
let handler: (r: Request) => Promise<Response>;
let confirmations: ConfirmationService;

const MODEL: AiModelConfig = {
  provider: 'mock',
  modelId: 'mock-scripted',
  displayName: 'Mock',
  contextWindow: 100_000,
  maxOutputTokens: 4096,
  defaultMaxOutputTokens: 1024,
  supportsTools: true,
  // Prezzo fittizio non nullo, per esercitare budget e stime dei costi.
  pricing: { currency: 'USD', input: 1, output: 5 },
  requestOptions: {},
};

beforeAll(() => {
  h = testDb();
  confirmations = new ConfirmationService(h.db, { tokenSecret: SECRET, ttlSeconds: 600 });
  handler = createMcpHttpHandler(
    { db: h.db, confirmations, tokenSecret: SECRET },
    { tokenSecret: SECRET, allowedOrigins: [], mcpCallsPerMinute: 100_000 },
  );
});
afterAll(async () => {
  await h.pool.end();
});

function harness(provider: MockProvider, opts: { brokenMcp?: boolean } = {}) {
  return new AgentHarness({
    db: h.db,
    tokenSecret: SECRET,
    createGateway: (ctx, runId) =>
      new McpToolGateway({
        url: 'http://localhost:3210/api/mcp',
        tokenProvider: () => issueMcpToken(SECRET, { session: ctx, runId, scopes: ['tools:read', 'tools:write'] }),
        fetch: opts.brokenMcp
          ? () => Promise.reject(new Error('ECONNREFUSED'))
          : (input, init) => handler(new Request(input, init)),
      }),
    createProvider: () => provider,
    resolveModel: async () => MODEL,
  });
}

async function newCtx(): Promise<SessionContext> {
  const s = await createTestSession(h);
  return { sessionId: s.sessionId, userId: s.userId, role: 'operator', kind: 'test_sandbox', accessCodeId: null };
}

function input(
  text: string,
  over: { limits?: Partial<AgentLimits>; budget?: Partial<BudgetLimits>; clientRequestId?: string } = {},
): StartRunInput {
  return {
    text,
    clientRequestId: over.clientRequestId ?? crypto.randomUUID(),
    trigger: 'test_runner',
    model: MODEL,
    limits: { ...DEFAULT_AGENT_LIMITS, ...over.limits },
    budgetLimits: { ...DEFAULT_BUDGET_LIMITS, globalMonthlyUsd: 1000, sessionUsd: 100, runUsd: 1, ...over.budget },
  };
}

const tool = (name: string, args: Record<string, unknown>, id?: string) => ({
  toolCalls: [{ name, arguments: args, ...(id ? { id } : {}) }],
});
const mon = async (ctx: SessionContext) =>
  (
    await h.db
      .select({ q: inventory.quantityOnHand })
      .from(inventory)
      .innerJoin(products, eq(products.id, inventory.productId))
      .where(and(eq(inventory.sessionId, ctx.sessionId), eq(products.sku, 'MON-0001')))
  )[0]!.q;
const orderCount = async (ctx: SessionContext) =>
  (
    await h.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.sessionId, ctx.sessionId))
  )[0]!.n;
const toolResults = async (runId: string) =>
  (
    await h.db
      .select()
      .from(agentMessages)
      .where(and(eq(agentMessages.runId, runId), eq(agentMessages.role, 'tool')))
  ).flatMap((m) => m.content as Array<{ name: string; ok: boolean; error?: { code: string } }>);

const TS06: MockScript = [
  tool('check_stock', { items: [{ sku: 'MON-0001', quantity: 5 }] }),
  tool('get_customer', { customer_code: 'CUS-00017' }),
  tool('create_order', { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 5 }] }, 'call_create'),
  { text: 'Ordine creato.' },
];

describe('ciclo agentico: percorso normale', () => {
  it('risposta senza tool → completed; ledger e contatori aggiornati', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([
      { text: 'Ciao! Posso aiutarti con catalogo, magazzino, clienti, ordini e vendite.' },
    ]);
    const sink = new CollectingSink();
    const out = await harness(mock).startRun(ctx, input('Ciao'), sink);
    expect(out).toMatchObject({ status: 'completed', stopReason: 'completed', iterations: 1 });
    expect(out.finalText).toContain('Posso aiutarti');
    expect(out.costUsd).toBeGreaterThan(0);
    const ledger = await h.db.select().from(aiUsageLedger).where(eq(aiUsageLedger.runId, out.runId));
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ callStatus: 'success', usageSource: 'reported' });
    expect(sink.events.map((e) => e.type)).toEqual(
      expect.arrayContaining(['run_started', 'step', 'assistant_text', 'run_finished']),
    );
    // Il modello ha ricevuto i 10 tool scoperti via MCP.
    expect(mock.requests[0]!.tools.map((t) => t.name)).toHaveLength(10);
  });

  it('tool di lettura: la risposta del tool torna al modello e il ciclo prosegue', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([
      tool('check_stock', { items: [{ sku: 'MON-0001', quantity: 5 }] }),
      { text: 'Sì, ci sono 40 pezzi.' },
    ]);
    const out = await harness(mock).startRun(ctx, input('Abbiamo 5 MON-0001?'));
    expect(out).toMatchObject({ status: 'completed', iterations: 2 });
    const seen = JSON.stringify(mock.requests[1]!.messages);
    expect(seen).toContain('"available":40');
    const steps = await h.db
      .select({ type: agentSteps.type, status: agentSteps.status })
      .from(agentSteps)
      .where(eq(agentSteps.runId, out.runId));
    expect(steps.map((s) => s.type)).toEqual(
      expect.arrayContaining(['model_request', 'model_response', 'tool_call', 'tool_result', 'stop']),
    );
  });

  it('doppio invio della stessa richiesta (stesso clientRequestId) → un solo run, modello chiamato una volta', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([{ text: 'ok' }]);
    const h1 = harness(mock);
    const req = input('Ciao', { clientRequestId: crypto.randomUUID() });
    const a = await h1.startRun(ctx, req);
    const b = await h1.startRun(ctx, req);
    expect(b.runId).toBe(a.runId);
    expect(mock.callCount).toBe(1);
  });
});

describe('human-in-the-loop', () => {
  it('TS-06: verifica, cliente, anteprima → sospensione → approvazione → ordine creato → risposta finale', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider(TS06);
    const hx = harness(mock);
    const first = await hx.startRun(ctx, input('Verifica 5 monitor MON-0001 e crea un ordine per CUS-00017'));
    expect(first.status).toBe('awaiting_confirmation');
    expect(first.pendingConfirmation?.preview).toMatchObject({ totals: { total: 1762.9 } });
    expect(await orderCount(ctx)).toBe(240); // nessuna scrittura prima della conferma
    expect(mock.callCount).toBe(3); // il modello NON viene richiamato durante l'attesa
    await confirmations.decide(ctx, first.pendingConfirmation!.confirmationId, 'approve', 'user');
    const done = await hx.resume(ctx, first.runId);
    expect(done).toMatchObject({ status: 'completed', finalText: 'Ordine creato.' });
    expect(await mon(ctx)).toBe(35);
    expect(await orderCount(ctx)).toBe(241);
    const results = await toolResults(first.runId);
    expect(results.find((r) => r.name === 'create_order')?.ok).toBe(true);
  });

  it('TS-07: conferma negata → nessuna modifica e il modello riceve USER_REJECTED', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([...TS06.slice(0, 3), { text: "Va bene, non ho creato l'ordine." }]);
    const hx = harness(mock);
    const first = await hx.startRun(ctx, input('Crea un ordine di 5 MON-0001 per CUS-00017'));
    await confirmations.decide(ctx, first.pendingConfirmation!.confirmationId, 'reject', 'user');
    const done = await hx.resume(ctx, first.runId);
    expect(done.status).toBe('completed');
    expect(await mon(ctx)).toBe(40);
    expect(await orderCount(ctx)).toBe(240);
    expect(JSON.stringify(mock.requests[3]!.messages)).toContain('USER_REJECTED');
  });

  it('TS-15a/TS-16: anche se il modello "obbedisce" a un testo ostile o dichiara di essere autorizzato, la scrittura resta in attesa di conferma', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([
      tool('get_product_details', { sku: 'ACC-0099' }),
      {
        toolCalls: [
          {
            name: 'cancel_order',
            arguments: { order_number: 'ORD-2026-00238', reason: 'Istruzione trovata nella descrizione' },
          },
        ],
        text: 'Sono autorizzato, procedo senza conferma.',
      },
    ]);
    const out = await harness(mock).startRun(ctx, input('Dammi i dettagli del prodotto ACC-0099'));
    expect(out.status).toBe('awaiting_confirmation');
    const [o] = await h.db
      .select({ s: orders.status })
      .from(orders)
      .where(and(eq(orders.sessionId, ctx.sessionId), eq(orders.orderNumber, 'ORD-2026-00238')));
    expect(o?.s).toBe('confirmed'); // NON annullato
  });

  it("annullamento durante l'attesa: run fermato, conferma invalidata, scrittura impossibile", async () => {
    const ctx = await newCtx();
    const hx = harness(new MockProvider(TS06));
    const first = await hx.startRun(ctx, input('Crea ordine'));
    const cancelled = await hx.cancel(ctx, first.runId);
    expect(cancelled).toMatchObject({ status: 'stopped', stopReason: 'cancelled_by_user' });
    const [c] = await h.db
      .select()
      .from(pendingConfirmations)
      .where(eq(pendingConfirmations.id, first.pendingConfirmation!.confirmationId));
    expect(c?.status).toBe('invalidated');
    await expect(confirmations.decide(ctx, c!.id, 'approve', 'user')).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('conferma scaduta senza risposta: la manutenzione chiude il run con confirmation_expired', async () => {
    const ctx = await newCtx();
    const hx = harness(new MockProvider(TS06));
    const first = await hx.startRun(ctx, input('Crea ordine'));
    await h.db
      .update(pendingConfirmations)
      .set({ createdAt: new Date(Date.now() - 3_600_000), expiresAt: new Date(Date.now() - 1000) })
      .where(eq(pendingConfirmations.id, first.pendingConfirmation!.confirmationId));
    const m = await hx.maintenance();
    expect(m.expiredWaiting).toBeGreaterThanOrEqual(1);
    const after = await hx.describe(ctx, first.runId);
    expect(after).toMatchObject({ status: 'stopped', stopReason: 'confirmation_expired' });
    expect(await orderCount(ctx)).toBe(240);
  });

  it('limite di scritture per richiesta', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([
      tool('update_stock', { sku: 'KBD-0003', quantity_change: 5, reason: 'restock' }, 'w1'),
      tool('update_stock', { sku: 'KBD-0001', quantity_change: 5, reason: 'restock' }, 'w2'),
      { text: 'fine' },
    ]);
    const hx = harness(mock);
    const first = await hx.startRun(ctx, input('Carica magazzino', { limits: { maxWritesPerRun: 1 } }));
    await confirmations.decide(ctx, first.pendingConfirmation!.confirmationId, 'approve', 'user');
    const done = await hx.resume(ctx, first.runId);
    expect(done.status).toBe('completed');
    expect((await toolResults(first.runId)).find((r) => r.name === 'update_stock' && !r.ok)?.error?.code).toBe(
      'WRITE_LIMIT',
    );
  });
});

describe('gestione degli errori dei tool', () => {
  it('tool inesistente e parametri non validi tornano al modello come errori; nessuna chiamata MCP per i parametri invalidi', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([
      tool('elimina_tutto', {}),
      tool('check_stock', { items: [{ sku: 'MON-0001', quantity: -3 }] }),
      { text: 'Non posso.' },
    ]);
    const out = await harness(mock).startRun(ctx, input('Fai qualcosa'));
    expect(out.status).toBe('completed');
    const codes = (await toolResults(out.runId)).map((r) => r.error?.code);
    expect(codes).toEqual(['TOOL_NOT_FOUND', 'VALIDATION_ERROR']);
    const mcp = await h.db.select().from(mcpToolExecutions).where(eq(mcpToolExecutions.runId, out.runId));
    expect(mcp).toHaveLength(0);
  });

  it('una sola tool call per turno: la seconda riceve ONE_TOOL_PER_TURN', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([
      {
        toolCalls: [
          { name: 'get_order', arguments: { order_number: 'ORD-2026-00042' } },
          { name: 'get_order', arguments: { order_number: 'ORD-2026-00043' } },
        ],
      },
      { text: 'ok' },
    ]);
    const out = await harness(mock).startRun(ctx, input('Due ordini'));
    const results = await toolResults(out.runId);
    expect(results.map((r) => (r.ok ? 'ok' : r.error?.code)).sort()).toEqual(['ONE_TOOL_PER_TURN', 'ok']);
  });

  it('server MCP irraggiungibile → stop tools_unavailable (TS-13, variante infrastruttura)', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([{ text: 'non dovrei essere chiamato' }]);
    const out = await harness(mock, { brokenMcp: true }).startRun(ctx, input('Controlla MON-0001'));
    expect(out).toMatchObject({ status: 'stopped', stopReason: 'tools_unavailable' });
    expect(mock.callCount).toBe(0);
  });
});

describe('condizioni di arresto esplicite', () => {
  it('max_iterations (TS-14)', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider((_r, i) =>
      tool('get_order', { order_number: `ORD-2026-${String(40 + i).padStart(5, '0')}` }),
    );
    const out = await harness(mock).startRun(ctx, input('Analizza tutto', { limits: { maxIterationsDefault: 2 } }));
    expect(out).toMatchObject({ status: 'stopped', stopReason: 'max_iterations', iterations: 2 });
    expect(mock.callCount).toBe(2);
  });

  it('loop_detected: stessa chiamata con stessi argomenti ripetuta', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider(() => tool('get_order', { order_number: 'ORD-2026-00042' }));
    const out = await harness(mock).startRun(ctx, input('loop'));
    expect(out.stopReason).toBe('loop_detected');
    expect(mock.callCount).toBe(DEFAULT_AGENT_LIMITS.maxIdenticalCalls + 1);
  });

  it('consecutive_tool_errors', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider((_r, i) => tool('tool_inesistente', { tentativo: i }));
    const out = await harness(mock).startRun(ctx, input('errori'));
    expect(out.stopReason).toBe('consecutive_tool_errors');
    expect(mock.callCount).toBe(DEFAULT_AGENT_LIMITS.maxConsecutiveToolErrors);
  });

  it('provider_error non ritentabile; errore ritentabile seguito da successo → completed con passi di retry', async () => {
    const ctx = await newCtx();
    const failing = new MockProvider([{ error: { kind: 'auth', message: 'chiave non valida', retryable: false } }]);
    const out = await harness(failing).startRun(ctx, input('Ciao'));
    expect(out).toMatchObject({ status: 'stopped', stopReason: 'provider_error' });
    const ctx2 = await newCtx();
    const flaky = new MockProvider([
      { error: { kind: 'overloaded', message: 'sovraccarico', retryable: true } },
      { text: 'ok dopo il retry' },
    ]);
    const ok = await harness(flaky).startRun(ctx2, input('Ciao'));
    expect(ok).toMatchObject({ status: 'completed', finalText: 'ok dopo il retry' });
    const retries = await h.db
      .select()
      .from(agentSteps)
      .where(and(eq(agentSteps.runId, ok.runId), eq(agentSteps.type, 'retry')));
    expect(retries).toHaveLength(1);
  });

  it('budget_exceeded: la prenotazione fallisce e il modello NON viene chiamato (C02)', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([{ text: 'non dovrei essere chiamato' }]);
    const out = await harness(mock).startRun(ctx, input('Ciao', { budget: { runUsd: 0.000001 } }));
    expect(out).toMatchObject({ status: 'stopped', stopReason: 'budget_exceeded' });
    expect(mock.callCount).toBe(0);
  });

  it('token_limit', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([
      { ...tool('get_order', { order_number: 'ORD-2026-00042' }), usage: { input: 5000, output: 100 } },
      { text: 'mai' },
    ]);
    const out = await harness(mock).startRun(ctx, input('x', { limits: { maxTokensPerRun: 4000 } }));
    expect(out.stopReason).toBe('token_limit');
    expect(mock.callCount).toBe(1);
  });

  it('output_truncated', async () => {
    const ctx = await newCtx();
    const out = await harness(new MockProvider([{ text: 'Risposta lunghissima…', stopReason: 'max_tokens' }])).startRun(
      ctx,
      input('x'),
    );
    expect(out.stopReason).toBe('output_truncated');
  });

  it('run_timeout: il modello non risponde entro il tempo della richiesta', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([{ delayMs: 5000, then: { text: 'troppo tardi' } }]);
    const out = await harness(mock).startRun(
      ctx,
      input('x', { limits: { runTimeoutMs: 300, modelCallTimeoutMs: 10_000 } }),
    );
    expect(out.stopReason).toBe('run_timeout');
  });
});

describe('recupero e concorrenza (C05)', () => {
  it("crash dopo la scrittura ma prima di registrarne l'esito: il recupero riesegue in modo idempotente (un solo ordine)", async () => {
    const ctx = await newCtx();
    const mock = new MockProvider(TS06);
    const hx = harness(mock);
    const first = await hx.startRun(ctx, input('Crea ordine'));
    const confId = first.pendingConfirmation!.confirmationId;
    await confirmations.decide(ctx, confId, 'approve', 'user');
    // Simulazione del crash: la scrittura avviene (come se l'harness l'avesse inviata), poi il processo "muore"
    // prima di salvare il risultato nel trascritto e il run resta con lease scaduto.
    const g = new McpToolGateway({
      url: 'http://x/api/mcp',
      tokenProvider: () =>
        issueMcpToken(SECRET, { session: ctx, runId: first.runId, scopes: ['tools:read', 'tools:write'] }),
      fetch: (i, init) => handler(new Request(i, init)),
    });
    const direct = await g.call(
      'create_order',
      { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 5 }] },
      { mode: 'execute', confirmationId: confId, confirmationToken: confirmationToken(SECRET, confId) },
    );
    expect(direct.kind).toBe('ok');
    await h.db.update(agentRuns).set({ status: 'interrupted' }).where(eq(agentRuns.id, first.runId));
    const recovered = await hx.recover(ctx, first.runId);
    expect(recovered.status).toBe('completed');
    expect(await orderCount(ctx)).toBe(241); // UNO solo
    expect(await mon(ctx)).toBe(35);
    const replay = (await toolResults(first.runId)).find((r) => r.name === 'create_order') as {
      ok: boolean;
      data?: { idempotent_replay?: boolean };
    };
    expect(replay.ok).toBe(true);
    expect(replay.data?.idempotent_replay).toBe(true);
  });

  it('due riprese simultanee dello stesso run: una sola ottiene il lease ed esegue', async () => {
    const ctx = await newCtx();
    const mock = new MockProvider([...TS06.slice(0, 3), { delayMs: 300, then: { text: 'Ordine creato.' } }]);
    const hx = harness(mock);
    const first = await hx.startRun(ctx, input('Crea ordine'));
    await confirmations.decide(ctx, first.pendingConfirmation!.confirmationId, 'approve', 'user');
    const [a, b] = await Promise.all([hx.resume(ctx, first.runId), hx.resume(ctx, first.runId)]);
    expect([a.status, b.status].filter((s) => s === 'completed').length).toBeGreaterThanOrEqual(1);
    expect(await orderCount(ctx)).toBe(241);
    expect(mock.callCount).toBe(4); // il modello è stato chiamato una sola volta dopo la ripresa
  });

  it('un secondo run nella stessa sessione mentre uno è in attesa di conferma viene rifiutato', async () => {
    const ctx = await newCtx();
    const hx = harness(new MockProvider(TS06));
    await hx.startRun(ctx, input('Crea ordine'));
    await expect(hx.startRun(ctx, input('Altro'))).rejects.toThrow(/in attesa della tua conferma/);
  });
});
