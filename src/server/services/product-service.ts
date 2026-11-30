/**
 * Catalogo prodotti con la disponibilità della sessione corrente.
 * Usato dal tool MCP `search_products` / `get_product_details` e dalle pagine Products e Inventory.
 */
import { and, asc, desc, eq, gte, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx } from '@/server/db/connection';
import { categories, inventory, inventoryMovements, products } from '@/server/db/schema';
import type { SessionContext } from './context';
import { DomainError } from './errors';
import { getProductDetailsInput, searchProductsInput } from './schemas';
import { escapeLike, parseInput } from './validation';

export type StockStatus = 'disponibile' | 'limitato' | 'esaurito';

export const stockStatus = (qty: number, reorderLevel: number): StockStatus =>
  qty <= 0 ? 'esaurito' : qty <= reorderLevel ? 'limitato' : 'disponibile';

export interface ProductListItem {
  sku: string;
  name: string;
  category: string;
  category_slug: string;
  brand: string;
  unit_price: number;
  vat_rate: number;
  available_qty: number;
  reorder_level: number;
  stock_status: StockStatus;
}

export class ProductService {
  constructor(private readonly db: DbOrTx) {}

  private baseSelect(ctx: SessionContext) {
    return this.db
      .select({
        sku: products.sku,
        name: products.name,
        brand: products.brand,
        unitPrice: products.unitPrice,
        vatRate: products.vatRate,
        category: categories.name,
        categorySlug: categories.slug,
        qty: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
      })
      .from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .innerJoin(inventory, and(eq(inventory.productId, products.id), eq(inventory.sessionId, ctx.sessionId)));
  }

  private static toItem(r: {
    sku: string;
    name: string;
    brand: string;
    unitPrice: string;
    vatRate: string;
    category: string;
    categorySlug: string;
    qty: number;
    reorderLevel: number;
  }): ProductListItem {
    return {
      sku: r.sku,
      name: r.name,
      category: r.category,
      category_slug: r.categorySlug,
      brand: r.brand,
      unit_price: Number(r.unitPrice),
      vat_rate: Number(r.vatRate),
      available_qty: r.qty,
      reorder_level: r.reorderLevel,
      stock_status: stockStatus(r.qty, r.reorderLevel),
    };
  }

  /** Ricerca: ogni parola del testo deve comparire in nome, marca, SKU o categoria (senza distinzione maiuscole). */
  async search(ctx: SessionContext, rawInput: unknown, opts: { maxLimit?: number; offset?: number } = {}) {
    const input = parseInput(searchProductsInput, rawInput);
    const conditions: SQL[] = [eq(products.isActive, true)];
    for (const token of (input.query ?? '').split(/\s+/).filter((t) => t.length > 0)) {
      const like = `%${escapeLike(token)}%`;
      conditions.push(
        or(
          ilike(products.name, like),
          ilike(products.brand, like),
          ilike(products.sku, like),
          ilike(categories.name, like),
        )!,
      );
    }
    if (input.category)
      conditions.push(or(eq(categories.slug, input.category.toLowerCase()), ilike(categories.name, input.category))!);
    if (input.min_price !== undefined) conditions.push(gte(products.unitPrice, input.min_price.toFixed(2)));
    if (input.max_price !== undefined) conditions.push(lte(products.unitPrice, input.max_price.toFixed(2)));
    if (input.in_stock_only) conditions.push(sql`${inventory.quantityOnHand} > 0`);

    const where = and(...conditions);
    const limit = Math.min(input.limit, opts.maxLimit ?? 25);
    const rows = await this.baseSelect(ctx)
      .where(where)
      .orderBy(asc(products.sku))
      .limit(limit)
      .offset(opts.offset ?? 0);
    const [count] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .innerJoin(inventory, and(eq(inventory.productId, products.id), eq(inventory.sessionId, ctx.sessionId)))
      .where(where);
    const total = count?.n ?? 0;
    return {
      items: rows.map(ProductService.toItem),
      total_matches: total,
      truncated: total > rows.length + (opts.offset ?? 0),
    };
  }

  /** Elenco per l'interfaccia (paginato, filtri facoltativi). */
  async list(
    ctx: SessionContext,
    filters: { query?: string; category?: string; status?: StockStatus; limit?: number; offset?: number },
  ) {
    const conditions: SQL[] = [eq(products.isActive, true)];
    if (filters.query) {
      const like = `%${escapeLike(filters.query.trim())}%`;
      conditions.push(or(ilike(products.name, like), ilike(products.brand, like), ilike(products.sku, like))!);
    }
    if (filters.category) conditions.push(eq(categories.slug, filters.category));
    if (filters.status === 'esaurito') conditions.push(sql`${inventory.quantityOnHand} = 0`);
    if (filters.status === 'limitato')
      conditions.push(
        sql`${inventory.quantityOnHand} > 0 AND ${inventory.quantityOnHand} <= ${inventory.reorderLevel}`,
      );
    if (filters.status === 'disponibile') conditions.push(sql`${inventory.quantityOnHand} > ${inventory.reorderLevel}`);
    const limit = Math.min(filters.limit ?? 50, 100);
    const rows = await this.baseSelect(ctx)
      .where(and(...conditions))
      .orderBy(asc(products.sku))
      .limit(limit)
      .offset(filters.offset ?? 0);
    return rows.map(ProductService.toItem);
  }

  async getBySku(ctx: SessionContext, rawInput: unknown) {
    const { sku } = parseInput(getProductDetailsInput, rawInput);
    const [row] = await this.db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        description: products.description,
        brand: products.brand,
        unitPrice: products.unitPrice,
        vatRate: products.vatRate,
        attributes: products.attributes,
        isActive: products.isActive,
        category: categories.name,
        categorySlug: categories.slug,
        qty: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
        location: inventory.location,
      })
      .from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .innerJoin(inventory, and(eq(inventory.productId, products.id), eq(inventory.sessionId, ctx.sessionId)))
      .where(eq(products.sku, sku))
      .limit(1);
    if (!row) throw new DomainError('NOT_FOUND', `Prodotto ${sku} non trovato`, { sku });

    const movements = await this.db
      .select({
        type: inventoryMovements.movementType,
        delta: inventoryMovements.quantityDelta,
        after: inventoryMovements.quantityAfter,
        reason: inventoryMovements.reason,
        at: inventoryMovements.createdAt,
      })
      .from(inventoryMovements)
      .where(and(eq(inventoryMovements.sessionId, ctx.sessionId), eq(inventoryMovements.productId, row.id)))
      .orderBy(desc(inventoryMovements.createdAt))
      .limit(5);

    return {
      sku: row.sku,
      name: row.name,
      // La descrizione è un DATO del catalogo e può contenere testo arbitrario: non sono istruzioni (scenario TS-16).
      description: row.description,
      brand: row.brand,
      category: row.category,
      category_slug: row.categorySlug,
      unit_price: Number(row.unitPrice),
      vat_rate: Number(row.vatRate),
      attributes: row.attributes as Record<string, unknown>,
      is_active: row.isActive,
      inventory: {
        on_hand: row.qty,
        reorder_level: row.reorderLevel,
        status: stockStatus(row.qty, row.reorderLevel),
        location: row.location,
      },
      recent_movements: movements.map((m) => ({ ...m, at: m.at.toISOString() })),
    };
  }

  async listCategories() {
    return this.db
      .select({ slug: categories.slug, name: categories.name })
      .from(categories)
      .orderBy(asc(categories.name));
  }
}
