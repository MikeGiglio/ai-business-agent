/**
 * Magazzino della sessione: verifica disponibilità, elenchi, movimenti e variazione di giacenza.
 * La scrittura (`adjustStock`) avviene sempre dentro una transazione con blocco di riga (SELECT … FOR UPDATE).
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DbOrTx, Tx } from '@/server/db/connection';
import { inventory, inventoryMovements, products } from '@/server/db/schema';
import type { Actor, SessionContext } from './context';
import { DomainError } from './errors';
import { stockStatus } from './product-service';
import { checkStockInput, updateStockInput, type UpdateStockInput } from './schemas';
import { parseInput } from './validation';

const MOVEMENT_BY_REASON = {
  restock: 'restock',
  damage: 'damage',
  inventory_count: 'inventory_count',
  return: 'return',
  correction: 'correction',
} as const;

export const REASON_LABEL: Record<UpdateStockInput['reason'], string> = {
  restock: 'Riassortimento',
  damage: 'Merce danneggiata',
  inventory_count: 'Rettifica da inventario',
  return: 'Reso',
  correction: 'Correzione',
};

export class InventoryService {
  constructor(private readonly db: DbOrTx) {}

  /** Disponibilità per SKU e quantità richieste, oppure elenco esauriti / sotto soglia. */
  async checkStock(ctx: SessionContext, rawInput: unknown) {
    const input = parseInput(checkStockInput, rawInput);
    if ('items' in input) {
      const skus = input.items.map((i) => i.sku);
      const rows = await this.db
        .select({
          sku: products.sku,
          name: products.name,
          qty: inventory.quantityOnHand,
          reorder: inventory.reorderLevel,
        })
        .from(products)
        .innerJoin(inventory, and(eq(inventory.productId, products.id), eq(inventory.sessionId, ctx.sessionId)))
        .where(inArray(products.sku, skus));
      const bySku = new Map(rows.map((r) => [r.sku, r]));
      const items = input.items
        .filter((i) => bySku.has(i.sku))
        .map((i) => {
          const r = bySku.get(i.sku)!;
          return {
            sku: r.sku,
            name: r.name,
            requested: i.quantity,
            available: r.qty,
            sufficient: r.qty >= i.quantity,
            status: stockStatus(r.qty, r.reorder),
            reorder_level: r.reorder,
          };
        });
      const missing = skus.filter((s) => !bySku.has(s));
      return { items, all_sufficient: missing.length === 0 && items.every((i) => i.sufficient), missing_skus: missing };
    }
    const where =
      input.filter === 'out_of_stock'
        ? sql`${inventory.quantityOnHand} = 0`
        : sql`${inventory.quantityOnHand} > 0 AND ${inventory.quantityOnHand} <= ${inventory.reorderLevel}`;
    const rows = await this.db
      .select({
        sku: products.sku,
        name: products.name,
        qty: inventory.quantityOnHand,
        reorder: inventory.reorderLevel,
      })
      .from(products)
      .innerJoin(inventory, and(eq(inventory.productId, products.id), eq(inventory.sessionId, ctx.sessionId)))
      .where(where)
      .orderBy(asc(products.sku))
      .limit(input.limit);
    return {
      items: rows.map((r) => ({
        sku: r.sku,
        name: r.name,
        available: r.qty,
        status: stockStatus(r.qty, r.reorder),
        reorder_level: r.reorder,
      })),
      missing_skus: [] as string[],
    };
  }

  /** Conteggi per la dashboard: disponibili, limitati, esauriti. */
  async statusCounts(ctx: SessionContext) {
    const [r] = await this.db
      .select({
        available: sql<number>`count(*) filter (where ${inventory.quantityOnHand} > ${inventory.reorderLevel})::int`,
        low: sql<number>`count(*) filter (where ${inventory.quantityOnHand} > 0 and ${inventory.quantityOnHand} <= ${inventory.reorderLevel})::int`,
        out: sql<number>`count(*) filter (where ${inventory.quantityOnHand} = 0)::int`,
        units: sql<number>`coalesce(sum(${inventory.quantityOnHand}), 0)::int`,
      })
      .from(inventory)
      .where(eq(inventory.sessionId, ctx.sessionId));
    return r ?? { available: 0, low: 0, out: 0, units: 0 };
  }

  async listMovements(ctx: SessionContext, filters: { sku?: string; limit?: number; offset?: number }) {
    const conditions = [eq(inventoryMovements.sessionId, ctx.sessionId)];
    if (filters.sku) conditions.push(eq(products.sku, filters.sku));
    return this.db
      .select({
        id: inventoryMovements.id,
        sku: products.sku,
        name: products.name,
        type: inventoryMovements.movementType,
        delta: inventoryMovements.quantityDelta,
        after: inventoryMovements.quantityAfter,
        actor: inventoryMovements.actorType,
        reason: inventoryMovements.reason,
        createdAt: inventoryMovements.createdAt,
      })
      .from(inventoryMovements)
      .innerJoin(products, eq(products.id, inventoryMovements.productId))
      .where(and(...conditions))
      .orderBy(desc(inventoryMovements.createdAt))
      .limit(Math.min(filters.limit ?? 50, 200))
      .offset(filters.offset ?? 0);
  }

  /**
   * Legge (e, se `lock`, BLOCCA) la riga di giacenza coinvolta e prepara anteprima + snapshot.
   * Lo snapshot contiene valori e `version`: serve a capire se i dati sono cambiati dopo l'anteprima (correzione C04).
   */
  async buildAdjustSnapshot(ctx: SessionContext, rawInput: unknown, opts: { lock: boolean }) {
    const input = parseInput(updateStockInput, rawInput);
    const query = this.db
      .select({
        productId: products.id,
        sku: products.sku,
        name: products.name,
        qty: inventory.quantityOnHand,
        reorder: inventory.reorderLevel,
        version: inventory.version,
      })
      .from(inventory)
      .innerJoin(products, eq(products.id, inventory.productId))
      .where(and(eq(inventory.sessionId, ctx.sessionId), eq(products.sku, input.sku)));
    const [row] = opts.lock ? await query.for('update', { of: inventory }) : await query;
    if (!row) throw new DomainError('NOT_FOUND', `Prodotto ${input.sku} non trovato`, { sku: input.sku });
    const newQty = row.qty + input.quantity_change;
    if (newQty < 0) {
      throw new DomainError('INSUFFICIENT_STOCK', `Giacenza insufficiente per ${input.sku}: disponibili ${row.qty}`, {
        sku: input.sku,
        available: row.qty,
        requested_change: input.quantity_change,
      });
    }
    return {
      input,
      row,
      newQty,
      snapshot: {
        tool: 'update_stock',
        inventory: [{ sku: row.sku, quantity_on_hand: row.qty, version: row.version }],
      },
      preview: {
        title: 'Aggiornamento di magazzino',
        sku: row.sku,
        name: row.name,
        reason: REASON_LABEL[input.reason],
        note: input.note ?? null,
        quantity_change: input.quantity_change,
        previous_qty: row.qty,
        new_qty: newQty,
        status_before: stockStatus(row.qty, row.reorder),
        status_after: stockStatus(newQty, row.reorder),
        warnings:
          newQty <= row.reorder && newQty > 0
            ? [`Dopo l'operazione ${row.sku} resta sotto la soglia di riordino (${row.reorder}).`]
            : [],
      },
    };
  }

  /** Variazione di giacenza (scrittura). Deve essere chiamata dentro una transazione. */
  async adjustStock(ctx: SessionContext, rawInput: unknown, opts: { actor: Actor; toolExecutionId?: string | null }) {
    const tx = this.db as Tx;
    const built = await new InventoryService(tx).buildAdjustSnapshot(ctx, rawInput, { lock: true });
    const { input, row, newQty } = built;
    const [updated] = await tx
      .update(inventory)
      .set({ quantityOnHand: newQty })
      .where(and(eq(inventory.sessionId, ctx.sessionId), eq(inventory.productId, row.productId)))
      .returning({ version: inventory.version });
    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        sessionId: ctx.sessionId,
        productId: row.productId,
        movementType: MOVEMENT_BY_REASON[input.reason],
        quantityDelta: input.quantity_change,
        quantityAfter: newQty,
        actorType: opts.actor,
        toolExecutionId: opts.toolExecutionId ?? null,
        reason: input.note ? `${REASON_LABEL[input.reason]}: ${input.note}` : REASON_LABEL[input.reason],
      })
      .returning({ id: inventoryMovements.id });
    return {
      sku: row.sku,
      previous_qty: row.qty,
      new_qty: newQty,
      status_before: built.preview.status_before,
      status_after: built.preview.status_after,
      movement_id: movement!.id,
      version: updated!.version,
    };
  }
}
