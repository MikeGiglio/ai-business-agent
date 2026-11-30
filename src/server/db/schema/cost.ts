/**
 * Consumi AI e budget — INDIPENDENTI dalle sessioni demo (correzioni C01 e C02, ADR-013).
 *
 * - `ai_usage_ledger`: registro storico di ogni chiamata a un modello. Solo aggiunta: un trigger blocca UPDATE e DELETE.
 *   Volutamente SENZA chiavi esterne verso sessioni e run: cancellare, far scadere o ripristinare una sessione
 *   non cancella né modifica lo storico dei consumi.
 * - `budget_counters` + `budget_reservations`: prenotazione atomica del budget prima di ogni chiamata al modello.
 * - `ai_cost_reconciliations`: costi REALI letti dalle console dei provider, tenuti distinti da quelli stimati.
 */
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './core';
import { aiProvider, budgetScope, callStatus, reservationStatus, sessionKind, usageSource } from './enums';

export const aiUsageLedger = pgTable(
  'ai_usage_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    provider: aiProvider('provider').notNull(),
    modelId: varchar('model_id', { length: 120 }).notNull(),
    // Riferimenti solo informativi (nessuna FK): sopravvivono alla cancellazione della sessione.
    sessionId: uuid('session_id'),
    sessionKind: sessionKind('session_kind'),
    accessCodeId: uuid('access_code_id'),
    runId: uuid('run_id'),
    stepKey: varchar('step_key', { length: 160 }),
    callStatus: callStatus('call_status').notNull(),
    // NULL = "non disponibile": mai uno 0 inventato (correzione C09).
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    cacheReadTokens: integer('cache_read_tokens'),
    cacheWriteTokens: integer('cache_write_tokens'),
    usageSource: usageSource('usage_source').notNull(),
    pricingSnapshot: jsonb('pricing_snapshot'),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 14, scale: 6 }),
    reservationId: uuid('reservation_id'),
    latencyMs: integer('latency_ms'),
  },
  (t) => [
    check(
      'ai_usage_ledger_tokens_chk',
      sql`coalesce(${t.inputTokens}, 0) >= 0 AND coalesce(${t.outputTokens}, 0) >= 0`,
    ),
    check('ai_usage_ledger_cost_chk', sql`${t.estimatedCostUsd} IS NULL OR ${t.estimatedCostUsd} >= 0`),
    index('ai_usage_ledger_occurred_idx').on(t.occurredAt),
    index('ai_usage_ledger_model_idx').on(t.provider, t.modelId, t.occurredAt),
    index('ai_usage_ledger_run_idx').on(t.runId),
  ],
);

export const budgetCounters = pgTable(
  'budget_counters',
  {
    scope: budgetScope('scope').notNull(),
    /** 'all' per il globale, altrimenti l'id del codice d'accesso, della sessione o del run. */
    scopeRef: text('scope_ref').notNull(),
    /** 'AAAA-MM' per i limiti mensili, 'lifetime' per sessione e run. */
    period: varchar('period', { length: 10 }).notNull(),
    limitUsd: numeric('limit_usd', { precision: 14, scale: 6 }).notNull(),
    spentUsd: numeric('spent_usd', { precision: 14, scale: 6 }).notNull().default('0'),
    reservedUsd: numeric('reserved_usd', { precision: 14, scale: 6 }).notNull().default('0'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.scopeRef, t.period] }),
    check('budget_counters_non_negative_chk', sql`${t.limitUsd} >= 0 AND ${t.spentUsd} >= 0 AND ${t.reservedUsd} >= 0`),
  ],
);

export const budgetReservations = pgTable(
  'budget_reservations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id'),
    /** Elenco delle chiavi dei contatori prenotati: [{ scope, scopeRef, period }]. */
    counterKeys: jsonb('counter_keys').notNull(),
    amountUsd: numeric('amount_usd', { precision: 14, scale: 6 }).notNull(),
    status: reservationStatus('status').notNull().default('reserved'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    actualCostUsd: numeric('actual_cost_usd', { precision: 14, scale: 6 }),
    ledgerId: uuid('ledger_id'),
  },
  (t) => [
    check('budget_reservations_amount_chk', sql`${t.amountUsd} > 0`),
    index('budget_reservations_open_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'reserved'`),
  ],
);

export const aiCostReconciliations = pgTable(
  'ai_cost_reconciliations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: aiProvider('provider').notNull(),
    period: varchar('period', { length: 10 }).notNull(),
    realCostUsd: numeric('real_cost_usd', { precision: 14, scale: 6 }).notNull(),
    source: text('source').notNull(),
    evidencePath: text('evidence_path'),
    note: text('note'),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('ai_cost_reconciliations_cost_chk', sql`${t.realCostUsd} >= 0`)],
);
