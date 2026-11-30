/**
 * BUDGET con PRENOTAZIONE ATOMICA (correzione C02, ADR-013) e LEDGER storico dei consumi (C01).
 *
 * Prima di ogni chiamata al modello si prenota il costo massimo plausibile su TUTTI gli ambiti
 * (globale mensile → codice d'accesso mensile → sessione → run), in UNA transazione e in ordine fisso:
 *   UPDATE budget_counters SET reserved = reserved + x WHERE … AND spent + reserved + x <= limit
 * Se anche un solo ambito non ha capienza, la transazione viene annullata e il modello NON viene chiamato.
 * Il blocco di riga serializza le richieste simultanee: niente sforamenti (spike E).
 * Dopo la risposta si "salda": la prenotazione diventa spesa effettiva e si scrive una riga nel ledger.
 */
import { and, eq, lt, sql } from 'drizzle-orm';
import type { BudgetLimits } from '@/config/defaults';
import type { Database } from '@/server/db/connection';
import { accessCodes, aiUsageLedger, budgetCounters, budgetReservations } from '@/server/db/schema';
import type { SessionContext } from '@/server/domain/context';
import type { ModelPricing } from '@/server/providers/model-config';
import type { ModelUsage } from '@/server/providers/model-provider';

export interface BudgetScope {
  scope: 'global' | 'access_code' | 'session' | 'run';
  scopeRef: string;
  period: string;
  limitUsd: number;
}

export interface LedgerEntry {
  provider: 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'mock';
  modelId: string;
  ctx: SessionContext;
  runId: string | null;
  stepKey: string | null;
  callStatus: 'success' | 'error' | 'lost';
  usage: ModelUsage | null;
  pricing: ModelPricing | null;
  costUsd: number | null;
  latencyMs: number | null;
}

export type ReserveResult =
  { ok: true; reservationId: string | null; amountUsd: number } | { ok: false; scope: BudgetScope['scope'] };

const money = (n: number) => n.toFixed(6);
const monthKey = (d = new Date()) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
class BudgetExceeded extends Error {
  constructor(readonly scope: BudgetScope['scope']) {
    super(`Budget esaurito: ${scope}`);
  }
}

export class BudgetGuard {
  constructor(
    private readonly db: Database,
    private readonly opts: { reservationTtlSeconds: number },
  ) {}

  /** Ambiti di budget applicabili a un run, nell'ordine fisso di prenotazione. */
  async scopesFor(ctx: SessionContext, runId: string, limits: BudgetLimits): Promise<BudgetScope[]> {
    const month = monthKey();
    const scopes: BudgetScope[] = [
      { scope: 'global', scopeRef: 'all', period: month, limitUsd: limits.globalMonthlyUsd },
    ];
    let sessionLimit = limits.sessionUsd;
    if (ctx.accessCodeId) {
      const [ac] = await this.db
        .select({ monthly: accessCodes.monthlyBudgetUsd, session: accessCodes.sessionBudgetUsd })
        .from(accessCodes)
        .where(eq(accessCodes.id, ctx.accessCodeId));
      scopes.push({
        scope: 'access_code',
        scopeRef: ctx.accessCodeId,
        period: month,
        limitUsd: Number(ac?.monthly ?? limits.accessCodeMonthlyUsd),
      });
      sessionLimit = Number(ac?.session ?? limits.sessionUsd);
    }
    scopes.push({ scope: 'session', scopeRef: ctx.sessionId, period: 'lifetime', limitUsd: sessionLimit });
    scopes.push({ scope: 'run', scopeRef: runId, period: 'lifetime', limitUsd: limits.runUsd });
    return scopes;
  }

  /** Prenotazione atomica su tutti gli ambiti. Con importo 0 (modelli gratuiti o locali) non serve prenotare. */
  async reserve(scopes: BudgetScope[], amountUsd: number, runId: string | null): Promise<ReserveResult> {
    if (amountUsd <= 0) return { ok: true, reservationId: null, amountUsd: 0 };
    try {
      return await this.db.transaction(async (tx) => {
        for (const s of scopes) {
          // Crea il contatore se manca; il limite si aggiorna sempre (l'admin può averlo cambiato).
          await tx
            .insert(budgetCounters)
            .values({ scope: s.scope, scopeRef: s.scopeRef, period: s.period, limitUsd: money(s.limitUsd) })
            .onConflictDoUpdate({
              target: [budgetCounters.scope, budgetCounters.scopeRef, budgetCounters.period],
              set: { limitUsd: money(s.limitUsd), updatedAt: new Date() },
            });
        }
        for (const s of scopes) {
          const updated = await tx
            .update(budgetCounters)
            .set({
              reservedUsd: sql`${budgetCounters.reservedUsd} + ${money(amountUsd)}::numeric`,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(budgetCounters.scope, s.scope),
                eq(budgetCounters.scopeRef, s.scopeRef),
                eq(budgetCounters.period, s.period),
                sql`${budgetCounters.spentUsd} + ${budgetCounters.reservedUsd} + ${money(amountUsd)}::numeric <= ${budgetCounters.limitUsd}`,
              ),
            )
            .returning({ scope: budgetCounters.scope });
          if (updated.length === 0) throw new BudgetExceeded(s.scope); // → ROLLBACK di tutta la transazione
        }
        const [r] = await tx
          .insert(budgetReservations)
          .values({
            runId,
            counterKeys: scopes.map(({ scope, scopeRef, period }) => ({ scope, scopeRef, period })),
            amountUsd: money(amountUsd),
            expiresAt: new Date(Date.now() + this.opts.reservationTtlSeconds * 1000),
          })
          .returning({ id: budgetReservations.id });
        return { ok: true as const, reservationId: r!.id, amountUsd };
      });
    } catch (e) {
      if (e instanceof BudgetExceeded) return { ok: false, scope: e.scope };
      throw e;
    }
  }

  /**
   * Saldo dopo la chiamata: la prenotazione si chiude e la spesa effettiva (stimata dai token) si aggiunge ai contatori.
   * Se il costo reale non è noto (token non restituiti), si addebita PRUDENTEMENTE l'intera prenotazione.
   * Scrive sempre una riga nel ledger (anche per le chiamate fallite).
   */
  async settle(
    reservationId: string | null,
    entry: LedgerEntry,
    opts: { chargeOnUnknown?: boolean } = {},
  ): Promise<string> {
    return this.db.transaction(async (tx) => {
      const [ledger] = await tx
        .insert(aiUsageLedger)
        .values({
          provider: entry.provider,
          modelId: entry.modelId,
          sessionId: entry.ctx.sessionId,
          sessionKind: entry.ctx.kind,
          accessCodeId: entry.ctx.accessCodeId,
          runId: entry.runId,
          stepKey: entry.stepKey,
          callStatus: entry.callStatus,
          inputTokens: entry.usage?.inputTokens ?? null,
          outputTokens: entry.usage?.outputTokens ?? null,
          cacheReadTokens: entry.usage?.cacheReadTokens ?? null,
          cacheWriteTokens: entry.usage?.cacheWriteTokens ?? null,
          usageSource: entry.usage?.source ?? 'unavailable',
          pricingSnapshot: entry.pricing,
          estimatedCostUsd: entry.costUsd === null ? null : money(entry.costUsd),
          reservationId,
          latencyMs: entry.latencyMs,
        })
        .returning({ id: aiUsageLedger.id });
      if (!reservationId) return ledger!.id;

      const [res] = await tx
        .select()
        .from(budgetReservations)
        .where(eq(budgetReservations.id, reservationId))
        .for('update');
      if (!res || res.status !== 'reserved') return ledger!.id; // già scaduta e addebitata dal recupero
      const amount = Number(res.amountUsd);
      const charge = entry.costUsd ?? (opts.chargeOnUnknown === false ? 0 : amount);
      for (const k of res.counterKeys as Array<{ scope: BudgetScope['scope']; scopeRef: string; period: string }>) {
        await tx
          .update(budgetCounters)
          .set({
            reservedUsd: sql`greatest(${budgetCounters.reservedUsd} - ${money(amount)}::numeric, 0)`,
            spentUsd: sql`${budgetCounters.spentUsd} + ${money(charge)}::numeric`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(budgetCounters.scope, k.scope),
              eq(budgetCounters.scopeRef, k.scopeRef),
              eq(budgetCounters.period, k.period),
            ),
          );
      }
      await tx
        .update(budgetReservations)
        .set({
          status: charge > 0 || entry.callStatus === 'success' ? 'settled' : 'released',
          settledAt: new Date(),
          actualCostUsd: money(charge),
          ledgerId: ledger!.id,
        })
        .where(eq(budgetReservations.id, reservationId));
      return ledger!.id;
    });
  }

  /**
   * Recupero (cron): una prenotazione rimasta aperta oltre la scadenza significa che la funzione è caduta durante la
   * chiamata. Non sappiamo quanto è costata: si addebita l'intero importo prenotato (scelta prudente, C05).
   */
  async expireStaleReservations(now = new Date()): Promise<number> {
    const stale = await this.db
      .select()
      .from(budgetReservations)
      .where(and(eq(budgetReservations.status, 'reserved'), lt(budgetReservations.expiresAt, now)));
    for (const r of stale) {
      await this.db.transaction(async (tx) => {
        const [locked] = await tx
          .select()
          .from(budgetReservations)
          .where(eq(budgetReservations.id, r.id))
          .for('update');
        if (!locked || locked.status !== 'reserved') return;
        for (const k of locked.counterKeys as Array<{
          scope: BudgetScope['scope'];
          scopeRef: string;
          period: string;
        }>) {
          await tx
            .update(budgetCounters)
            .set({
              reservedUsd: sql`greatest(${budgetCounters.reservedUsd} - ${locked.amountUsd}::numeric, 0)`,
              spentUsd: sql`${budgetCounters.spentUsd} + ${locked.amountUsd}::numeric`,
            })
            .where(
              and(
                eq(budgetCounters.scope, k.scope),
                eq(budgetCounters.scopeRef, k.scopeRef),
                eq(budgetCounters.period, k.period),
              ),
            );
        }
        await tx
          .update(budgetReservations)
          .set({ status: 'expired_charged', settledAt: now, actualCostUsd: locked.amountUsd })
          .where(eq(budgetReservations.id, locked.id));
      });
    }
    return stale.length;
  }

  /** Stato dei contatori per un contesto (per la UI: budget residuo). */
  async status(ctx: SessionContext, limits: BudgetLimits) {
    const scopes = (await this.scopesFor(ctx, 'n/a', limits)).filter((s) => s.scope !== 'run');
    const rows = await Promise.all(
      scopes.map(async (s) => {
        const [c] = await this.db
          .select()
          .from(budgetCounters)
          .where(
            and(
              eq(budgetCounters.scope, s.scope),
              eq(budgetCounters.scopeRef, s.scopeRef),
              eq(budgetCounters.period, s.period),
            ),
          );
        return {
          scope: s.scope,
          period: s.period,
          limitUsd: s.limitUsd,
          spentUsd: Number(c?.spentUsd ?? 0),
          reservedUsd: Number(c?.reservedUsd ?? 0),
        };
      }),
    );
    return rows;
  }
}
