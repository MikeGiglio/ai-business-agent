/**
 * Test del SERVIZIO DEI LOG (FASE 10) e della conservazione dell'audit. Tutto reale (PostgreSQL, server MCP,
 * harness) tranne il modello, che è il MockProvider con risposte scritte a mano.
 */
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AgentApiService } from '../../../src/server/agent-api/agent-api-service';
import { ConfirmationService } from '../../../src/server/confirmation/confirmation-service';
import type { DatabaseHandle } from '../../../src/server/db/connection';
import { agentMessages, aiCostReconciliations, auditLogs } from '../../../src/server/db/schema';
import type { SessionContext } from '../../../src/server/domain/context';
import { AgentHarness } from '../../../src/server/harness/agent-harness';
import { LogService } from '../../../src/server/logs/log-service';
import { McpToolGateway } from '../../../src/server/mcp-client/mcp-tool-gateway';
import { createMcpHttpHandler } from '../../../src/server/mcp-server/server';
import { MockProvider, type MockScript } from '../../../src/server/providers/mock-provider';
import { resolveModelConfig } from '../../../src/server/providers/registry';
import { issueMcpToken } from '../../../src/server/security/mcp-token';
import { AuditService } from '../../../src/server/services/audit-service';
import { createTestSession, pgErrorCode, testDb } from '../helpers';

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
afterAll(async () => {
  await h.pool.end();
});

function api(script: MockScript) {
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
    configuredProviders: new Set(),
    allowMockProvider: true,
  });
}

async function newCtx(): Promise<SessionContext> {
  const s = await createTestSession(h);
  return { sessionId: s.sessionId, userId: s.userId, role: 'operator', kind: 'test_sandbox', accessCodeId: null };
}

const body = (text: string) => ({
  text,
  clientRequestId: crypto.randomUUID(),
  provider: 'mock',
  modelId: 'mock-scripted',
});

async function run(a: AgentApiService, ctx: SessionContext, text: string) {
  const p = await a.prepare(ctx, body(text));
  if (p.kind !== 'new') throw new Error('atteso un run nuovo');
  return a.start(ctx, p);
}

const ORDER: MockScript = [
  { toolCalls: [{ name: 'check_stock', arguments: { items: [{ sku: 'MON-0001', quantity: 1 }] } }] },
  {
    toolCalls: [
      {
        id: 'c1',
        name: 'create_order',
        arguments: { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 1 }] },
      },
    ],
  },
  { text: '[SIMULATO] Ordine creato.' },
];

describe('LogService: esecuzioni', () => {
  it('conteggi, filtri e ricerca restano dentro la sessione', async () => {
    const ctx = await newCtx();
    const other = await newCtx();
    await run(
      api(() => ({ text: '[SIMULATO] ok' })),
      ctx,
      'domanda sul magazzino',
    );
    await run(api(ORDER), ctx, 'ordine in attesa'); // resta in attesa di conferma
    await run(
      api(() => ({ text: '[SIMULATO] altro' })),
      other,
      'di un altro',
    );

    const logs = new LogService(h.db);
    const counts = await logs.runCounts(ctx);
    expect(counts).toMatchObject({ tutti: 2, completati: 1, 'in-attesa': 1, fermati: 0, errori: 0 });
    expect((await logs.listRuns(ctx, { filter: 'in-attesa' })).runs.map((r) => r.title)).toEqual(['ordine in attesa']);
    expect((await logs.listRuns(ctx, { q: 'magazz' })).runs).toHaveLength(1);
    const all = await logs.listRuns(ctx);
    expect(all.total).toBe(2);
    expect(all.models).toEqual(['mock-scripted']);
  });

  it('dettaglio: passi, chiamate MCP, consumi e conferme dello stesso run; un’altra sessione non lo vede', async () => {
    const a = api(ORDER);
    const ctx = await newCtx();
    const out = await run(a, ctx, 'Ordina 1 MON-0001 per CUS-00017');
    await a.decide(ctx, out.pendingConfirmation!.confirmationId, { decision: 'approve' });

    const logs = new LogService(h.db);
    const d = await logs.runDetail(ctx, out.runId);
    expect(d).not.toBeNull();
    expect(d!.run.status).toBe('completed');
    expect(d!.steps.length).toBeGreaterThan(5);
    expect(d!.steps.map((s) => s.seq)).toEqual([...d!.steps.map((s) => s.seq)].sort((x, y) => x - y));
    // Chiamate MCP registrate dal server: lettura, anteprima della scrittura, esecuzione confermata.
    expect(d!.toolCalls.map((t) => `${t.tool}:${t.mode}:${t.outcome}`)).toEqual([
      'check_stock:execute:success',
      'create_order:preview:confirmation_required',
      'create_order:execute:success',
    ]);
    expect(d!.toolCalls.every((t) => t.correlationId?.startsWith(out.runId))).toBe(true);
    expect(d!.usage).toHaveLength(3); // tre chiamate al modello
    expect(d!.confirmations).toHaveLength(1);
    expect(d!.confirmations[0]!.status).toBe('consumed');
    expect(d!.run).not.toHaveProperty('errorMessageInternal');

    expect(await logs.runDetail(await newCtx(), out.runId)).toBeNull();
  });

  it('esportazione JSON: formato dichiarato, trascritto senza blocchi opachi del fornitore', async () => {
    const ctx = await newCtx();
    const out = await run(
      api(() => ({ text: '[SIMULATO] ok' })),
      ctx,
      'esporta questo',
    );
    // Simula un blocco "opaco" (es. ragionamento firmato) nel trascritto: non deve uscire nell'esportazione.
    await h.db.insert(agentMessages).values({
      sessionId: ctx.sessionId,
      conversationId: out.conversationId,
      runId: out.runId,
      seq: 99,
      role: 'assistant',
      content: [
        { type: 'provider_opaque', provider: 'anthropic', payload: { signature: 'segreta' } },
        { type: 'text', text: 'visibile' },
      ],
    });
    const data = await new LogService(h.db).exportRun(ctx, out.runId);
    expect(data!.format).toBe('ai-business-agent/run-export@1');
    const json = JSON.stringify(data);
    expect(json).not.toContain('provider_opaque');
    expect(json).not.toContain('segreta');
    expect(json).toContain('visibile');
  });
});

describe('LogService: chiamate MCP e consumi', () => {
  it('i conteggi delle chiamate MCP si sommano al totale', async () => {
    const a = api(ORDER);
    const ctx = await newCtx();
    await run(a, ctx, 'Ordina 1 MON-0001 per CUS-00017');
    const c = await new LogService(h.db).mcpCounts(ctx);
    expect(c.tutte).toBe(c.riuscite + c.conferme + c.errori);
    expect(c.conferme).toBe(1);
    const page = await new LogService(h.db).listMcpCalls(ctx, { filter: 'conferme' });
    expect(page.calls.map((x) => x.tool)).toEqual(['create_order']);
  });

  it('consumi: la sessione è una parte del totale globale; i totali sono la somma per modello', async () => {
    const ctx = await newCtx();
    await run(
      api(() => ({ text: '[SIMULATO] ok' })),
      ctx,
      'conta i token',
    );
    const logs = new LogService(h.db);
    const session = await logs.usageSummary(ctx, { scope: 'session', since: new Date(0) });
    const global = await logs.usageSummary(ctx, { scope: 'global', since: new Date(0) });
    expect(session.totals.calls).toBe(1);
    expect(global.totals.calls).toBeGreaterThanOrEqual(session.totals.calls);
    expect(session.totals.inputTokens).toBe(session.byModel.reduce((x, m) => x + m.inputTokens, 0));
    expect(session.byDay.reduce((x, d) => x + d.calls, 0)).toBe(session.totals.calls);
  });

  it('costi reali registrati accanto alla stima dello stesso fornitore e mese', async () => {
    await h.db.insert(aiCostReconciliations).values({
      provider: 'mock',
      period: '2026-11',
      realCostUsd: '0.000000',
      source: 'Test: nessun costo per il fornitore simulato',
    });
    const r = await new LogService(h.db).reconciliations();
    const row = r.find((x) => x.provider === 'mock' && x.period === '2026-11');
    expect(row).toMatchObject({ realCostUsd: 0, estimatedCostUsd: expect.any(Number) });
  });
});

describe('audit: conservazione di 90 giorni', () => {
  it('senza il job nessuno può cancellare; il job elimina solo le righe oltre i 90 giorni', async () => {
    const [old] = await h.db
      .insert(auditLogs)
      .values({ actorType: 'system', action: 'test.vecchia', occurredAt: new Date(Date.now() - 100 * 86_400_000) })
      .returning({ id: auditLogs.id });
    const [recent] = await h.db
      .insert(auditLogs)
      .values({ actorType: 'system', action: 'test.recente' })
      .returning({ id: auditLogs.id });

    // Cancellazione diretta, senza l'autorizzazione del job: il trigger del database la rifiuta.
    expect(await pgErrorCode(h.db.delete(auditLogs).where(eq(auditLogs.id, old!.id)))).toBe('42501');

    const purged = await AuditService.purgeExpired(h.db);
    expect(purged).toBeGreaterThanOrEqual(1);
    const left = await h.db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(sql`${auditLogs.id} IN (${old!.id}, ${recent!.id})`);
    expect(left.map((x) => x.id)).toEqual([recent!.id]);
    // L'autorizzazione valeva solo dentro la transazione del job: dopo, la riga recente resta protetta.
    expect(await pgErrorCode(h.db.delete(auditLogs).where(eq(auditLogs.id, recent!.id)))).toBe('42501');
  });
});
