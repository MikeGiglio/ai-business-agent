/**
 * ESECUZIONE DEI TOOL DI SCRITTURA con conferma umana obbligatoria (lato server).
 * È il secondo livello della difesa (ADR-006): anche se qualcuno chiamasse l'endpoint MCP direttamente,
 * senza una conferma approvata dall'utente nessun dato verrebbe modificato.
 *
 * Modalità `preview`  → valida, legge i dati reali, crea la conferma in attesa e restituisce l'anteprima.
 * Modalità `execute`  → nella STESSA transazione:
 *   1. blocca la conferma (FOR UPDATE);
 *   2. se è già `consumed` con lo stesso token → restituisce l'esito salvato (idempotenza, C05);
 *   3. verifica stato, scadenza, sessione, utente, tool, hash degli argomenti, token;
 *   4. ricalcola l'impronta dei dati CON LE RIGHE BLOCCATE: se è cambiata → `invalidated` (C04);
 *   5. esegue la scrittura in un savepoint, salva l'esito nella conferma (`consumed`) e fa COMMIT.
 */
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { mcpToolExecutions, pendingConfirmations } from '@/server/db/schema';
import { argumentsHash, previewFingerprint, tokenHash } from '@/server/confirmation/hashing';
import { isDomainError } from '@/server/services/errors';
import { META, type ToolContext, type ToolDeps, type ToolOutcome, type WriteTool } from './tool';

const err = (
  outcome: ToolOutcome['outcome'],
  code: string,
  message: string,
  details?: Record<string, unknown>,
): ToolOutcome => ({
  outcome,
  isError: true,
  errorCode: code,
  data: { error: { code, message, retryable: false, ...(details ? { details } : {}) } },
  summary: `${code}: ${message}`,
});

export async function executeWriteTool(
  tool: WriteTool<never>,
  deps: ToolDeps,
  tctx: ToolContext,
  input: unknown,
  meta: Record<string, unknown>,
): Promise<ToolOutcome> {
  if (!tctx.scopes.includes('tools:write')) {
    return err('unauthorized', 'FORBIDDEN', 'Questo client non è autorizzato a operazioni di scrittura');
  }
  const mode = meta[META.mode] === 'preview' ? 'preview' : 'execute';
  const op = tool.operation;
  const parsed = op.schema.parse(input);

  if (mode === 'preview') {
    const { preview, snapshot } = await op.buildPreview(deps.db, tctx.session, parsed as never, false);
    const created = await deps.confirmations.createPending(deps.db, tctx.session, {
      runId: tctx.runId,
      toolCallId: tctx.toolCallId,
      toolName: tool.name,
      input: parsed,
      preview,
      snapshot,
    });
    return {
      outcome: 'confirmation_required',
      isError: false,
      confirmationId: created.id,
      data: {
        confirmation_required: true,
        confirmation_id: created.id,
        expires_at: created.expiresAt.toISOString(),
        preview,
        message: "Operazione di scrittura in attesa della conferma dell'utente. Nessun dato è stato modificato.",
      },
      summary: `Anteprima pronta: in attesa di conferma (${created.id}).`,
    };
  }

  const confirmationId = typeof meta[META.confirmationId] === 'string' ? (meta[META.confirmationId] as string) : null;
  const token = typeof meta[META.confirmationToken] === 'string' ? (meta[META.confirmationToken] as string) : null;
  if (!confirmationId || !token) {
    return err(
      'confirmation_invalid',
      'CONFIRMATION_REQUIRED',
      "Questa operazione modifica i dati e richiede la conferma esplicita dell'utente: chiedere prima l'anteprima.",
    );
  }

  const executionId = randomUUID();
  const outcome = await deps.db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(pendingConfirmations)
      .where(
        and(eq(pendingConfirmations.id, confirmationId), eq(pendingConfirmations.sessionId, tctx.session.sessionId)),
      )
      .for('update');
    if (!c || c.tokenHash === null || c.tokenHash !== tokenHash(token)) {
      return err('confirmation_invalid', 'CONFIRMATION_INVALID', 'Conferma non valida per questa sessione');
    }
    if (c.status === 'consumed' && c.result) {
      return {
        outcome: 'idempotent_replay' as const,
        isError: false,
        confirmationId,
        data: { ...(c.result as Record<string, unknown>), idempotent_replay: true },
        summary: "Operazione già eseguita in precedenza: restituito l'esito salvato (nessuna nuova scrittura).",
      };
    }
    if (c.status !== 'approved') {
      return err('confirmation_invalid', 'CONFIRMATION_INVALID', `La conferma non è approvata (stato: ${c.status})`);
    }
    if (c.expiresAt <= new Date()) {
      await tx.update(pendingConfirmations).set({ status: 'expired' }).where(eq(pendingConfirmations.id, c.id));
      return err('confirmation_expired', 'CONFIRMATION_EXPIRED', 'La conferma è scaduta: serve una nuova approvazione');
    }
    if (
      c.userId !== tctx.session.userId ||
      c.toolName !== tool.name ||
      c.argumentsHash !== argumentsHash(tool.name, parsed)
    ) {
      return err(
        'confirmation_invalid',
        'CONFIRMATION_INVALID',
        'La conferma non corrisponde a questa operazione (tool o argomenti diversi)',
      );
    }

    // C04: si rileggono i dati con le righe BLOCCATE. Se differiscono dall'anteprima approvata, niente scrittura.
    let fresh;
    try {
      fresh = await op.buildPreview(tx, tctx.session, parsed as never, true);
    } catch (e) {
      const reason = isDomainError(e) ? e.message : 'Dati non più validi';
      await tx
        .update(pendingConfirmations)
        .set({ status: 'invalidated', invalidatedReason: reason })
        .where(eq(pendingConfirmations.id, c.id));
      return err('confirmation_stale', 'CONFIRMATION_STALE', `I dati sono cambiati dopo l'anteprima: ${reason}`);
    }
    if (previewFingerprint(fresh.snapshot) !== c.previewFingerprint) {
      await tx
        .update(pendingConfirmations)
        .set({ status: 'invalidated', invalidatedReason: 'Dati cambiati tra anteprima ed esecuzione' })
        .where(eq(pendingConfirmations.id, c.id));
      return err(
        'confirmation_stale',
        'CONFIRMATION_STALE',
        "I dati sono cambiati dopo l'anteprima: serve una nuova conferma",
        {
          before: c.previewSnapshot,
          now: fresh.snapshot,
        },
      );
    }

    // Registro dell'esecuzione PRIMA della scrittura: i movimenti di magazzino lo referenziano (tracciabilità).
    await tx.insert(mcpToolExecutions).values({
      id: executionId,
      sessionId: tctx.session.sessionId,
      runId: tctx.runId,
      correlationId: tctx.correlationId,
      toolName: tool.name,
      access: 'write',
      mode: 'execute',
      arguments: parsed as Record<string, unknown>,
      argumentsHash: c.argumentsHash,
      outcome: 'success',
      confirmationId: c.id,
      durationMs: 0,
    });
    try {
      // Savepoint: se la scrittura fallisce si annulla solo lei, e la conferma viene marcata `failed`.
      const result = await tx.transaction((sp) =>
        op.commit(sp, tctx.session, parsed as never, {
          actor: 'agent',
          confirmationId: c.id,
          toolExecutionId: executionId,
        }),
      );
      await tx
        .update(pendingConfirmations)
        .set({ status: 'consumed', consumedAt: new Date(), result })
        .where(eq(pendingConfirmations.id, c.id));
      return {
        outcome: 'success' as const,
        isError: false,
        confirmationId: c.id,
        executionId,
        data: result,
        summary: 'Operazione eseguita.',
      };
    } catch (e) {
      if (!isDomainError(e)) throw e;
      await tx
        .update(pendingConfirmations)
        .set({ status: 'failed', result: { error: e.toJSON() } })
        .where(eq(pendingConfirmations.id, c.id));
      await tx
        .update(mcpToolExecutions)
        .set({ outcome: 'business_error', errorCode: e.code })
        .where(eq(mcpToolExecutions.id, executionId));
      return { ...err('business_error', e.code, e.message, e.details), executionId, confirmationId: c.id };
    }
  });
  return outcome;
}
