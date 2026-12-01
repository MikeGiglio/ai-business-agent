/**
 * Analisi delle vendite e indicatori della dashboard.
 * Definizioni (documentate anche nello schema del tool): fatturato NETTO = IVA esclusa; gli ordini annullati
 * sono esclusi salvo `include_cancelled`; le date sono giorni del calendario italiano (Europe/Rome).
 */
import { sql } from 'drizzle-orm';
import type { DbOrTx } from '@/server/db/connection';
import type { SessionContext } from './context';
import { salesSummaryInput } from './schemas';
import { parseInput } from './validation';

// eslint-disable-next-line no-restricted-syntax -- espressione costante, nessun input
const localDate = sql.raw(`(o.created_at AT TIME ZONE 'Europe/Rome')::date`);
const TRUNC_UNITS = { day: `'day'`, week: `'week'`, month: `'month'` } as const;

export class SalesService {
  constructor(private readonly db: DbOrTx) {}

  async summary(ctx: SessionContext, rawInput: unknown) {
    const input = parseInput(salesSummaryInput, rawInput);
    const statusFilter = input.include_cancelled ? sql`true` : sql`o.status <> 'cancelled'`;
    const base = sql`o.session_id = ${ctx.sessionId} AND ${localDate} BETWEEN ${input.date_from}::date AND ${input.date_to}::date`;

    const totals = (
      await this.db.execute<{ revenue: string; vat: string; orders: number; cancelled: number }>(sql`
        SELECT coalesce(sum(o.subtotal) FILTER (WHERE ${statusFilter}), 0)::text AS revenue,
               coalesce(sum(o.vat_amount) FILTER (WHERE ${statusFilter}), 0)::text AS vat,
               (count(*) FILTER (WHERE ${statusFilter}))::int AS orders,
               (count(*) FILTER (WHERE o.status = 'cancelled'))::int AS cancelled
        FROM orders o WHERE ${base}`)
    ).rows[0]!;
    const units =
      (
        await this.db.execute<{ units: number }>(sql`
          SELECT coalesce(sum(oi.quantity), 0)::int AS units
          FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE ${base} AND ${statusFilter}`)
      ).rows[0]?.units ?? 0;

    let breakdownSql;
    if (input.group_by === 'category' || input.group_by === 'product') {
      const key = input.group_by === 'category' ? sql`c.slug` : sql`p.sku`;
      const label = input.group_by === 'category' ? sql`c.name` : sql`p.name`;
      breakdownSql = sql`
        SELECT ${key} AS key, ${label} AS label, sum(oi.line_total)::text AS revenue,
               count(DISTINCT o.id)::int AS orders, sum(oi.quantity)::int AS units
        FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
        JOIN categories c ON c.id = p.category_id
        WHERE ${base} AND ${statusFilter} GROUP BY 1, 2 ORDER BY sum(oi.line_total) DESC`;
    } else {
      // L'unità entra nel testo SQL (deve essere identica in SELECT e GROUP BY), ma solo da questa tabella fissa:
      // nessun carattere che arriva dall'input finisce nella query (audit FASE 14).
      // eslint-disable-next-line no-restricted-syntax -- valore preso da TRUNC_UNITS, non dall'input
      const unit = sql.raw(TRUNC_UNITS[input.group_by]);
      breakdownSql = sql`
        SELECT to_char(date_trunc(${unit}, ${localDate}), 'YYYY-MM-DD') AS key,
               to_char(date_trunc(${unit}, ${localDate}), 'YYYY-MM-DD') AS label,
               sum(o.subtotal)::text AS revenue, count(*)::int AS orders,
               coalesce(sum((SELECT sum(quantity) FROM order_items oi WHERE oi.order_id = o.id)), 0)::int AS units
        FROM orders o WHERE ${base} AND ${statusFilter} GROUP BY 1, 2 ORDER BY 1`;
    }
    const breakdown = (
      await this.db.execute<{ key: string; label: string; revenue: string; orders: number; units: number }>(
        breakdownSql,
      )
    ).rows;

    const top = (
      await this.db.execute<{ sku: string; name: string; revenue: string; units: number }>(sql`
        SELECT p.sku, p.name, sum(oi.line_total)::text AS revenue, sum(oi.quantity)::int AS units
        FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
        WHERE ${base} AND ${statusFilter} GROUP BY p.sku, p.name ORDER BY sum(oi.line_total) DESC, p.sku LIMIT ${input.top_n}`)
    ).rows;

    const revenue = Number(totals.revenue);
    return {
      period: { from: input.date_from, to: input.date_to, timezone: 'Europe/Rome' },
      definitions: 'Fatturato netto = IVA esclusa; ordini annullati esclusi salvo include_cancelled.',
      totals: {
        revenue_net: revenue,
        vat: Number(totals.vat),
        orders: totals.orders,
        units,
        avg_order_value: totals.orders > 0 ? Math.round((revenue / totals.orders) * 100) / 100 : 0,
        cancelled_orders: totals.cancelled,
      },
      breakdown: breakdown.map((b) => ({
        key: b.key,
        label: b.label,
        revenue_net: Number(b.revenue),
        orders: b.orders,
        units: b.units,
      })),
      top_products: top.map((t) => ({ sku: t.sku, name: t.name, revenue_net: Number(t.revenue), units: t.units })),
    };
  }

  /** Indicatori per la dashboard Overview. */
  async dashboard(ctx: SessionContext) {
    const kpi = (
      await this.db.execute<{
        products: number;
        customers: number;
        orders: number;
        open_orders: number;
        revenue_30d: string;
        revenue_ytd: string;
      }>(sql`
        SELECT (SELECT count(*)::int FROM products WHERE is_active) AS products,
               (SELECT count(*)::int FROM customers) AS customers,
               (SELECT count(*)::int FROM orders WHERE session_id = ${ctx.sessionId}) AS orders,
               (SELECT count(*)::int FROM orders WHERE session_id = ${ctx.sessionId} AND status IN ('pending','confirmed')) AS open_orders,
               (SELECT coalesce(sum(subtotal),0)::text FROM orders WHERE session_id = ${ctx.sessionId} AND status <> 'cancelled'
                  AND created_at >= now() - interval '30 days') AS revenue_30d,
               (SELECT coalesce(sum(subtotal),0)::text FROM orders WHERE session_id = ${ctx.sessionId} AND status <> 'cancelled'
                  AND date_trunc('year', created_at) = date_trunc('year', now())) AS revenue_ytd`)
    ).rows[0]!;
    const monthly = (
      await this.db.execute<{ month: string; revenue: string; orders: number }>(sql`
        SELECT to_char(date_trunc('month', (created_at AT TIME ZONE 'Europe/Rome')), 'YYYY-MM') AS month,
               sum(subtotal)::text AS revenue, count(*)::int AS orders
        FROM orders WHERE session_id = ${ctx.sessionId} AND status <> 'cancelled'
          AND created_at >= date_trunc('month', now()) - interval '11 months'
        GROUP BY 1 ORDER BY 1`)
    ).rows;
    return {
      products: kpi.products,
      customers: kpi.customers,
      orders: kpi.orders,
      open_orders: kpi.open_orders,
      revenue_30d: Number(kpi.revenue_30d),
      revenue_ytd: Number(kpi.revenue_ytd),
      monthly: monthly.map((m) => ({ month: m.month, revenue_net: Number(m.revenue), orders: m.orders })),
    };
  }
}
