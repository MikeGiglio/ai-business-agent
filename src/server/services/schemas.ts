/**
 * Schemi Zod degli INPUT delle operazioni di business: un'unica fonte usata
 * 1) dai Business Services (difesa in profondità),
 * 2) dal server MCP come `inputSchema` dei tool (diventano JSON Schema visibili al modello),
 * 3) dai form dell'interfaccia.
 * Le descrizioni (`.describe`) sono in italiano e finiscono nello schema che il modello legge.
 */
import { z } from 'zod';

export const SKU_REGEX = /^[A-Z]{3}-\d{4}$/;
export const CUSTOMER_CODE_REGEX = /^CUS-\d{5}$/;
export const ORDER_NUMBER_REGEX = /^ORD-\d{4}-\d{5}$/;

export const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(SKU_REGEX, 'SKU nel formato AAA-0000, es. MON-0001')
  .describe('Codice prodotto, es. MON-0001');
export const customerCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(CUSTOMER_CODE_REGEX, 'Codice cliente nel formato CUS-00000')
  .describe('Codice cliente, es. CUS-00017');
export const orderNumberSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(ORDER_NUMBER_REGEX, 'Numero ordine nel formato ORD-AAAA-00000')
  .describe("Numero d'ordine, es. ORD-2026-00042");
const isoDate = z.iso.date().describe('Data nel formato AAAA-MM-GG');

export const searchProductsInput = z
  .object({
    query: z.string().trim().min(2).max(100).optional().describe('Testo da cercare in nome, marca o SKU'),
    category: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .optional()
      .describe('Slug della categoria, es. monitor, notebook, periferiche'),
    min_price: z.number().min(0).max(100_000).optional().describe('Prezzo minimo IVA esclusa (euro)'),
    max_price: z.number().min(0).max(100_000).optional().describe('Prezzo massimo IVA esclusa (euro)'),
    in_stock_only: z.boolean().default(false).describe('Solo prodotti disponibili'),
    limit: z.number().int().min(1).max(25).default(10),
  })
  .strict()
  .refine((v) => v.query || v.category || v.min_price !== undefined || v.max_price !== undefined || v.in_stock_only, {
    message: 'Indicare almeno un criterio di ricerca',
  })
  .refine((v) => v.min_price === undefined || v.max_price === undefined || v.min_price <= v.max_price, {
    message: 'min_price deve essere minore o uguale a max_price',
  });

export const getProductDetailsInput = z.object({ sku: skuSchema }).strict();

export const checkStockInput = z.union([
  z
    .object({
      items: z
        .array(
          z
            .object({ sku: skuSchema, quantity: z.number().int().min(1).max(10_000).describe('Quantità richiesta') })
            .strict(),
        )
        .min(1)
        .max(20)
        .refine((items) => new Set(items.map((i) => i.sku)).size === items.length, { message: 'SKU duplicati' })
        .describe('Prodotti e quantità da verificare'),
    })
    .strict(),
  z
    .object({
      filter: z
        .enum(['out_of_stock', 'low_stock'])
        .describe('out_of_stock: giacenza 0. low_stock: giacenza tra 1 e la soglia di riordino (esauriti esclusi)'),
      limit: z.number().int().min(1).max(50).default(20),
    })
    .strict(),
]);

export const getCustomerInput = z.union([
  z.object({ customer_code: customerCodeSchema }).strict(),
  z.object({ email: z.email().max(160).describe('Email del cliente') }).strict(),
  z
    .object({ search: z.string().trim().min(2).max(60).describe('Nome, cognome o ragione sociale da cercare') })
    .strict(),
]);

export const getOrderInput = z.object({ order_number: orderNumberSchema }).strict();

export const listOrdersInput = z
  .object({
    customer_code: customerCodeSchema.optional(),
    status: z.enum(['pending', 'confirmed', 'shipped', 'delivered', 'cancelled']).optional(),
    date_from: isoDate.optional(),
    date_to: isoDate.optional(),
    sort: z.enum(['newest', 'oldest', 'total_desc']).default('newest'),
    limit: z.number().int().min(1).max(50).default(20),
    offset: z.number().int().min(0).max(1000).default(0),
  })
  .strict()
  .refine((v) => !v.date_from || !v.date_to || v.date_from <= v.date_to, {
    message: 'date_from deve precedere date_to',
  });

export const salesSummaryInput = z
  .object({
    date_from: isoDate,
    date_to: isoDate,
    group_by: z.enum(['day', 'week', 'month', 'category', 'product']).default('month'),
    top_n: z.number().int().min(1).max(20).default(5),
    include_cancelled: z.boolean().default(false),
  })
  .strict()
  .refine((v) => v.date_from <= v.date_to, { message: 'date_from deve precedere date_to' })
  .refine((v) => (Date.parse(v.date_to) - Date.parse(v.date_from)) / 86_400_000 <= 366, {
    message: 'Il periodo massimo è di 366 giorni',
  });

export const createOrderInput = z
  .object({
    customer_code: customerCodeSchema,
    items: z
      .array(
        z.object({ sku: skuSchema, quantity: z.number().int().min(1).max(100).describe('Quantità (1-100)') }).strict(),
      )
      .min(1)
      .max(20)
      .refine((items) => new Set(items.map((i) => i.sku)).size === items.length, {
        message: 'SKU duplicati nelle righe',
      }),
    notes: z.string().trim().max(500).optional().describe('Note facoltative'),
  })
  .strict();

export const cancelOrderInput = z
  .object({
    order_number: orderNumberSchema,
    reason: z.string().trim().min(5).max(300).describe("Motivo dell'annullamento"),
  })
  .strict();

export const updateStockInput = z
  .object({
    sku: skuSchema,
    quantity_change: z
      .number()
      .int()
      .min(-10_000)
      .max(10_000)
      .refine((n) => n !== 0, { message: 'La variazione non può essere zero' })
      .describe('Variazione di giacenza: positiva per carichi, negativa per scarichi'),
    reason: z.enum(['restock', 'damage', 'inventory_count', 'return', 'correction']).describe('Causale del movimento'),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

export type SearchProductsInput = z.infer<typeof searchProductsInput>;
export type CheckStockInput = z.infer<typeof checkStockInput>;
export type GetCustomerInput = z.infer<typeof getCustomerInput>;
export type ListOrdersInput = z.infer<typeof listOrdersInput>;
export type SalesSummaryInput = z.infer<typeof salesSummaryInput>;
export type CreateOrderInput = z.infer<typeof createOrderInput>;
export type CancelOrderInput = z.infer<typeof cancelOrderInput>;
export type UpdateStockInput = z.infer<typeof updateStockInput>;
