/**
 * Ordini della sessione: consultazione, creazione e annullamento.
 *
 * Le due scritture (create/cancel) seguono lo stesso schema, che è il cuore della correttezza transazionale:
 *   1. buildXxxSnapshot(lock = true): legge E BLOCCA (SELECT … FOR UPDATE) le righe coinvolte, verifica le regole
 *      di business e prepara anteprima + snapshot (valori e versioni delle righe lette);
 *   2. esegue gli INSERT/UPDATE nella stessa transazione;
 *   3. il COMMIT rende tutto visibile insieme (o niente, in caso di errore).
 * Il blocco di riga impedisce di vendere due volte l'ultimo pezzo (spike D).
 */
import { and, asc, desc, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx, Tx } from '@/server/db/connection';
import {
  customers,
  demoSessions,
  inventory,
  inventoryMovements,
  orderItems,
  orders,
  products,
} from '@/server/db/schema';
import type { Actor, SessionContext } from './context';
import { CustomerService } from './customer-service';
import { DomainError } from './errors';
import { centsToDecimal, toCents, vatCents } from './money';
import { stockStatus } from './product-service';
import { cancelOrderInput, createOrderInput, getOrderInput, listOrdersInput } from './schemas';
import { parseInput } from './validation';

const CANCELLABLE = new Set(['pending', 'confirmed']);
const STATUS_LABEL: Record<string, string> = {
  pending: 'in attesa',
  confirmed: 'confermato',
  shipped: 'spedito',
  delivered: 'consegnato',
  cancelled: 'annullato',
};

const euro = (cents: number) => Number(centsToDecimal(cents));

export class OrderService {
  constructor(private readonly db: DbOrTx) {}

  // ───────────────────────────── Lettura ─────────────────────────────

  async getByNumber(ctx: SessionContext, rawInput: unknown) {
    const { order_number } = parseInput(getOrderInput, rawInput);
    const [o] = await this.db
      .select({
        id: orders.id,
        number: orders.orderNumber,
        status: orders.status,
        channel: orders.channel,
        subtotal: orders.subtotal,
        vat: orders.vatAmount,
        total: orders.total,
        notes: orders.notes,
        createdAt: orders.createdAt,
        cancelledAt: orders.cancelledAt,
        cancellationReason: orders.cancellationReason,
        customerCode: customers.customerCode,
        company: customers.companyName,
        first: customers.firstName,
        last: customers.lastName,
        email: customers.email,
      })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      // L'ordine di un'altra sessione risulta semplicemente "non trovato": nessuna informazione trapela.
      .where(and(eq(orders.sessionId, ctx.sessionId), eq(orders.orderNumber, order_number)))
      .limit(1);
    if (!o) throw new DomainError('NOT_FOUND', `Ordine ${order_number} non trovato`, { order_number });
    const items = await this.db
      .select({
        sku: products.sku,
        name: products.name,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
        vatRate: orderItems.vatRate,
        lineTotal: orderItems.lineTotal,
      })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(and(eq(orderItems.sessionId, ctx.sessionId), eq(orderItems.orderId, o.id)))
      .orderBy(asc(products.sku));
    const cancellable = CANCELLABLE.has(o.status);
    return {
      order_number: o.number,
      status: o.status,
      status_label: STATUS_LABEL[o.status],
      channel: o.channel,
      created_at: o.createdAt.toISOString(),
      customer: { customer_code: o.customerCode, name: o.company ?? `${o.first} ${o.last}`, email: o.email },
      items: items.map((i) => ({
        sku: i.sku,
        name: i.name,
        quantity: i.quantity,
        unit_price: Number(i.unitPrice),
        vat_rate: Number(i.vatRate),
        line_total: Number(i.lineTotal),
      })),
      totals: { subtotal: Number(o.subtotal), vat: Number(o.vat), total: Number(o.total), currency: 'EUR' },
      notes: o.notes,
      cancelled_at: o.cancelledAt?.toISOString() ?? null,
      cancellation_reason: o.cancellationReason,
      cancellable: {
        value: cancellable,
        reason: cancellable
          ? 'Ordine non ancora spedito'
          : `Un ordine ${STATUS_LABEL[o.status]} non può essere annullato`,
      },
    };
  }

  /** Conteggio degli ordini per stato (filtri dell'elenco nell'interfaccia). */
  async statusCounts(ctx: SessionContext): Promise<Record<string, number>> {
    const rows = await this.db
      .select({ status: orders.status, n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.sessionId, ctx.sessionId))
      .groupBy(orders.status);
    return Object.fromEntries(rows.map((r) => [r.status, r.n]));
  }

  async list(ctx: SessionContext, rawInput: unknown) {
    const input = parseInput(listOrdersInput, rawInput);
    const conditions: SQL[] = [eq(orders.sessionId, ctx.sessionId)];
    if (input.customer_code) conditions.push(eq(customers.customerCode, input.customer_code));
    if (input.status) conditions.push(eq(orders.status, input.status));
    // Le date sono intese come giorni del calendario italiano.
    if (input.date_from)
      conditions.push(gte(sql`(${orders.createdAt} AT TIME ZONE 'Europe/Rome')::date`, input.date_from));
    if (input.date_to) conditions.push(lte(sql`(${orders.createdAt} AT TIME ZONE 'Europe/Rome')::date`, input.date_to));
    const where = and(...conditions);
    const order =
      input.sort === 'oldest'
        ? asc(orders.createdAt)
        : input.sort === 'total_desc'
          ? desc(orders.total)
          : desc(orders.createdAt);
    const rows = await this.db
      .select({
        number: orders.orderNumber,
        status: orders.status,
        total: orders.total,
        createdAt: orders.createdAt,
        customerCode: customers.customerCode,
        company: customers.companyName,
        first: customers.firstName,
        last: customers.lastName,
        itemsCount: sql<number>`(select count(*)::int from order_items oi where oi.order_id = ${orders.id})`,
      })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(where)
      .orderBy(order, desc(orders.orderNumber))
      .limit(input.limit)
      .offset(input.offset);
    const [count] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(where);
    const total = count?.n ?? 0;
    return {
      orders: rows.map((r) => ({
        order_number: r.number,
        customer_code: r.customerCode,
        customer_name: r.company ?? `${r.first} ${r.last}`,
        status: r.status,
        total: Number(r.total),
        created_at: r.createdAt.toISOString(),
        items_count: r.itemsCount,
      })),
      total,
      has_more: input.offset + rows.length < total,
    };
  }

  // ───────────────────────────── Creazione ─────────────────────────────

  /** Legge (e se `lock` blocca) cliente, prodotti e giacenze; verifica le regole; prepara anteprima e snapshot. */
  async buildCreateSnapshot(ctx: SessionContext, rawInput: unknown, opts: { lock: boolean }) {
    const input = parseInput(createOrderInput, rawInput);
    const customer = await new CustomerService(this.db).getInternalByCode(input.customer_code);
    if (!customer)
      throw new DomainError('NOT_FOUND', `Cliente ${input.customer_code} non trovato`, {
        customer_code: input.customer_code,
      });
    if (!customer.isActive) throw new DomainError('INVALID_STATE', `Il cliente ${input.customer_code} non è attivo`);

    const skus = input.items.map((i) => i.sku);
    const prodRows = await this.db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        unitPrice: products.unitPrice,
        vatRate: products.vatRate,
        isActive: products.isActive,
        version: products.version,
      })
      .from(products)
      .where(inArray(products.sku, skus));
    const prodBySku = new Map(prodRows.map((p) => [p.sku, p]));
    const missing = skus.filter((s) => !prodBySku.has(s));
    if (missing.length > 0)
      throw new DomainError('NOT_FOUND', `Prodotti non trovati: ${missing.join(', ')}`, { missing_skus: missing });
    const inactive = prodRows.filter((p) => !p.isActive).map((p) => p.sku);
    if (inactive.length > 0)
      throw new DomainError('INVALID_STATE', `Prodotti non più a catalogo: ${inactive.join(', ')}`);

    // Blocco delle giacenze in ordine di product_id: due transazioni bloccano sempre nello stesso ordine → niente stallo.
    const invQuery = this.db
      .select({
        productId: inventory.productId,
        qty: inventory.quantityOnHand,
        reorder: inventory.reorderLevel,
        version: inventory.version,
      })
      .from(inventory)
      .where(
        and(
          eq(inventory.sessionId, ctx.sessionId),
          inArray(
            inventory.productId,
            prodRows.map((p) => p.id),
          ),
        ),
      )
      .orderBy(asc(inventory.productId));
    const invRows = opts.lock ? await invQuery.for('update') : await invQuery;
    const invByProduct = new Map(invRows.map((r) => [r.productId, r]));

    let subtotal = 0;
    let vat = 0;
    const lines = input.items.map((item) => {
      const p = prodBySku.get(item.sku)!;
      const inv = invByProduct.get(p.id);
      if (!inv) throw new DomainError('NOT_FOUND', `Nessuna giacenza per ${item.sku}`);
      const priceCents = toCents(p.unitPrice);
      const lineCents = priceCents * item.quantity;
      const vatRate = Number(p.vatRate);
      subtotal += lineCents;
      vat += vatCents(lineCents, vatRate);
      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        quantity: item.quantity,
        priceCents,
        vatRate,
        lineCents,
        stockBefore: inv.qty,
        stockAfter: inv.qty - item.quantity,
        reorder: inv.reorder,
      };
    });

    const insufficient = lines.filter((l) => l.stockAfter < 0);
    if (insufficient.length > 0) {
      throw new DomainError('INSUFFICIENT_STOCK', "Giacenza insufficiente per completare l'ordine", {
        items: insufficient.map((l) => ({ sku: l.sku, requested: l.quantity, available: l.stockBefore })),
      });
    }

    const snapshot = {
      tool: 'create_order',
      customer: { code: customer.code, is_active: customer.isActive, version: customer.version },
      products: prodRows
        .map((p) => ({
          sku: p.sku,
          unit_price: p.unitPrice,
          vat_rate: p.vatRate,
          is_active: p.isActive,
          version: p.version,
        }))
        .sort((a, b) => a.sku.localeCompare(b.sku)),
      inventory: lines
        .map((l) => ({ sku: l.sku, quantity_on_hand: l.stockBefore, version: invByProduct.get(l.productId)!.version }))
        .sort((a, b) => a.sku.localeCompare(b.sku)),
    };
    const preview = {
      title: 'Nuovo ordine',
      customer: { customer_code: customer.code, name: customer.company ?? `${customer.first} ${customer.last}` },
      lines: lines.map((l) => ({
        sku: l.sku,
        name: l.name,
        quantity: l.quantity,
        unit_price: euro(l.priceCents),
        vat_rate: l.vatRate,
        line_total: euro(l.lineCents),
        stock_before: l.stockBefore,
        stock_after: l.stockAfter,
      })),
      totals: { subtotal: euro(subtotal), vat: euro(vat), total: euro(subtotal + vat), currency: 'EUR' },
      notes: input.notes ?? null,
      warnings: lines
        .filter((l) => l.stockAfter <= l.reorder)
        .map((l) => `Dopo l'ordine ${l.sku} scende a ${l.stockAfter} pezzi (soglia di riordino: ${l.reorder}).`),
    };
    return { input, customerId: customer.id, lines, subtotal, vat, snapshot, preview };
  }

  /**
   * Crea un ordine (scrittura, dentro una transazione). Con `idempotencyKey` è IDEMPOTENTE:
   * se un ordine con la stessa chiave esiste già nella sessione, lo restituisce senza crearne un altro (correzione C05).
   */
  async createOrder(
    ctx: SessionContext,
    rawInput: unknown,
    opts: {
      channel: 'web_ui' | 'agent';
      actor: Actor;
      idempotencyKey?: string;
      confirmationId?: string;
      toolExecutionId?: string | null;
    },
  ) {
    const tx = this.db as Tx;
    if (opts.idempotencyKey) {
      const [existing] = await tx
        .select({ number: orders.orderNumber })
        .from(orders)
        .where(and(eq(orders.sessionId, ctx.sessionId), eq(orders.idempotencyKey, opts.idempotencyKey)))
        .limit(1);
      if (existing) return { ...(await this.summaryAfterCreate(ctx, existing.number)), idempotent_replay: true };
    }

    const built = await this.buildCreateSnapshot(ctx, rawInput, { lock: true });
    const [seqRow] = await tx
      .update(demoSessions)
      .set({ nextOrderSeq: sql`${demoSessions.nextOrderSeq} + 1` })
      .where(eq(demoSessions.id, ctx.sessionId))
      .returning({ seq: sql<number>`${demoSessions.nextOrderSeq} - 1` });
    const year = new Date().getFullYear();
    const orderNumber = `ORD-${year}-${String(seqRow!.seq).padStart(5, '0')}`;

    const [order] = await tx
      .insert(orders)
      .values({
        sessionId: ctx.sessionId,
        orderNumber,
        customerId: built.customerId,
        status: 'confirmed',
        channel: opts.channel,
        subtotal: centsToDecimal(built.subtotal),
        vatAmount: centsToDecimal(built.vat),
        total: centsToDecimal(built.subtotal + built.vat),
        notes: built.input.notes ?? null,
        idempotencyKey: opts.idempotencyKey ?? null,
        confirmationId: opts.confirmationId ?? null,
      })
      .returning({ id: orders.id });

    await tx.insert(orderItems).values(
      built.lines.map((l) => ({
        sessionId: ctx.sessionId,
        orderId: order!.id,
        productId: l.productId,
        quantity: l.quantity,
        unitPrice: centsToDecimal(l.priceCents),
        vatRate: l.vatRate.toFixed(2),
        lineTotal: centsToDecimal(l.lineCents),
      })),
    );
    for (const l of built.lines) {
      await tx
        .update(inventory)
        .set({ quantityOnHand: sql`${inventory.quantityOnHand} - ${l.quantity}` })
        .where(and(eq(inventory.sessionId, ctx.sessionId), eq(inventory.productId, l.productId)));
    }
    await tx.insert(inventoryMovements).values(
      built.lines.map((l) => ({
        sessionId: ctx.sessionId,
        productId: l.productId,
        movementType: 'sale' as const,
        quantityDelta: -l.quantity,
        quantityAfter: l.stockAfter,
        orderId: order!.id,
        toolExecutionId: opts.toolExecutionId ?? null,
        actorType: opts.actor,
        reason: `Vendita ${orderNumber}`,
      })),
    );
    return { ...(await this.summaryAfterCreate(ctx, orderNumber)), idempotent_replay: false };
  }

  private async summaryAfterCreate(ctx: SessionContext, orderNumber: string) {
    const o = await this.getByNumber(ctx, { order_number: orderNumber });
    const skus = o.items.map((i) => i.sku);
    const stock = await this.db
      .select({ sku: products.sku, qty: inventory.quantityOnHand, reorder: inventory.reorderLevel })
      .from(inventory)
      .innerJoin(products, eq(products.id, inventory.productId))
      .where(and(eq(inventory.sessionId, ctx.sessionId), inArray(products.sku, skus)))
      .orderBy(asc(products.sku));
    return {
      order_number: o.order_number,
      status: o.status,
      customer: o.customer,
      items: o.items,
      totals: o.totals,
      stock_after: stock.map((s) => ({ sku: s.sku, quantity_on_hand: s.qty, status: stockStatus(s.qty, s.reorder) })),
    };
  }

  // ───────────────────────────── Annullamento ─────────────────────────────

  async buildCancelSnapshot(ctx: SessionContext, rawInput: unknown, opts: { lock: boolean }) {
    const input = parseInput(cancelOrderInput, rawInput);
    const q = this.db
      .select({
        id: orders.id,
        number: orders.orderNumber,
        status: orders.status,
        version: orders.version,
        total: orders.total,
        customerCode: customers.customerCode,
        company: customers.companyName,
        first: customers.firstName,
        last: customers.lastName,
      })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(eq(orders.sessionId, ctx.sessionId), eq(orders.orderNumber, input.order_number)));
    const [o] = opts.lock ? await q.for('update', { of: orders }) : await q;
    if (!o)
      throw new DomainError('NOT_FOUND', `Ordine ${input.order_number} non trovato`, {
        order_number: input.order_number,
      });
    if (!CANCELLABLE.has(o.status)) {
      throw new DomainError(
        'INVALID_STATE',
        `L'ordine ${o.number} è ${STATUS_LABEL[o.status]} e non può essere annullato`,
        { status: o.status },
      );
    }
    const items = await this.db
      .select({
        productId: orderItems.productId,
        sku: products.sku,
        name: products.name,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(and(eq(orderItems.sessionId, ctx.sessionId), eq(orderItems.orderId, o.id)))
      .orderBy(asc(orderItems.productId));
    const invQuery = this.db
      .select({ productId: inventory.productId, qty: inventory.quantityOnHand, version: inventory.version })
      .from(inventory)
      .where(
        and(
          eq(inventory.sessionId, ctx.sessionId),
          inArray(
            inventory.productId,
            items.map((i) => i.productId),
          ),
        ),
      )
      .orderBy(asc(inventory.productId));
    const invRows = opts.lock ? await invQuery.for('update') : await invQuery;
    const inv = new Map(invRows.map((r) => [r.productId, r]));
    const restock = items.map((i) => ({
      productId: i.productId,
      sku: i.sku,
      name: i.name,
      quantity: i.quantity,
      before: inv.get(i.productId)?.qty ?? 0,
      after: (inv.get(i.productId)?.qty ?? 0) + i.quantity,
    }));
    return {
      input,
      order: o,
      restock,
      snapshot: {
        tool: 'cancel_order',
        order: { number: o.number, status: o.status, version: o.version },
        inventory: restock
          .map((r) => ({ sku: r.sku, quantity_on_hand: r.before, version: inv.get(r.productId)?.version ?? 0 }))
          .sort((a, b) => a.sku.localeCompare(b.sku)),
      },
      preview: {
        title: 'Annullamento ordine',
        order_number: o.number,
        customer: { customer_code: o.customerCode, name: o.company ?? `${o.first} ${o.last}` },
        current_status: o.status,
        total: Number(o.total),
        reason: input.reason,
        restock: restock.map((r) => ({
          sku: r.sku,
          name: r.name,
          quantity: r.quantity,
          stock_before: r.before,
          stock_after: r.after,
        })),
        warnings: [] as string[],
      },
    };
  }

  async cancelOrder(ctx: SessionContext, rawInput: unknown, opts: { actor: Actor; toolExecutionId?: string | null }) {
    const tx = this.db as Tx;
    const built = await this.buildCancelSnapshot(ctx, rawInput, { lock: true });
    await tx
      .update(orders)
      .set({ status: 'cancelled', cancelledAt: new Date(), cancellationReason: built.input.reason })
      .where(and(eq(orders.sessionId, ctx.sessionId), eq(orders.id, built.order.id)));
    for (const r of built.restock) {
      await tx
        .update(inventory)
        .set({ quantityOnHand: sql`${inventory.quantityOnHand} + ${r.quantity}` })
        .where(and(eq(inventory.sessionId, ctx.sessionId), eq(inventory.productId, r.productId)));
    }
    if (built.restock.length > 0) {
      await tx.insert(inventoryMovements).values(
        built.restock.map((r) => ({
          sessionId: ctx.sessionId,
          productId: r.productId,
          movementType: 'cancellation_restock' as const,
          quantityDelta: r.quantity,
          quantityAfter: r.after,
          orderId: built.order.id,
          toolExecutionId: opts.toolExecutionId ?? null,
          actorType: opts.actor,
          reason: `Annullamento ${built.order.number}: ${built.input.reason}`.slice(0, 300),
        })),
      );
    }
    return {
      order_number: built.order.number,
      previous_status: built.order.status,
      new_status: 'cancelled' as const,
      restocked: built.restock.map((r) => ({ sku: r.sku, quantity: r.quantity, new_on_hand: r.after })),
    };
  }
}
