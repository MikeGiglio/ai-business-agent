/**
 * Tabelle i cui dati appartengono a UNA sessione demo (transazioni di business e agente).
 *
 * Regola di isolamento (correzione C03): ogni tabella ha `session_id NOT NULL`, una chiave UNIQUE (session_id, id)
 * e punta alle altre tabelle di sessione con FK COMPOSTE (session_id, x_id). Così il database stesso rifiuta
 * un riferimento tra sessioni diverse anche in presenza di un bug applicativo.
 * Riferimento: docs/01-architettura/database.md §4 e §5.3–5.4.
 */
import { sql } from 'drizzle-orm';
import {
  char,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { customers, demoSessions, products } from './core';
import {
  actorType,
  aiProvider,
  confirmationStatus,
  messageRole,
  movementType,
  orderChannel,
  orderStatus,
  runStatus,
  runTrigger,
  stepStatus,
  stepType,
  stopReason,
  toolAccess,
  toolMode,
  toolOutcome,
  usageCompleteness,
} from './enums';
import { sha256Hex } from './types';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const sessionRef = () =>
  uuid('session_id')
    .notNull()
    .references(() => demoSessions.id, { onDelete: 'cascade' });

// ───────────────────────────── Magazzino e ordini ─────────────────────────────

export const inventory = pgTable(
  'inventory',
  {
    sessionId: sessionRef(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    quantityOnHand: integer('quantity_on_hand').notNull(),
    reorderLevel: integer('reorder_level').notNull().default(5),
    location: varchar('location', { length: 20 }).notNull(),
    version: integer('version').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.productId] }),
    check('inventory_qty_chk', sql`${t.quantityOnHand} >= 0`),
    check('inventory_reorder_chk', sql`${t.reorderLevel} >= 0`),
    index('inventory_session_qty_idx').on(t.sessionId, t.quantityOnHand),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    orderNumber: varchar('order_number', { length: 20 }).notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    status: orderStatus('status').notNull(),
    channel: orderChannel('channel').notNull(),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    vatAmount: numeric('vat_amount', { precision: 12, scale: 2 }).notNull(),
    total: numeric('total', { precision: 12, scale: 2 }).notNull(),
    notes: varchar('notes', { length: 500 }),
    idempotencyKey: uuid('idempotency_key'),
    confirmationId: uuid('confirmation_id'),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: varchar('cancellation_reason', { length: 300 }),
  },
  (t) => [
    unique('orders_session_id_uq').on(t.sessionId, t.id),
    unique('orders_session_number_uq').on(t.sessionId, t.orderNumber),
    unique('orders_session_idempotency_uq').on(t.sessionId, t.idempotencyKey),
    foreignKey({
      name: 'orders_confirmation_fk',
      columns: [t.sessionId, t.confirmationId],
      foreignColumns: [pendingConfirmations.sessionId, pendingConfirmations.id],
    }),
    check('orders_number_format_chk', sql`${t.orderNumber} ~ '^ORD-[0-9]{4}-[0-9]{5}$'`),
    check(
      'orders_amounts_chk',
      sql`${t.subtotal} >= 0 AND ${t.vatAmount} >= 0 AND ${t.total} = ${t.subtotal} + ${t.vatAmount}`,
    ),
    check('orders_cancelled_chk', sql`(${t.status} = 'cancelled') = (${t.cancelledAt} IS NOT NULL)`),
    index('orders_session_customer_idx').on(t.sessionId, t.customerId, t.createdAt.desc()),
    index('orders_session_status_idx').on(t.sessionId, t.status),
    index('orders_session_created_idx').on(t.sessionId, t.createdAt),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    orderId: uuid('order_id').notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
    vatRate: numeric('vat_rate', { precision: 4, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [
    foreignKey({
      name: 'order_items_order_fk',
      columns: [t.sessionId, t.orderId],
      foreignColumns: [orders.sessionId, orders.id],
    }).onDelete('cascade'),
    unique('order_items_order_product_uq').on(t.orderId, t.productId),
    check('order_items_qty_chk', sql`${t.quantity} BETWEEN 1 AND 1000`),
    check('order_items_price_chk', sql`${t.unitPrice} > 0`),
    check('order_items_line_total_chk', sql`${t.lineTotal} = ${t.quantity} * ${t.unitPrice}`),
    index('order_items_product_idx').on(t.productId),
  ],
);

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    productId: uuid('product_id').notNull(),
    movementType: movementType('movement_type').notNull(),
    quantityDelta: integer('quantity_delta').notNull(),
    quantityAfter: integer('quantity_after').notNull(),
    orderId: uuid('order_id'),
    toolExecutionId: uuid('tool_execution_id'),
    actorType: actorType('actor_type').notNull(),
    reason: varchar('reason', { length: 300 }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'inventory_movements_inventory_fk',
      columns: [t.sessionId, t.productId],
      foreignColumns: [inventory.sessionId, inventory.productId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'inventory_movements_order_fk',
      columns: [t.sessionId, t.orderId],
      foreignColumns: [orders.sessionId, orders.id],
    }),
    foreignKey({
      name: 'inventory_movements_tool_execution_fk',
      columns: [t.sessionId, t.toolExecutionId],
      foreignColumns: [mcpToolExecutions.sessionId, mcpToolExecutions.id],
    }),
    check('inventory_movements_delta_chk', sql`${t.quantityDelta} <> 0`),
    check('inventory_movements_after_chk', sql`${t.quantityAfter} >= 0`),
    index('inventory_movements_session_product_idx').on(t.sessionId, t.productId, t.createdAt.desc()),
  ],
);

// ───────────────────────────── Agente ─────────────────────────────

export const agentConversations = pgTable(
  'agent_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    userId: uuid('user_id').notNull(),
    title: varchar('title', { length: 140 }).notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('agent_conversations_session_id_uq').on(t.sessionId, t.id),
    foreignKey({
      name: 'agent_conversations_session_user_fk',
      columns: [t.sessionId, t.userId],
      foreignColumns: [demoSessions.id, demoSessions.userId],
    }).onDelete('cascade'),
    index('agent_conversations_session_updated_idx').on(t.sessionId, t.updatedAt.desc()),
  ],
);

export const agentRuns = pgTable(
  'agent_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    conversationId: uuid('conversation_id').notNull(),
    userId: uuid('user_id').notNull(),
    trigger: runTrigger('trigger').notNull(),
    /** Chiave di idempotenza dell'invio: un doppio invio non crea due run (correzione C05). */
    clientRequestId: uuid('client_request_id').notNull(),
    provider: aiProvider('provider').notNull(),
    modelId: varchar('model_id', { length: 120 }).notNull(),
    promptVersion: varchar('prompt_version', { length: 20 }).notNull(),
    status: runStatus('status').notNull().default('running'),
    stopReason: stopReason('stop_reason'),
    iterationCount: integer('iteration_count').notNull().default(0),
    limits: jsonb('limits').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 14, scale: 6 }).notNull().default('0'),
    usageCompleteness: usageCompleteness('usage_completeness').notNull().default('complete'),
    writesProposed: integer('writes_proposed').notNull().default(0),
    /** Lease: un solo esecutore alla volta per run (correzione C05). */
    leaseOwner: uuid('lease_owner'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    errorCode: varchar('error_code', { length: 60 }),
    errorMessageSafe: varchar('error_message_safe', { length: 500 }),
  },
  (t) => [
    unique('agent_runs_session_id_uq').on(t.sessionId, t.id),
    unique('agent_runs_session_client_request_uq').on(t.sessionId, t.clientRequestId),
    foreignKey({
      name: 'agent_runs_conversation_fk',
      columns: [t.sessionId, t.conversationId],
      foreignColumns: [agentConversations.sessionId, agentConversations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'agent_runs_session_user_fk',
      columns: [t.sessionId, t.userId],
      foreignColumns: [demoSessions.id, demoSessions.userId],
    }).onDelete('cascade'),
    check(
      'agent_runs_stop_reason_chk',
      sql`(${t.status} IN ('completed', 'stopped', 'failed')) = (${t.stopReason} IS NOT NULL)`,
    ),
    check(
      'agent_runs_counters_chk',
      sql`${t.iterationCount} >= 0 AND ${t.inputTokens} >= 0 AND ${t.outputTokens} >= 0`,
    ),
    index('agent_runs_session_started_idx').on(t.sessionId, t.startedAt.desc()),
    index('agent_runs_active_idx')
      .on(t.status, t.leaseExpiresAt)
      .where(sql`${t.status} IN ('running', 'awaiting_confirmation', 'interrupted')`),
  ],
);

export const agentMessages = pgTable(
  'agent_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    conversationId: uuid('conversation_id').notNull(),
    runId: uuid('run_id'),
    seq: integer('seq').notNull(),
    role: messageRole('role').notNull(),
    /** Blocchi normalizzati e indipendenti dal provider (ADR-009). */
    content: jsonb('content').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'agent_messages_conversation_fk',
      columns: [t.sessionId, t.conversationId],
      foreignColumns: [agentConversations.sessionId, agentConversations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'agent_messages_run_fk',
      columns: [t.sessionId, t.runId],
      foreignColumns: [agentRuns.sessionId, agentRuns.id],
    }),
    unique('agent_messages_conversation_seq_uq').on(t.conversationId, t.seq),
  ],
);

export const agentSteps = pgTable(
  'agent_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    runId: uuid('run_id').notNull(),
    seq: integer('seq').notNull(),
    /** Chiave deterministica del passo: rieseguirlo dopo un crash non crea duplicati (correzione C05). */
    stepKey: varchar('step_key', { length: 160 }).notNull(),
    iteration: integer('iteration').notNull(),
    type: stepType('type').notNull(),
    status: stepStatus('status').notNull(),
    payload: jsonb('payload').notNull().default({}),
    durationMs: integer('duration_ms'),
    createdAt: createdAt(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: 'agent_steps_run_fk',
      columns: [t.sessionId, t.runId],
      foreignColumns: [agentRuns.sessionId, agentRuns.id],
    }).onDelete('cascade'),
    unique('agent_steps_run_seq_uq').on(t.runId, t.seq),
    unique('agent_steps_run_key_uq').on(t.runId, t.stepKey),
  ],
);

export const mcpToolExecutions = pgTable(
  'mcp_tool_executions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    runId: uuid('run_id'),
    correlationId: varchar('correlation_id', { length: 200 }),
    toolName: varchar('tool_name', { length: 60 }).notNull(),
    access: toolAccess('access').notNull(),
    mode: toolMode('mode').notNull(),
    arguments: jsonb('arguments').notNull(),
    argumentsHash: sha256Hex('arguments_hash').notNull(),
    outcome: toolOutcome('outcome').notNull(),
    result: jsonb('result'),
    errorCode: varchar('error_code', { length: 60 }),
    confirmationId: uuid('confirmation_id'),
    durationMs: integer('duration_ms').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('mcp_tool_executions_session_id_uq').on(t.sessionId, t.id),
    foreignKey({
      name: 'mcp_tool_executions_run_fk',
      columns: [t.sessionId, t.runId],
      foreignColumns: [agentRuns.sessionId, agentRuns.id],
    }),
    foreignKey({
      name: 'mcp_tool_executions_confirmation_fk',
      columns: [t.sessionId, t.confirmationId],
      foreignColumns: [pendingConfirmations.sessionId, pendingConfirmations.id],
    }),
    index('mcp_tool_executions_session_created_idx').on(t.sessionId, t.createdAt.desc()),
    index('mcp_tool_executions_tool_outcome_idx').on(t.toolName, t.outcome),
  ],
);

export const pendingConfirmations = pgTable(
  'pending_confirmations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: sessionRef(),
    userId: uuid('user_id').notNull(),
    runId: uuid('run_id'),
    toolCallId: varchar('tool_call_id', { length: 120 }),
    toolName: varchar('tool_name', { length: 60 }).notNull(),
    arguments: jsonb('arguments').notNull(),
    argumentsHash: sha256Hex('arguments_hash').notNull(),
    /** Anteprima generata DAL SERVER sui dati reali, mostrata all'utente. */
    preview: jsonb('preview').notNull(),
    /** Valori e versioni delle righe lette per l'anteprima: se cambiano, la conferma decade (correzione C04). */
    previewSnapshot: jsonb('preview_snapshot').notNull(),
    previewFingerprint: sha256Hex('preview_fingerprint').notNull(),
    status: confirmationStatus('status').notNull().default('pending'),
    tokenHash: char('token_hash', { length: 64 }),
    /** Esito salvato: un nuovo invio dello stesso token restituisce questo, senza riscrivere (correzione C05). */
    result: jsonb('result'),
    invalidatedReason: text('invalidated_reason'),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedByActor: actorType('decided_by_actor'),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
  },
  (t) => [
    unique('pending_confirmations_session_id_uq').on(t.sessionId, t.id),
    foreignKey({
      name: 'pending_confirmations_run_fk',
      columns: [t.sessionId, t.runId],
      foreignColumns: [agentRuns.sessionId, agentRuns.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pending_confirmations_session_user_fk',
      columns: [t.sessionId, t.userId],
      foreignColumns: [demoSessions.id, demoSessions.userId],
    }).onDelete('cascade'),
    uniqueIndex('pending_confirmations_one_open_per_run_uq')
      .on(t.runId)
      .where(sql`${t.status} IN ('pending', 'approved')`),
    check('pending_confirmations_expiry_chk', sql`${t.expiresAt} > ${t.createdAt}`),
    check('pending_confirmations_consumed_chk', sql`${t.status} <> 'consumed' OR ${t.consumedAt} IS NOT NULL`),
    check(
      'pending_confirmations_approved_token_chk',
      sql`${t.status} NOT IN ('approved', 'consumed') OR ${t.tokenHash} IS NOT NULL`,
    ),
    index('pending_confirmations_session_status_idx').on(t.sessionId, t.status),
  ],
);
