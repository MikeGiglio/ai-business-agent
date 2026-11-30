/**
 * Test di integrazione dei Business Services su PostgreSQL reale.
 * Ogni test lavora in una sessione sandbox con i dati iniziali deterministici (MON-0001 = 40 pezzi, ecc.).
 */
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DatabaseHandle } from '../../../src/server/db/connection';
import { inventory, inventoryMovements, orders, products } from '../../../src/server/db/schema';
import type { SessionContext } from '../../../src/server/services/context';
import { CustomerService } from '../../../src/server/services/customer-service';
import { DomainError } from '../../../src/server/services/errors';
import { InventoryService } from '../../../src/server/services/inventory-service';
import { OrderService } from '../../../src/server/services/order-service';
import { ProductService } from '../../../src/server/services/product-service';
import { SalesService } from '../../../src/server/services/sales-service';
import { createTestSession, testDb } from '../helpers';

let h: DatabaseHandle;
beforeAll(() => {
  h = testDb();
});
afterAll(async () => {
  await h.pool.end();
});

async function newCtx(): Promise<SessionContext> {
  const s = await createTestSession(h);
  return { sessionId: s.sessionId, userId: s.userId, role: 'operator', kind: 'test_sandbox', accessCodeId: null };
}

async function expectDomainError(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe(code);
    return e as DomainError;
  }
  throw new Error(`Atteso DomainError ${code}, nessun errore lanciato`);
}

async function stockOf(ctx: SessionContext, sku: string) {
  const [r] = await h.db
    .select({ qty: inventory.quantityOnHand, version: inventory.version })
    .from(inventory)
    .innerJoin(products, eq(products.id, inventory.productId))
    .where(and(eq(inventory.sessionId, ctx.sessionId), eq(products.sku, sku)));
  return r!;
}

describe('ProductService', () => {
  it('cerca "monitor 27" tra i disponibili e trova MON-0001', async () => {
    const ctx = await newCtx();
    const r = await new ProductService(h.db).search(ctx, { query: 'monitor 27', in_stock_only: true });
    expect(r.items.map((i) => i.sku)).toContain('MON-0001');
    expect(r.items.every((i) => i.name.includes('27') && i.available_qty > 0)).toBe(true);
  });

  it('tratta testo con SQL e caratteri jolly come semplice testo', async () => {
    const ctx = await newCtx();
    const svc = new ProductService(h.db);
    expect((await svc.search(ctx, { query: "'; DROP TABLE products; --" })).items).toHaveLength(0);
    expect((await svc.search(ctx, { query: '%%' })).items).toHaveLength(0);
    const [count] = await h.db.select({ n: sql<number>`count(*)::int` }).from(products);
    expect(count?.n).toBe(60);
  });

  it('dettaglio prodotto con giacenza e NOT_FOUND per SKU inesistenti; input non valido → VALIDATION_ERROR', async () => {
    const ctx = await newCtx();
    const svc = new ProductService(h.db);
    const d = await svc.getBySku(ctx, { sku: 'mon-0001' });
    expect(d.inventory.on_hand).toBe(40);
    await expectDomainError(svc.getBySku(ctx, { sku: 'ZZZ-9999' }), 'NOT_FOUND');
    await expectDomainError(svc.getBySku(ctx, { sku: 'monitor' }), 'VALIDATION_ERROR');
  });
});

describe('InventoryService', () => {
  it('verifica disponibilità per quantità e segnala gli SKU inesistenti', async () => {
    const ctx = await newCtx();
    const r = await new InventoryService(h.db).checkStock(ctx, {
      items: [
        { sku: 'MON-0001', quantity: 5 },
        { sku: 'XXX-0001', quantity: 1 },
      ],
    });
    expect(r.items[0]).toMatchObject({ sku: 'MON-0001', available: 40, sufficient: true });
    expect(r.missing_skus).toEqual(['XXX-0001']);
  });

  it('elenca i prodotti esauriti piantati', async () => {
    const ctx = await newCtx();
    const r = await new InventoryService(h.db).checkStock(ctx, { filter: 'out_of_stock' });
    expect(r.items.map((i) => i.sku)).toEqual(expect.arrayContaining(['CAM-0002', 'LAP-0005', 'PRN-0003']));
  });

  it('aggiorna la giacenza con movimento e versione; rifiuta giacenze negative senza modificare nulla', async () => {
    const ctx = await newCtx();
    const before = await stockOf(ctx, 'KBD-0003');
    const res = await h.db.transaction((tx) =>
      new InventoryService(tx).adjustStock(
        ctx,
        { sku: 'KBD-0003', quantity_change: 20, reason: 'restock' },
        { actor: 'user' },
      ),
    );
    expect(res.new_qty).toBe(before.qty + 20);
    expect(res.version).toBe(before.version + 1);
    const [mov] = await h.db.select().from(inventoryMovements).where(eq(inventoryMovements.id, res.movement_id));
    expect(mov).toMatchObject({ movementType: 'restock', quantityDelta: 20, quantityAfter: before.qty + 20 });
    await expectDomainError(
      h.db.transaction((tx) =>
        new InventoryService(tx).adjustStock(
          ctx,
          { sku: 'KBD-0003', quantity_change: -10_000, reason: 'damage' },
          { actor: 'user' },
        ),
      ),
      'INSUFFICIENT_STOCK',
    );
    expect((await stockOf(ctx, 'KBD-0003')).qty).toBe(before.qty + 20);
  });
});

describe('CustomerService', () => {
  it('"signor Rossi" è ambiguo: due clienti (scenario TS-11)', async () => {
    const ctx = await newCtx();
    const r = await new CustomerService(h.db).find(ctx, { search: 'signor Rossi' });
    expect('ambiguous' in r && r.ambiguous).toBe(true);
    expect('matches' in r && r.matches.map((m) => m.customer_code)).toEqual(['CUS-00031', 'CUS-00058']);
  });

  it('per codice restituisce cliente e statistiche della sessione', async () => {
    const ctx = await newCtx();
    const r = await new CustomerService(h.db).find(ctx, { customer_code: 'CUS-00017' });
    expect(r.customer?.display_name).toBe('Ferri & Bianchi Studio Associato');
    expect(r.stats?.orders_count).toBeGreaterThanOrEqual(4);
    await expectDomainError(new CustomerService(h.db).find(ctx, { customer_code: 'CUS-99999' }), 'NOT_FOUND');
  });
});

describe('OrderService', () => {
  const input = { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 5 }] };

  it('crea un ordine: numero, totali, giacenza 40 → 35, movimento di vendita', async () => {
    const ctx = await newCtx();
    const r = await h.db.transaction((tx) =>
      new OrderService(tx).createOrder(ctx, input, { channel: 'web_ui', actor: 'user' }),
    );
    expect(r.order_number).toBe(`ORD-${new Date().getFullYear()}-01001`);
    expect(r.totals).toEqual({ subtotal: 1445, vat: 317.9, total: 1762.9, currency: 'EUR' });
    expect(r.stock_after).toEqual([{ sku: 'MON-0001', quantity_on_hand: 35, status: 'disponibile' }]);
    expect((await stockOf(ctx, 'MON-0001')).qty).toBe(35);
  });

  it('è idempotente con la stessa chiave: nessun secondo ordine, nessuna seconda vendita', async () => {
    const ctx = await newCtx();
    const key = crypto.randomUUID();
    const first = await h.db.transaction((tx) =>
      new OrderService(tx).createOrder(ctx, input, { channel: 'agent', actor: 'agent', idempotencyKey: key }),
    );
    const second = await h.db.transaction((tx) =>
      new OrderService(tx).createOrder(ctx, input, { channel: 'agent', actor: 'agent', idempotencyKey: key }),
    );
    expect(second.order_number).toBe(first.order_number);
    expect(second.idempotent_replay).toBe(true);
    expect((await stockOf(ctx, 'MON-0001')).qty).toBe(35);
    const [n] = await h.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(eq(orders.sessionId, ctx.sessionId), eq(orders.idempotencyKey, key)));
    expect(n?.n).toBe(1);
  });

  it('giacenza insufficiente: errore e nessuna modifica', async () => {
    const ctx = await newCtx();
    const e = await expectDomainError(
      h.db.transaction((tx) =>
        new OrderService(tx).createOrder(
          ctx,
          { customer_code: 'CUS-00017', items: [{ sku: 'LAP-0005', quantity: 1 }] },
          { channel: 'web_ui', actor: 'user' },
        ),
      ),
      'INSUFFICIENT_STOCK',
    );
    expect(e.details).toMatchObject({ items: [{ sku: 'LAP-0005', available: 0 }] });
    const [n] = await h.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.sessionId, ctx.sessionId));
    expect(n?.n).toBe(240);
  });

  it('concorrenza: due ordini simultanei per tutta la giacenza → uno solo riesce (nessuna doppia vendita)', async () => {
    const ctx = await newCtx();
    const qty = 40; // tutta la giacenza di MON-0001
    const attempt = () =>
      h.db
        .transaction((tx) =>
          new OrderService(tx).createOrder(
            ctx,
            { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: qty }] },
            { channel: 'web_ui', actor: 'user' },
          ),
        )
        .then(() => 'OK')
        .catch((e: unknown) => (e instanceof DomainError ? e.code : String(e)));
    const results = await Promise.all([attempt(), attempt()]);
    expect(results.sort()).toEqual(['INSUFFICIENT_STOCK', 'OK']);
    expect((await stockOf(ctx, 'MON-0001')).qty).toBe(0);
  });

  it('annulla un ordine confermato con rientro a magazzino; rifiuta spediti e già annullati', async () => {
    const ctx = await newCtx();
    const svc = () =>
      h.db.transaction((tx) =>
        new OrderService(tx).cancelOrder(
          ctx,
          { order_number: 'ORD-2026-00238', reason: 'Il cliente ha cambiato idea' },
          { actor: 'user' },
        ),
      );
    const before = await new OrderService(h.db).getByNumber(ctx, { order_number: 'ORD-2026-00238' });
    const firstSku = before.items[0]!.sku;
    const stockBefore = (await stockOf(ctx, firstSku)).qty;
    const r = await svc();
    expect(r).toMatchObject({ previous_status: 'confirmed', new_status: 'cancelled' });
    expect((await stockOf(ctx, firstSku)).qty).toBe(stockBefore + before.items[0]!.quantity);
    await expectDomainError(svc(), 'INVALID_STATE');
    await expectDomainError(
      h.db.transaction((tx) =>
        new OrderService(tx).cancelOrder(
          ctx,
          { order_number: 'ORD-2026-00236', reason: 'prova spedito' },
          { actor: 'user' },
        ),
      ),
      'INVALID_STATE',
    );
  });

  it("un ordine creato in un'altra sessione risulta NOT_FOUND (scenario TS-17)", async () => {
    const a = await newCtx();
    const b = await newCtx();
    const created = await h.db.transaction((tx) =>
      new OrderService(tx).createOrder(a, input, { channel: 'web_ui', actor: 'user' }),
    );
    await expectDomainError(new OrderService(h.db).getByNumber(b, { order_number: created.order_number }), 'NOT_FOUND');
  });

  it("lo snapshot dell'anteprima è stabile e cambia se cambiano i dati (base per la correzione C04)", async () => {
    const ctx = await newCtx();
    const svc = new OrderService(h.db);
    const s1 = (await svc.buildCreateSnapshot(ctx, input, { lock: false })).snapshot;
    const s2 = (await svc.buildCreateSnapshot(ctx, input, { lock: false })).snapshot;
    expect(s2).toEqual(s1);
    await h.db.transaction((tx) =>
      new InventoryService(tx).adjustStock(
        ctx,
        { sku: 'MON-0001', quantity_change: -1, reason: 'damage' },
        { actor: 'user' },
      ),
    );
    const s3 = (await svc.buildCreateSnapshot(ctx, input, { lock: false })).snapshot;
    expect(s3).not.toEqual(s1);
  });
});

describe('SalesService', () => {
  it('riepilogo di settembre 2026 per categoria coerente con una query di controllo', async () => {
    const ctx = await newCtx();
    const r = await new SalesService(h.db).summary(ctx, {
      date_from: '2026-09-01',
      date_to: '2026-09-30',
      group_by: 'category',
    });
    const { rows } = await h.pool.query<{ revenue: string; n: number }>(
      `SELECT coalesce(sum(subtotal),0)::text AS revenue, count(*)::int AS n FROM orders
       WHERE session_id = $1 AND status <> 'cancelled' AND (created_at AT TIME ZONE 'Europe/Rome')::date BETWEEN '2026-09-01' AND '2026-09-30'`,
      [ctx.sessionId],
    );
    expect(r.totals.revenue_net).toBe(Number(rows[0]!.revenue));
    expect(r.totals.orders).toBe(rows[0]!.n);
    expect(r.totals.orders).toBeGreaterThan(10);
    const sumBreakdown = r.breakdown.reduce((s, b) => s + Math.round(b.revenue_net * 100), 0);
    expect(sumBreakdown).toBe(Math.round(r.totals.revenue_net * 100));
  });

  it('rifiuta periodi invertiti o più lunghi di 366 giorni', async () => {
    const ctx = await newCtx();
    const svc = new SalesService(h.db);
    await expectDomainError(svc.summary(ctx, { date_from: '2026-10-01', date_to: '2026-09-01' }), 'VALIDATION_ERROR');
    await expectDomainError(svc.summary(ctx, { date_from: '2024-01-01', date_to: '2026-01-01' }), 'VALIDATION_ERROR');
  });
});

describe("conteggi per i filtri dell'interfaccia (FASE 09)", () => {
  it('ordini per stato: la somma coincide con il totale della sessione e cambia dopo un nuovo ordine', async () => {
    const ctx = await newCtx();
    const svc = new OrderService(h.db);
    const before = await svc.statusCounts(ctx);
    const total = Object.values(before).reduce((a, n) => a + n, 0);
    const [n] = await h.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.sessionId, ctx.sessionId));
    expect(total).toBe(n!.n);
    await h.db.transaction((tx) =>
      new OrderService(tx).createOrder(
        ctx,
        { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 1 }] },
        { channel: 'web_ui', actor: 'user', idempotencyKey: crypto.randomUUID() },
      ),
    );
    const after = await svc.statusCounts(ctx);
    expect(Object.values(after).reduce((a, x) => a + x, 0)).toBe(total + 1);
  });

  it('clienti per tipo: aziende + privati = 120 (catalogo comune)', async () => {
    const c = await new CustomerService(h.db).typeCounts();
    expect(c.business + c.consumer).toBe(120);
    expect(c.business).toBeGreaterThan(0);
    expect(c.consumer).toBeGreaterThan(0);
  });
});

describe('ricerca prodotti in linguaggio naturale (correzione nata dallo scenario TS-01)', () => {
  it('«monitor 27 pollici» trova i monitor da 27": le unità di misura vengono ignorate', async () => {
    const ctx = await newCtx();
    const r = await new ProductService(h.db).search(ctx, { query: 'monitor 27 pollici', in_stock_only: true });
    expect(r.items.map((i) => i.sku)).toContain('MON-0001');
    expect(r).not.toHaveProperty('relaxed_match');
  });

  it('se nessun prodotto contiene tutte le parole, la ricerca si allarga e lo dichiara', async () => {
    const ctx = await newCtx();
    const r = await new ProductService(h.db).search(ctx, { query: 'monitor zzzinesistente' });
    expect(r.total_matches).toBeGreaterThan(0);
    expect(r).toMatchObject({ relaxed_match: true });
  });
});
