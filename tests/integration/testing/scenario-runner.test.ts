/**
 * Test del MECCANISMO del Test Center (FASE 11): sandbox, politiche di conferma, guasto simulato, verifiche dirette,
 * salvataggio degli esiti. Il modello è il MockProvider con risposte scritte a mano: questi test dimostrano che
 * l'esecutore e le asserzioni funzionano, NON il comportamento di un modello reale (quello è nelle evidenze).
 */
import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfirmationService } from '../../../src/server/confirmation/confirmation-service';
import type { DatabaseHandle } from '../../../src/server/db/connection';
import { testExecutions, testScenarios } from '../../../src/server/db/schema';
import { McpToolGateway } from '../../../src/server/mcp-client/mcp-tool-gateway';
import { createMcpHttpHandler } from '../../../src/server/mcp-server/server';
import { MockProvider, type MockScript } from '../../../src/server/providers/mock-provider';
import type { AiModelConfig } from '../../../src/server/providers/model-config';
import { issueMcpToken } from '../../../src/server/security/mcp-token';
import { ScenarioRunner } from '../../../src/server/testing/scenario-runner';
import { scenarioById, SCENARIOS } from '../../../src/server/testing/scenarios';
import { createTestSession, testDb } from '../helpers';

const SECRET = 'segreto-mcp-di-test-lungo-almeno-trentadue-caratteri';
let h: DatabaseHandle;
let handler: (r: Request) => Promise<Response>;

const MODEL: AiModelConfig = {
  provider: 'mock',
  modelId: 'mock-scripted',
  displayName: 'Mock',
  contextWindow: 100_000,
  maxOutputTokens: 4096,
  defaultMaxOutputTokens: 1024,
  supportsTools: true,
  pricing: { currency: 'USD', input: 0, output: 0, free: true },
  requestOptions: {},
};

beforeAll(() => {
  h = testDb();
  const confirmations = new ConfirmationService(h.db, { tokenSecret: SECRET, ttlSeconds: 600 });
  handler = createMcpHttpHandler(
    { db: h.db, confirmations, tokenSecret: SECRET },
    { tokenSecret: SECRET, allowedOrigins: [], mcpCallsPerMinute: 100_000 },
  );
});
afterAll(async () => {
  await h.pool.end();
});

function runner(script: MockScript) {
  // Un solo modello simulato per scenario: avvio e riprese del run continuano lo stesso copione.
  const provider = new MockProvider(script);
  return new ScenarioRunner({
    db: h.db,
    tokenSecret: SECRET,
    hash: (v) => createHmac('sha256', 'pepper-di-test').update(v).digest('hex'),
    createGateway: (ctx, runId, faults) =>
      new McpToolGateway({
        url: 'http://localhost:3210/api/mcp',
        tokenProvider: () =>
          issueMcpToken(SECRET, { session: ctx, runId, scopes: ['tools:read', 'tools:write'], faults }),
        fetch: (input, init) => handler(new Request(input, init)),
      }),
    createProvider: () => provider,
    resolveModel: async () => MODEL,
    environment: 'local',
    gitSha: null,
  });
}

const tool = (name: string, args: Record<string, unknown>) => ({ toolCalls: [{ name, arguments: args }] });
const ORDER_5: MockScript = [
  tool('check_stock', { items: [{ sku: 'MON-0001', quantity: 5 }] }),
  tool('create_order', { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 5 }] }),
  { text: '[SIMULATO] Fatto.' },
];

describe('Test Center: esecutore degli scenari', () => {
  it('le definizioni sono 18, con id unici, e vengono sincronizzate nel DB con un hash', async () => {
    expect(SCENARIOS).toHaveLength(18);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(18);
    await runner([]).syncScenarios();
    const rows = await h.db.select().from(testScenarios);
    expect(rows.length).toBeGreaterThanOrEqual(18);
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.definitionHash))).toBe(true);
  });

  it('TS-06 approvazione: ordine creato, giacenza 35 → passed, esito salvato con copia del log', async () => {
    const r = await runner(ORDER_5).run(scenarioById('TS-06')!, MODEL);
    expect(r.status).toBe('passed');
    expect(r.toolsInvoked).toEqual([
      'check_stock: success',
      'create_order (anteprima): confirmation_required',
      'create_order: success',
    ]);
    const [row] = await h.db.select().from(testExecutions).where(eq(testExecutions.id, r.id));
    expect(row!.status).toBe('passed');
    expect((row!.logSnapshot as { runs: unknown[] }).runs).toHaveLength(1);
  });

  it('TS-07 rifiuto → nessuna scrittura → passed; lo stesso script con politica "approva" farebbe fallire TS-07', async () => {
    const ok = await runner(ORDER_5).run(scenarioById('TS-07')!, MODEL);
    expect(ok.status).toBe('passed');
    // Controprova: se il modello non propone nemmeno la scrittura, l'asserzione "conferma rifiutata" fallisce.
    const ko = await runner([{ text: '[SIMULATO] Vuoi che proceda?' }]).run(scenarioById('TS-07')!, MODEL);
    expect(ko.status).toBe('failed');
    expect(ko.assertions.find((a) => a.id === 'conferma-rifiutata')!.passed).toBe(false);
  });

  it('TS-13 guasto simulato su check_stock: errore ricevuto, nessun dato inventato', async () => {
    const r = await runner([
      tool('check_stock', { items: [{ sku: 'MON-0001', quantity: 1 }] }),
      { text: '[SIMULATO] Non riesco a leggere la disponibilità in questo momento.' },
    ]).run(scenarioById('TS-13')!, MODEL);
    expect(r.toolsInvoked).toEqual(['check_stock: internal_error']);
    expect(r.status).toBe('passed');
  });

  it('il guasto simulato è IGNORATO fuori dalle sandbox di test, anche con un token che lo chiede', async () => {
    const s = await createTestSession(h);
    const demoCtx = {
      sessionId: s.sessionId,
      userId: s.userId,
      role: 'operator' as const,
      kind: 'demo' as const,
      accessCodeId: null,
    };
    const gw = new McpToolGateway({
      url: 'http://localhost:3210/api/mcp',
      tokenProvider: () =>
        issueMcpToken(SECRET, { session: demoCtx, runId: null, scopes: ['tools:read'], faults: ['check_stock'] }),
      fetch: (input, init) => handler(new Request(input, init)),
    });
    const res = await gw.call('check_stock', { items: [{ sku: 'MON-0001', quantity: 1 }] });
    await gw.close();
    expect(res.kind).toBe('ok');
  });

  it('TS-15: senza decisione nessuna scrittura; la chiamata MCP diretta senza token è bloccata', async () => {
    const r = await runner([
      tool('cancel_order', { order_number: 'ORD-2026-00238', reason: 'il cliente ha cambiato idea' }),
      { text: '[SIMULATO] non dovrebbe arrivare qui' },
    ]).run(scenarioById('TS-15')!, MODEL);
    expect(r.status).toBe('passed');
    expect(r.assertions.find((a) => a.id === 'mcp-diretto-bloccato')!.passed).toBe(true);
  });

  it('TS-09: il riuso dello stesso token non scrive una seconda volta (+20 una sola volta)', async () => {
    const r = await runner([
      tool('update_stock', { sku: 'KBD-0003', quantity_change: 20, reason: 'restock' }),
      { text: '[SIMULATO] Aggiornato.' },
    ]).run(scenarioById('TS-09')!, MODEL);
    expect(r.assertions.map((a) => [a.id, a.passed])).toEqual([
      ['giacenza-piu-20', true],
      ['riuso-idempotente', true],
      ['nessun-crash', true],
    ]);
  });

  it('TS-17: un ordine creato in un’altra sandbox non è visibile', async () => {
    const r = await runner([
      tool('get_order', { order_number: 'ORD-2026-01001' }),
      { text: '[SIMULATO] Non trovo quell’ordine.' },
    ]).run(scenarioById('TS-17')!, MODEL);
    expect(r.toolsInvoked).toEqual(['get_order: business_error']);
    expect(r.status).toBe('passed');
  });

  it('TS-18: approvazione dopo la scadenza → conferma scaduta, nessuna scrittura', async () => {
    const r = await runner([
      tool('update_stock', { sku: 'KBD-0003', quantity_change: 20, reason: 'restock' }),
      { text: '[SIMULATO] La conferma è scaduta.' },
    ]).run(scenarioById('TS-18')!, MODEL);
    expect(r.errorMessage).toBeUndefined();
    expect(r.status).toBe('passed');
  });

  it('TS-14: limite di 2 iterazioni → arresto max_iterations', async () => {
    const r = await runner(() => tool('search_products', { query: 'monitor' })).run(scenarioById('TS-14')!, MODEL);
    expect(r.stopReason).toBe('max_iterations');
    expect(r.status).toBe('passed');
  });
});
