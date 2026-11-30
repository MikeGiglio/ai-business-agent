/**
 * Inserisce i dati INIZIALI di una sessione demo (giacenze, ordini, righe, movimenti).
 * Usato alla creazione della sessione e dal ripristino della demo: sempre dentro una transazione,
 * così una sessione o ha tutti i suoi dati o non ne ha nessuno.
 */
import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import type { Tx } from '../connection';
import { categories, customers, inventory, inventoryMovements, orderItems, orders, products } from '../schema';
import { buildSessionBaseline, type Baseline } from './generator';

export interface BaselineCounts {
  inventory: number;
  orders: number;
  items: number;
  movements: number;
}

const money = (cents: number) => (cents / 100).toFixed(2);

/** Inserimento a blocchi: evita query troppo grandi (limite di parametri di Postgres). */
async function insertChunked<T>(rows: T[], size: number, fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

export async function loadBaselineRefs(tx: Tx) {
  const prods = await tx
    .select({
      id: products.id,
      sku: products.sku,
      unitPrice: products.unitPrice,
      vatRate: products.vatRate,
      slug: categories.slug,
    })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .orderBy(asc(products.sku));
  const custs = await tx
    .select({ id: customers.id, code: customers.customerCode })
    .from(customers)
    .orderBy(asc(customers.customerCode));
  if (prods.length === 0 || custs.length === 0) {
    throw new Error('Anagrafiche assenti: eseguire prima `npm run db:seed`.');
  }
  return { prods, custs };
}

export async function insertSessionBaseline(tx: Tx, sessionId: string): Promise<BaselineCounts> {
  const { prods, custs } = await loadBaselineRefs(tx);
  const baseline: Baseline = buildSessionBaseline(
    prods.map((p) => ({
      sku: p.sku,
      priceCents: Math.round(Number(p.unitPrice) * 100),
      vatRate: Number(p.vatRate),
      categorySlug: p.slug,
    })),
    custs.map((c) => c.code),
  );
  const productId = new Map(prods.map((p) => [p.sku, p.id]));
  const customerId = new Map(custs.map((c) => [c.code, c.id]));
  const orderIdBySeq = new Map(baseline.orders.map((o) => [o.seq, randomUUID()]));
  const need = <K, V>(m: Map<K, V>, k: K, what: string): V => {
    const v = m.get(k);
    if (v === undefined) throw new Error(`${what} ${String(k)} non trovato`);
    return v;
  };

  await insertChunked(baseline.inventory, 500, (chunk) =>
    tx.insert(inventory).values(
      chunk.map((i) => ({
        sessionId,
        productId: need(productId, i.sku, 'Prodotto'),
        quantityOnHand: i.quantityOnHand,
        reorderLevel: i.reorderLevel,
        location: i.location,
      })),
    ),
  );

  await insertChunked(baseline.orders, 300, (chunk) =>
    tx.insert(orders).values(
      chunk.map((o) => ({
        id: need(orderIdBySeq, o.seq, 'Ordine'),
        sessionId,
        orderNumber: o.orderNumber,
        customerId: need(customerId, o.customerCode, 'Cliente'),
        status: o.status,
        channel: 'seed' as const,
        subtotal: money(o.subtotalCents),
        vatAmount: money(o.vatCents),
        total: money(o.totalCents),
        createdAt: o.createdAt,
        updatedAt: o.cancelledAt ?? o.createdAt,
        cancelledAt: o.cancelledAt,
        cancellationReason: o.cancellationReason,
      })),
    ),
  );

  await insertChunked(baseline.items, 500, (chunk) =>
    tx.insert(orderItems).values(
      chunk.map((it) => ({
        sessionId,
        orderId: need(orderIdBySeq, it.orderSeq, 'Ordine'),
        productId: need(productId, it.sku, 'Prodotto'),
        quantity: it.quantity,
        unitPrice: money(it.unitPriceCents),
        vatRate: it.vatRate.toFixed(2),
        lineTotal: money(it.lineTotalCents),
      })),
    ),
  );

  await insertChunked(baseline.movements, 500, (chunk) =>
    tx.insert(inventoryMovements).values(
      chunk.map((m) => ({
        sessionId,
        productId: need(productId, m.sku, 'Prodotto'),
        movementType: m.type,
        quantityDelta: m.delta,
        quantityAfter: m.after,
        orderId: m.orderSeq === null ? null : need(orderIdBySeq, m.orderSeq, 'Ordine'),
        actorType: 'system' as const,
        reason: m.reason,
        createdAt: m.createdAt,
      })),
    ),
  );

  return {
    inventory: baseline.inventory.length,
    orders: baseline.orders.length,
    items: baseline.items.length,
    movements: baseline.movements.length,
  };
}

/** Cancella i dati di business della sola sessione indicata (usato dal ripristino della demo). */
export async function deleteSessionBusinessData(tx: Tx, sessionId: string): Promise<void> {
  await tx.execute(sql`DELETE FROM inventory_movements WHERE session_id = ${sessionId}`);
  await tx.execute(sql`DELETE FROM order_items WHERE session_id = ${sessionId}`);
  await tx.execute(sql`DELETE FROM orders WHERE session_id = ${sessionId}`);
  await tx.execute(sql`DELETE FROM inventory WHERE session_id = ${sessionId}`);
}
