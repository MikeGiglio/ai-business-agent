/** Registro di audit: solo aggiunta (trigger), conservazione 90 giorni. */
import { bigint, index, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './core';
import { actorType } from './enums';
import { sha256Hex } from './types';

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    actorType: actorType('actor_type').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Informativo, senza FK: l'audit sopravvive alla cancellazione della sessione. */
    sessionId: uuid('session_id'),
    action: varchar('action', { length: 80 }).notNull(),
    entityType: varchar('entity_type', { length: 60 }),
    entityId: text('entity_id'),
    metadata: jsonb('metadata').notNull().default({}),
    ipHash: sha256Hex('ip_hash'),
    requestId: varchar('request_id', { length: 80 }),
  },
  (t) => [
    index('audit_logs_occurred_idx').on(t.occurredAt.desc()),
    index('audit_logs_session_idx').on(t.sessionId, t.occurredAt),
    index('audit_logs_action_idx').on(t.action),
  ],
);
