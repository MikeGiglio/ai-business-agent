/** Scrittura del registro di audit (tabella solo-aggiunta). I metadati non devono contenere segreti. */
import { sql } from 'drizzle-orm';
import type { Database, DbOrTx } from '@/server/db/connection';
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

  /**
   * Conservazione dell'audit: elimina SOLO le righe più vecchie di 90 giorni (job del cron).
   * Il trigger del database consente l'eliminazione solo se la transazione imposta `aba.allow_audit_purge = on`;
   * `set_config(..., true)` vale solo dentro questa transazione, quindi nessun altro codice ne beneficia.
   */
  static async purgeExpired(db: Database): Promise<number> {
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('aba.allow_audit_purge', 'on', true)`);
      const res = await tx.execute(sql`DELETE FROM audit_logs WHERE occurred_at < now() - interval '90 days'`);
      return res.rowCount ?? 0;
    });
  }
}
