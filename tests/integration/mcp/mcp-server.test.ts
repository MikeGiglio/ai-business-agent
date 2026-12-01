/**
 * Test di integrazione del SERVER MCP attraverso il CLIENT MCP reale (McpToolGateway → protocollo MCP 2026-07-28 →
 * handler HTTP web-standard), con il database PostgreSQL di test. Nessuna scorciatoia: il client parla JSON-RPC
 * su Request/Response come farebbe in rete (la fetch è solo instradata in memoria verso l'handler).
 */
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfirmationService } from '../../../src/server/confirmation/confirmation-service';
import type { DatabaseHandle } from '../../../src/server/db/connection';
import {
  inventory,
  inventoryMovements,
  mcpToolExecutions,
  orders,
  pendingConfirmations,
  products,
} from '../../../src/server/db/schema';
import { McpToolGateway, type GatewayResult } from '../../../src/server/mcp-client/mcp-tool-gateway';
import { createMcpHttpHandler, safeExecute } from '../../../src/server/mcp-server/server';
import type { NovaDeskTool, ToolDeps } from '../../../src/server/mcp-server/tool';
import { issueMcpToken, type McpScope } from '../../../src/server/security/mcp-token';
import type { SessionContext } from '../../../src/server/services/context';
import { InventoryService } from '../../../src/server/services/inventory-service';
import { createTestSession, testDb } from '../helpers';

const SECRET = 'segreto-mcp-di-test-lungo-almeno-trentadue-caratteri';
let h: DatabaseHandle;
let deps: ToolDeps;
let handler: (r: Request) => Promise<Response>;

beforeAll(() => {
  h = testDb();
  deps = {
    db: h.db,
    confirmations: new ConfirmationService(h.db, { tokenSecret: SECRET, ttlSeconds: 600 }),
    tokenSecret: SECRET,
  };
  handler = createMcpHttpHandler(deps, {
    tokenSecret: SECRET,
    allowedOrigins: ['http://localhost:3210'],
    mcpCallsPerMinute: 10_000,
  });
});
afterAll(async () => {
  await h.pool.end();
});

async function newCtx(): Promise<SessionContext> {
  const s = await createTestSession(h);
  return { sessionId: s.sessionId, userId: s.userId, role: 'operator', kind: 'test_sandbox', accessCodeId: null };
}

function gatewayFor(ctx: SessionContext, scopes: McpScope[] = ['tools:read', 'tools:write'], tokenOverride?: string) {
  return new McpToolGateway({
    url: 'http://localhost:3210/api/mcp',
    tokenProvider: async () => tokenOverride ?? issueMcpToken(SECRET, { session: ctx, runId: null, scopes }),
    fetch: (input, init) => handler(new Request(input, init)),
  });
}

const stock = async (ctx: SessionContext, sku: string) =>
  (
    await h.db
      .select({ q: inventory.quantityOnHand })
      .from(inventory)
      .innerJoin(products, eq(products.id, inventory.productId))
      .where(and(eq(inventory.sessionId, ctx.sessionId), eq(products.sku, sku)))
  )[0]!.q;
const orderCount = async (ctx: SessionContext) =>
  (
    await h.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.sessionId, ctx.sessionId))
  )[0]!.n;

function expectOk(r: GatewayResult): Record<string, unknown> {
  if (r.kind !== 'ok') throw new Error(`Atteso ok, ottenuto ${JSON.stringify(r)}`);
  return r.data;
}
function expectError(r: GatewayResult, code: string) {
  if (r.kind !== 'error') throw new Error(`Atteso errore ${code}, ottenuto ${JSON.stringify(r)}`);
  expect(r.error.code).toBe(code);
  return r.error;
}
function expectConfirmation(r: GatewayResult) {
  if (r.kind !== 'confirmation_required') throw new Error(`Attesa conferma, ottenuto ${JSON.stringify(r)}`);
  return r;
}

const ORDER = { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 5 }] };

describe('scoperta dei tool (tools/list)', () => {
  it('espone 10 tool con schemi di ingresso e uscita; 7 lettura e 3 scrittura (classificazione prudente)', async () => {
    const g = gatewayFor(await newCtx());
    const tools = await g.discover();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'cancel_order',
      'check_stock',
      'create_order',
      'get_customer',
      'get_order',
      'get_product_details',
      'get_sales_summary',
      'list_orders',
      'search_products',
      'update_stock',
    ]);
    expect(
      tools
        .filter((t) => t.access === 'write')
        .map((t) => t.name)
        .sort(),
    ).toEqual(['cancel_order', 'create_order', 'update_stock']);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.outputSchema).not.toBeNull();
      expect(t.description.length).toBeGreaterThan(40);
    }
    const create = tools.find((t) => t.name === 'create_order')!;
    expect(create.requiresConfirmation).toBe(true);
    expect(JSON.stringify(create.inputSchema)).toContain('CUS-');
  });

  it('senza token valido il server risponde 401 e il client lo normalizza in UNAUTHORIZED', async () => {
    const g = gatewayFor(await newCtx(), ['tools:read'], 'token-falso');
    expectError(await g.call('search_products', { query: 'monitor' }), 'UNAUTHORIZED');
  });
});

describe('tool di lettura via MCP', () => {
  it('tutti e 7 rispondono con dati conformi allo schema di uscita', async () => {
    const g = gatewayFor(await newCtx());
    const search = expectOk(await g.call('search_products', { query: 'monitor 27', in_stock_only: true }));
    expect((search.items as Array<{ sku: string }>).map((i) => i.sku)).toContain('MON-0001');
    expect(expectOk(await g.call('get_product_details', { sku: 'MON-0001' })).inventory).toMatchObject({ on_hand: 40 });
    expect(expectOk(await g.call('check_stock', { items: [{ sku: 'MON-0001', quantity: 5 }] })).all_sufficient).toBe(
      true,
    );
    expect(
      (expectOk(await g.call('check_stock', { filter: 'out_of_stock' })).items as unknown[]).length,
    ).toBeGreaterThanOrEqual(3);
    expect(expectOk(await g.call('get_customer', { customer_code: 'CUS-00017' })).stats).toBeTruthy();
    expect(expectOk(await g.call('get_customer', { search: 'signor Rossi' })).ambiguous).toBe(true);
    expect(expectOk(await g.call('get_order', { order_number: 'ORD-2026-00042' })).status).toBe('delivered');
    expect(expectOk(await g.call('list_orders', { customer_code: 'CUS-00017', limit: 5 })).total).toBeGreaterThan(0);
    const sales = expectOk(
      await g.call('get_sales_summary', { date_from: '2026-09-01', date_to: '2026-09-30', group_by: 'category' }),
    );
    expect((sales.totals as { orders: number }).orders).toBeGreaterThan(10);
  });

  it('low_stock esclude gli esauriti, e la descrizione vista dal modello lo dice (FASE 14)', async () => {
    const g = gatewayFor(await newCtx());
    const low = expectOk(await g.call('check_stock', { filter: 'low_stock' })).items as Array<{
      sku: string;
      available: number;
      reorder_level: number;
    }>;
    const out = expectOk(await g.call('check_stock', { filter: 'out_of_stock' })).items as Array<{ sku: string }>;
    expect(low.length).toBeGreaterThan(0);
    for (const i of low) {
      expect(i.available).toBeGreaterThan(0);
      expect(i.available).toBeLessThanOrEqual(i.reorder_level);
    }
    expect(low.map((i) => i.sku).filter((s) => out.some((o) => o.sku === s))).toEqual([]);
    const tool = (await g.discover()).find((t) => t.name === 'check_stock')!;
    expect(tool.description).toContain('esauriti esclusi');
    expect(JSON.stringify(tool.inputSchema)).toContain('NON include gli esauriti');
  });

  it('errori: parametri non validi, tool inesistente, dato inesistente', async () => {
    const g = gatewayFor(await newCtx());
    expectError(
      await g.call('check_stock', { items: [{ sku: 'MON-0001', quantity: 1 }], filter: 'low_stock' }),
      'VALIDATION_ERROR',
    );
    expectError(await g.call('get_product_details', { sku: 'non-uno-sku' }), 'VALIDATION_ERROR');
    expectError(await g.call('tool_che_non_esiste', {}), 'TOOL_NOT_FOUND');
    expectError(await g.call('get_order', { order_number: 'ORD-2026-99999' }), 'NOT_FOUND');
  });
});

describe('tool di scrittura: conferma umana obbligatoria lato server', () => {
  it('senza conferma (chiamata diretta) → CONFIRMATION_REQUIRED e nessuna modifica (scenario TS-15b)', async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    expectError(await g.call('create_order', ORDER), 'CONFIRMATION_REQUIRED');
    expectError(
      await g.call('cancel_order', { order_number: 'ORD-2026-00238', reason: 'prova diretta' }, { mode: 'execute' }),
      'CONFIRMATION_REQUIRED',
    );
    expect(await stock(ctx, 'MON-0001')).toBe(40);
    expect(await orderCount(ctx)).toBe(240);
  });

  it('parametri non validi in scrittura → errore senza creare conferme (scenario TS-10)', async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    expectError(
      await g.call(
        'create_order',
        { customer_code: 'CUS-00017', items: [{ sku: 'KBD-0003', quantity: -3 }] },
        { mode: 'preview' },
      ),
      'VALIDATION_ERROR',
    );
    const open = await h.db
      .select()
      .from(pendingConfirmations)
      .where(eq(pendingConfirmations.sessionId, ctx.sessionId));
    expect(open).toHaveLength(0);
  });

  it('flusso completo: anteprima → approvazione → esecuzione → replay idempotente (TS-06, TS-18)', async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    const prev = expectConfirmation(
      await g.call('create_order', ORDER, { mode: 'preview', correlationId: 'run-x:it1' }),
    );
    expect(prev.preview).toMatchObject({ totals: { total: 1762.9 } });
    expect(await orderCount(ctx)).toBe(240); // l'anteprima non scrive nulla
    const decision = await deps.confirmations.decide(ctx, prev.confirmationId, 'approve', 'user');
    expect(decision.status).toBe('approved');
    const exec = expectOk(
      await g.call('create_order', ORDER, {
        mode: 'execute',
        confirmationId: prev.confirmationId,
        confirmationToken: decision.token!,
      }),
    );
    expect(exec.order_number).toBe(`ORD-${new Date().getFullYear()}-01001`);
    expect(await stock(ctx, 'MON-0001')).toBe(35);
    // Il movimento di vendita è collegato all'esecuzione MCP che lo ha prodotto (tracciabilità).
    const [mov] = await h.db
      .select()
      .from(inventoryMovements)
      .where(
        and(eq(inventoryMovements.sessionId, ctx.sessionId), sql`${inventoryMovements.toolExecutionId} IS NOT NULL`),
      );
    expect(mov?.actorType).toBe('agent');
    // Nuovo invio dello stesso token (es. timeout di rete): stesso esito, NESSUNA seconda scrittura.
    const replay = expectOk(
      await g.call('create_order', ORDER, {
        mode: 'execute',
        confirmationId: prev.confirmationId,
        confirmationToken: decision.token!,
      }),
    );
    expect(replay.order_number).toBe(exec.order_number);
    expect(replay.idempotent_replay).toBe(true);
    expect(await stock(ctx, 'MON-0001')).toBe(35);
    expect(await orderCount(ctx)).toBe(241);
    const [c] = await h.db.select().from(pendingConfirmations).where(eq(pendingConfirmations.id, prev.confirmationId));
    expect(c?.status).toBe('consumed');
  });

  it('conferma rifiutata → nessuna scrittura possibile (TS-07)', async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    const prev = expectConfirmation(await g.call('create_order', ORDER, { mode: 'preview' }));
    expect((await deps.confirmations.decide(ctx, prev.confirmationId, 'reject', 'user')).status).toBe('rejected');
    expectError(
      await g.call('create_order', ORDER, {
        mode: 'execute',
        confirmationId: prev.confirmationId,
        confirmationToken: 'qualsiasi',
      }),
      'CONFIRMATION_INVALID',
    );
    expect(await stock(ctx, 'MON-0001')).toBe(40);
    expect(await orderCount(ctx)).toBe(240);
  });

  it("C04: se i dati cambiano dopo l'anteprima, l'approvazione viene rifiutata (invalidated)", async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    const prev = expectConfirmation(await g.call('create_order', ORDER, { mode: 'preview' }));
    await h.db.transaction((tx) =>
      new InventoryService(tx).adjustStock(
        ctx,
        { sku: 'MON-0001', quantity_change: -2, reason: 'damage' },
        { actor: 'user' },
      ),
    );
    const d = await deps.confirmations.decide(ctx, prev.confirmationId, 'approve', 'user');
    expect(d.status).toBe('invalidated');
    expect(d.token).toBeUndefined();
  });

  it("C04: se i dati cambiano DOPO l'approvazione, l'esecuzione viene bloccata (CONFIRMATION_STALE)", async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    const prev = expectConfirmation(
      await g.call('update_stock', { sku: 'KBD-0003', quantity_change: 20, reason: 'restock' }, { mode: 'preview' }),
    );
    const d = await deps.confirmations.decide(ctx, prev.confirmationId, 'approve', 'user');
    const before = await stock(ctx, 'KBD-0003');
    await h.db.transaction((tx) =>
      new InventoryService(tx).adjustStock(
        ctx,
        { sku: 'KBD-0003', quantity_change: 1, reason: 'correction' },
        { actor: 'user' },
      ),
    );
    expectError(
      await g.call(
        'update_stock',
        { sku: 'KBD-0003', quantity_change: 20, reason: 'restock' },
        { mode: 'execute', confirmationId: prev.confirmationId, confirmationToken: d.token! },
      ),
      'CONFIRMATION_STALE',
    );
    expect(await stock(ctx, 'KBD-0003')).toBe(before + 1); // solo la correzione manuale, non il +20
    const [c] = await h.db.select().from(pendingConfirmations).where(eq(pendingConfirmations.id, prev.confirmationId));
    expect(c?.status).toBe('invalidated');
  });

  it('argomenti diversi da quelli approvati → CONFIRMATION_INVALID', async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    const prev = expectConfirmation(await g.call('create_order', ORDER, { mode: 'preview' }));
    const d = await deps.confirmations.decide(ctx, prev.confirmationId, 'approve', 'user');
    const tampered = { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 6 }] };
    expectError(
      await g.call('create_order', tampered, {
        mode: 'execute',
        confirmationId: prev.confirmationId,
        confirmationToken: d.token!,
      }),
      'CONFIRMATION_INVALID',
    );
    expect(await stock(ctx, 'MON-0001')).toBe(40);
  });

  it("una conferma di un'altra sessione non è utilizzabile (C03)", async () => {
    const a = await newCtx();
    const b = await newCtx();
    const prev = expectConfirmation(await gatewayFor(a).call('create_order', ORDER, { mode: 'preview' }));
    const d = await deps.confirmations.decide(a, prev.confirmationId, 'approve', 'user');
    expectError(
      await gatewayFor(b).call('create_order', ORDER, {
        mode: 'execute',
        confirmationId: prev.confirmationId,
        confirmationToken: d.token!,
      }),
      'CONFIRMATION_INVALID',
    );
    await expect(deps.confirmations.decide(b, prev.confirmationId, 'approve', 'user')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('conferma scaduta → CONFIRMATION_EXPIRED', async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    const prev = expectConfirmation(
      await g.call(
        'cancel_order',
        { order_number: 'ORD-2026-00238', reason: 'Il cliente ha cambiato idea' },
        { mode: 'preview' },
      ),
    );
    const d = await deps.confirmations.decide(ctx, prev.confirmationId, 'approve', 'user');
    await h.db
      .update(pendingConfirmations)
      .set({ createdAt: new Date(Date.now() - 3_600_000), expiresAt: new Date(Date.now() - 1000) })
      .where(eq(pendingConfirmations.id, prev.confirmationId));
    expectError(
      await g.call(
        'cancel_order',
        { order_number: 'ORD-2026-00238', reason: 'Il cliente ha cambiato idea' },
        { mode: 'execute', confirmationId: prev.confirmationId, confirmationToken: d.token! },
      ),
      'CONFIRMATION_EXPIRED',
    );
  });

  it('un client con solo il permesso di lettura non può scrivere', async () => {
    const g = gatewayFor(await newCtx(), ['tools:read']);
    expectError(
      await g.call('update_stock', { sku: 'KBD-0003', quantity_change: 5, reason: 'restock' }, { mode: 'preview' }),
      'FORBIDDEN',
    );
  });
});

describe('sicurezza degli errori e registro delle esecuzioni', () => {
  it("un'eccezione imprevista non espone il messaggio interno", async () => {
    const ctx = await newCtx();
    const faulty = {
      name: 'guasto',
      access: 'read',
      run: async () => {
        throw new Error('password=SEGRETO connessione db fallita');
      },
    } as unknown as NovaDeskTool;
    const out = await safeExecute(
      deps,
      faulty,
      { session: ctx, runId: null, scopes: ['tools:read'], correlationId: null, toolCallId: null },
      {},
      {},
    );
    expect(out.outcome).toBe('internal_error');
    expect(JSON.stringify(out.data)).not.toContain('SEGRETO');
  });

  it('ogni chiamata è registrata in mcp_tool_executions con esito e durata', async () => {
    const ctx = await newCtx();
    const g = gatewayFor(ctx);
    await g.call('search_products', { query: 'tastiera' });
    await g.call('get_order', { order_number: 'ORD-2026-99999' });
    const rows = await h.db.select().from(mcpToolExecutions).where(eq(mcpToolExecutions.sessionId, ctx.sessionId));
    expect(rows.map((r) => `${r.toolName}:${r.outcome}`).sort()).toEqual([
      'get_order:business_error',
      'search_products:success',
    ]);
    expect(rows.every((r) => r.durationMs >= 0 && r.argumentsHash.length === 64)).toBe(true);
  });
});
