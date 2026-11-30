/**
 * Servizio delle CONFERME UMANE (human-in-the-loop), condiviso da server MCP, API web e Test Center.
 *
 * Ciclo di vita: pending → approved → consumed   (oppure rejected · expired · invalidated · failed)
 * - createPending: chiamato dal server MCP in modalità anteprima.
 * - decide: chiamato quando l'utente clicca Approva o Rifiuta (o dal Test Center con una politica dichiarata).
 *   Prima di approvare ricalcola l'impronta dei dati: se sono cambiati, la conferma diventa `invalidated` (C04).
 * - expireOverdue: chiamato dal cron.
 * La sessione arriva sempre dal contesto: una conferma di un'altra sessione risulta "non trovata".
 */
import { and, eq, inArray, lt } from 'drizzle-orm';
import type { Database, DbOrTx } from '@/server/db/connection';
import { pendingConfirmations } from '@/server/db/schema';
import { AuditService } from '@/server/services/audit-service';
import type { Actor, SessionContext } from '@/server/services/context';
import { DomainError } from '@/server/services/errors';
import { WRITE_OPERATIONS, isWriteTool } from '@/server/services/write-operations';
import { argumentsHash, confirmationToken, previewFingerprint, tokenHash } from './hashing';

export type Decision = 'approve' | 'reject';

export interface DecisionResult {
  id: string;
  status: 'approved' | 'rejected' | 'expired' | 'invalidated';
  /** Solo per `approved`: token monouso da passare al server MCP in `_meta` (mai al modello). */
  token?: string;
  reason?: string;
  idempotent?: boolean;
}

export class ConfirmationService {
  constructor(
    private readonly db: Database,
    private readonly opts: { tokenSecret: string; ttlSeconds: number },
  ) {}

  /** Crea una conferma in attesa. Le eventuali altre conferme aperte dello stesso run vengono invalidate. */
  async createPending(
    tx: DbOrTx,
    ctx: SessionContext,
    p: {
      runId: string | null;
      toolCallId: string | null;
      toolName: string;
      input: unknown;
      preview: unknown;
      snapshot: unknown;
    },
  ) {
    if (p.runId) {
      await tx
        .update(pendingConfirmations)
        .set({ status: 'invalidated', invalidatedReason: 'Sostituita da una nuova richiesta di conferma' })
        .where(
          and(
            eq(pendingConfirmations.sessionId, ctx.sessionId),
            eq(pendingConfirmations.runId, p.runId),
            inArray(pendingConfirmations.status, ['pending', 'approved']),
          ),
        );
    }
    const expiresAt = new Date(Date.now() + this.opts.ttlSeconds * 1000);
    const [row] = await tx
      .insert(pendingConfirmations)
      .values({
        sessionId: ctx.sessionId,
        userId: ctx.userId,
        runId: p.runId,
        toolCallId: p.toolCallId,
        toolName: p.toolName,
        arguments: p.input as Record<string, unknown>,
        argumentsHash: argumentsHash(p.toolName, p.input),
        preview: p.preview as Record<string, unknown>,
        previewSnapshot: p.snapshot as Record<string, unknown>,
        previewFingerprint: previewFingerprint(p.snapshot),
        expiresAt,
      })
      .returning({ id: pendingConfirmations.id });
    return { id: row!.id, expiresAt };
  }

  async get(ctx: SessionContext, id: string) {
    const [row] = await this.db
      .select()
      .from(pendingConfirmations)
      .where(and(eq(pendingConfirmations.id, id), eq(pendingConfirmations.sessionId, ctx.sessionId)))
      .limit(1);
    return row ?? null;
  }

  /** Decisione dell'utente. Idempotente: ripetere la stessa decisione restituisce lo stesso esito. */
  async decide(ctx: SessionContext, id: string, decision: Decision, actor: Actor): Promise<DecisionResult> {
    const result = await this.db.transaction(async (tx) => {
      const [c] = await tx
        .select()
        .from(pendingConfirmations)
        .where(and(eq(pendingConfirmations.id, id), eq(pendingConfirmations.sessionId, ctx.sessionId)))
        .for('update');
      if (!c) throw new DomainError('NOT_FOUND', 'Richiesta di conferma non trovata');
      if (c.userId !== ctx.userId) throw new DomainError('FORBIDDEN', 'La conferma appartiene a un altro utente');

      // Idempotenza: stessa decisione ripetuta (es. doppio clic) → stesso esito.
      if (decision === 'approve' && (c.status === 'approved' || c.status === 'consumed')) {
        return {
          id,
          status: 'approved' as const,
          token: confirmationToken(this.opts.tokenSecret, id),
          idempotent: true,
        };
      }
      if (decision === 'reject' && c.status === 'rejected')
        return { id, status: 'rejected' as const, idempotent: true };
      if (c.status !== 'pending') {
        throw new DomainError('CONFLICT', `La richiesta non è più in attesa (stato: ${c.status})`, {
          status: c.status,
        });
      }
      const now = new Date();
      if (c.expiresAt <= now) {
        await tx
          .update(pendingConfirmations)
          .set({ status: 'expired', decidedAt: now })
          .where(eq(pendingConfirmations.id, id));
        return { id, status: 'expired' as const, reason: 'La richiesta di conferma è scaduta' };
      }
      if (decision === 'reject') {
        await tx
          .update(pendingConfirmations)
          .set({ status: 'rejected', decidedAt: now, decidedByActor: actor })
          .where(eq(pendingConfirmations.id, id));
        return { id, status: 'rejected' as const };
      }

      // Approvazione: i dati mostrati nell'anteprima devono essere ancora quelli attuali (C04).
      if (!isWriteTool(c.toolName)) throw new DomainError('INVALID_STATE', `Tool ${c.toolName} non gestito`);
      const op = WRITE_OPERATIONS[c.toolName];
      let currentFingerprint: string | null = null;
      try {
        const input = op.schema.parse(c.arguments);
        if (argumentsHash(c.toolName, input) !== c.argumentsHash) throw new Error('hash argomenti diverso');
        const fresh = await op.buildPreview(tx, ctx, input as never, false);
        currentFingerprint = previewFingerprint(fresh.snapshot);
      } catch (e) {
        const reason = e instanceof DomainError ? e.message : "Dati dell'operazione non più validi";
        await tx
          .update(pendingConfirmations)
          .set({ status: 'invalidated', invalidatedReason: reason, decidedAt: now })
          .where(eq(pendingConfirmations.id, id));
        return { id, status: 'invalidated' as const, reason };
      }
      if (currentFingerprint !== c.previewFingerprint) {
        const reason = "I dati sono cambiati dopo l'anteprima: è necessaria una nuova conferma";
        await tx
          .update(pendingConfirmations)
          .set({ status: 'invalidated', invalidatedReason: reason, decidedAt: now })
          .where(eq(pendingConfirmations.id, id));
        return { id, status: 'invalidated' as const, reason };
      }
      const token = confirmationToken(this.opts.tokenSecret, id);
      await tx
        .update(pendingConfirmations)
        .set({ status: 'approved', tokenHash: tokenHash(token), decidedAt: now, decidedByActor: actor })
        .where(eq(pendingConfirmations.id, id));
      return { id, status: 'approved' as const, token };
    });

    await new AuditService(this.db).record({
      actorType: actor,
      actorUserId: ctx.userId,
      sessionId: ctx.sessionId,
      action: `confirmation.${decision}`,
      entityType: 'pending_confirmation',
      entityId: id,
      metadata: { outcome: result.status, idempotent: result.idempotent ?? false },
    });
    return result;
  }

  /** Cron: le conferme oltre la scadenza diventano `expired`. */
  async expireOverdue(now = new Date()) {
    const rows = await this.db
      .update(pendingConfirmations)
      .set({ status: 'expired' })
      .where(
        and(inArray(pendingConfirmations.status, ['pending', 'approved']), lt(pendingConfirmations.expiresAt, now)),
      )
      .returning({ id: pendingConfirmations.id });
    return rows.length;
  }

  /** Conferme ancora aperte della sessione (per la UI). */
  async listOpen(ctx: SessionContext) {
    return this.db
      .select()
      .from(pendingConfirmations)
      .where(and(eq(pendingConfirmations.sessionId, ctx.sessionId), eq(pendingConfirmations.status, 'pending')));
  }
}
