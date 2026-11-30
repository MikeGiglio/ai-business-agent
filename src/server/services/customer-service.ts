/**
 * Anagrafica clienti (condivisa) con statistiche sugli ordini DELLA SESSIONE corrente.
 * La ricerca per testo segnala quando la richiesta è ambigua (più clienti corrispondenti): scenario TS-11.
 */
import { and, asc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx } from '@/server/db/connection';
import { customers, orders } from '@/server/db/schema';
import type { SessionContext } from './context';
import { DomainError } from './errors';
import { getCustomerInput } from './schemas';
import { escapeLike, parseInput } from './validation';

const publicFields = {
  id: customers.id,
  customer_code: customers.customerCode,
  customer_type: customers.customerType,
  company_name: customers.companyName,
  first_name: customers.firstName,
  last_name: customers.lastName,
  email: customers.email,
  city: customers.city,
  province: customers.province,
  region: customers.region,
  is_active: customers.isActive,
};

type CustomerRow = { [K in keyof typeof publicFields]: unknown } & { id: string; customer_code: string };

const displayName = (c: { company_name: unknown; first_name: unknown; last_name: unknown }) =>
  (c.company_name as string | null) ?? `${String(c.first_name)} ${String(c.last_name)}`;

export class CustomerService {
  constructor(private readonly db: DbOrTx) {}

  private async stats(ctx: SessionContext, customerId: string) {
    const [s] = await this.db
      .select({
        orders_count: sql<number>`count(*)::int`,
        total_spent: sql<string>`coalesce(sum(${orders.total}) filter (where ${orders.status} <> 'cancelled'), 0)::text`,
        last_order_at: sql<Date | null>`max(${orders.createdAt})`,
        open_orders: sql<number>`count(*) filter (where ${orders.status} in ('pending', 'confirmed'))::int`,
      })
      .from(orders)
      .where(and(eq(orders.sessionId, ctx.sessionId), eq(orders.customerId, customerId)));
    return {
      orders_count: s?.orders_count ?? 0,
      total_spent: Number(s?.total_spent ?? 0),
      last_order_at: s?.last_order_at ? new Date(s.last_order_at).toISOString() : null,
      open_orders: s?.open_orders ?? 0,
    };
  }

  private static present(c: CustomerRow) {
    const { id: _id, ...rest } = c;
    return { ...rest, display_name: displayName(c) };
  }

  /** Ricerca esatta (codice o email) oppure per testo (con segnalazione di ambiguità). */
  async find(ctx: SessionContext, rawInput: unknown) {
    const input = parseInput(getCustomerInput, rawInput);
    if ('customer_code' in input || 'email' in input) {
      const where =
        'customer_code' in input ? eq(customers.customerCode, input.customer_code) : eq(customers.email, input.email);
      const [c] = await this.db.select(publicFields).from(customers).where(where).limit(1);
      if (!c)
        throw new DomainError(
          'NOT_FOUND',
          'Cliente non trovato',
          'customer_code' in input ? { customer_code: input.customer_code } : {},
        );
      return { customer: CustomerService.present(c as CustomerRow), stats: await this.stats(ctx, c.id) };
    }
    const conditions: SQL[] = [];
    for (const token of input.search.split(/\s+/).filter((t) => t.length > 1)) {
      const like = `%${escapeLike(token)}%`;
      conditions.push(
        or(ilike(customers.firstName, like), ilike(customers.lastName, like), ilike(customers.companyName, like))!,
      );
    }
    // "signor Rossi": le parole di cortesia non devono far fallire la ricerca, quindi basta che ALMENO UNA parola corrisponda
    // e si ordinano i risultati per numero di parole trovate.
    const rows = await this.db
      .select(publicFields)
      .from(customers)
      .where(conditions.length > 0 ? or(...conditions) : undefined)
      .orderBy(asc(customers.customerCode))
      .limit(50);
    const tokens = input.search
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 1);
    const score = (r: (typeof rows)[number]) =>
      tokens.filter((t) =>
        [r.first_name, r.last_name, r.company_name ?? ''].some((f) => String(f).toLowerCase().includes(t)),
      ).length;
    const best = Math.max(0, ...rows.map(score));
    const matches = rows.filter((r) => score(r) === best && best > 0).slice(0, 10);
    if (matches.length === 0) throw new DomainError('NOT_FOUND', `Nessun cliente corrisponde a "${input.search}"`);
    return {
      matches: matches.map((m) => CustomerService.present(m as CustomerRow)),
      ambiguous: matches.length > 1,
      ...(matches.length > 1
        ? { hint: "Più clienti corrispondono: chiedere all'utente quale intende (codice cliente)." }
        : {}),
    };
  }

  /** Conteggio dei clienti per tipo (aziende, privati): filtri dell'elenco. */
  async typeCounts(): Promise<{ business: number; consumer: number }> {
    const rows = await this.db
      .select({ type: customers.customerType, n: sql<number>`count(*)::int` })
      .from(customers)
      .groupBy(customers.customerType);
    const map = Object.fromEntries(rows.map((r) => [r.type, r.n]));
    return { business: map.business ?? 0, consumer: map.consumer ?? 0 };
  }

  /** Elenco paginato per l'interfaccia. */
  async list(
    _ctx: SessionContext,
    filters: { query?: string; type?: 'business' | 'consumer'; limit?: number; offset?: number },
  ) {
    const conditions: SQL[] = [];
    if (filters.query) {
      const like = `%${escapeLike(filters.query.trim())}%`;
      conditions.push(
        or(
          ilike(customers.firstName, like),
          ilike(customers.lastName, like),
          ilike(customers.companyName, like),
          ilike(customers.customerCode, like),
        )!,
      );
    }
    if (filters.type) conditions.push(eq(customers.customerType, filters.type));
    const rows = await this.db
      .select(publicFields)
      .from(customers)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(customers.customerCode))
      .limit(Math.min(filters.limit ?? 50, 100))
      .offset(filters.offset ?? 0);
    return rows.map((r) => CustomerService.present(r as CustomerRow));
  }

  /** Dati interni (id e versione) usati dal servizio ordini per anteprime e snapshot. */
  async getInternalByCode(code: string) {
    const [c] = await this.db
      .select({
        id: customers.id,
        code: customers.customerCode,
        isActive: customers.isActive,
        version: customers.version,
        company: customers.companyName,
        first: customers.firstName,
        last: customers.lastName,
      })
      .from(customers)
      .where(eq(customers.customerCode, code))
      .limit(1);
    return c ?? null;
  }
}
