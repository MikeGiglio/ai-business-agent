/** Scenari di test funzionali ed esiti REALI delle esecuzioni (correzione C09, ADR-015). */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { demoSessions, users } from './core';
import { aiProvider, appEnvironment, confirmationPolicy, testCategory, testStatus } from './enums';
import { sha256Hex } from './types';

export const testScenarios = pgTable('test_scenarios', {
  id: varchar('id', { length: 10 }).primaryKey(),
  title: varchar('title', { length: 160 }).notNull(),
  category: testCategory('category').notNull(),
  prompt: text('prompt').notNull(),
  initialConditions: text('initial_conditions').notNull(),
  setup: jsonb('setup').notNull().default({}),
  expectedOutcome: text('expected_outcome').notNull(),
  assertions: jsonb('assertions').notNull(),
  confirmationPolicy: confirmationPolicy('confirmation_policy').notNull().default('none'),
  limitsOverride: jsonb('limits_override'),
  faultInjection: jsonb('fault_injection'),
  definitionHash: sha256Hex('definition_hash').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const testExecutions = pgTable(
  'test_executions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scenarioId: varchar('scenario_id', { length: 10 })
      .notNull()
      .references(() => testScenarios.id, { onDelete: 'restrict' }),
    runId: uuid('run_id'),
    sandboxSessionId: uuid('sandbox_session_id').references(() => demoSessions.id, { onDelete: 'set null' }),
    triggeredBy: uuid('triggered_by').references(() => users.id, { onDelete: 'set null' }),
    provider: aiProvider('provider').notNull(),
    modelId: varchar('model_id', { length: 120 }).notNull(),
    status: testStatus('status').notNull(),
    assertionResults: jsonb('assertion_results').notNull(),
    finalAnswer: text('final_answer'),
    toolsInvoked: text('tools_invoked')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    iterations: integer('iterations').notNull().default(0),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 14, scale: 6 }),
    durationMs: integer('duration_ms').notNull(),
    environment: appEnvironment('environment').notNull(),
    gitSha: varchar('git_sha', { length: 40 }),
    /** Copia del log del run: l'evidenza sopravvive alla pulizia della sandbox. */
    logSnapshot: jsonb('log_snapshot').notNull(),
    evidence: jsonb('evidence').notNull().default({}),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    check('test_executions_time_chk', sql`${t.finishedAt} >= ${t.startedAt}`),
    index('test_executions_scenario_started_idx').on(t.scenarioId, t.startedAt.desc()),
  ],
);
