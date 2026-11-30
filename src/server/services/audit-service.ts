/** Scrittura del registro di audit (tabella solo-aggiunta). I metadati non devono contenere segreti. */
import type { DbOrTx } from '@/server/db/connection';
import { auditLogs } from '@/server/db/schema';
import type { Actor } from './context';

export interface AuditEntry {
  actorType: Actor;
  actorUserId?: string | null;
  sessionId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ipHash?: string | null;
  requestId?: string | null;
}

export class AuditService {
  constructor(private readonly db: DbOrTx) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.db.insert(auditLogs).values({
      actorType: entry.actorType,
      actorUserId: entry.actorUserId ?? null,
      sessionId: entry.sessionId ?? null,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      metadata: entry.metadata ?? {},
      ipHash: entry.ipHash ?? null,
      requestId: entry.requestId ?? null,
    });
  }
}
