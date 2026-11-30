/**
 * PERSISTENZA E RIPRISTINO DELLO STATO DEL CICLO (correzione C05).
 *
 * - Il "trascritto" della conversazione (agent_messages, formato normalizzato) è la fonte di verità: da lì il ciclo
 *   sa sempre a che punto è, anche dopo un crash della funzione serverless.
 * - I passi (agent_steps) sono il LOG STRUTTURATO; la chiave `step_key` è univoca per run, quindi registrare due
 *   volte lo stesso passo non crea duplicati.
 * - Il LEASE garantisce che un run sia eseguito da un solo processo alla volta.
 */
import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from '@/server/db/connection';
import { agentConversations, agentMessages, agentRuns, agentSteps, pendingConfirmations } from '@/server/db/schema';
import type { SessionContext } from '@/server/domain/context';
import type { ContentBlock, NormalizedMessage } from '@/server/providers/model-provider';
import type { RunEventSink, StepEvent } from './events';

export type RunRow = typeof agentRuns.$inferSelect;
export type StepType = (typeof agentSteps.$inferInsert)['type'];
export type RunStatus = RunRow['status'];
export type StopReason = NonNullable<RunRow['stopReason']>;

export class HarnessConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HarnessConflictError';
  }
}

export interface StartRunInput {
  conversationId?: string | null;
  clientRequestId: string;
  trigger: 'chat' | 'cli' | 'test_runner';
  provider: RunRow['provider'];
  modelId: string;
  promptVersion: string;
  limits: Record<string, unknown>;
  userText: string;
}

export class RunStore {
  constructor(
    private readonly db: Database,
    private readonly sink: RunEventSink,
  ) {}

  /**
   * Crea il run (e se serve la conversazione) oppure, se la stessa richiesta arriva due volte
   * (stesso clientRequestId), restituisce il run già esistente senza crearne un secondo.
   */
  async startOrGet(ctx: SessionContext, p: StartRunInput): Promise<{ run: RunRow; created: boolean }> {
    return this.db.transaction(async (tx) => {
      // Lucchetto per sessione (revisione di sicurezza FASE 08): senza, N richieste parallele con clientRequestId
      // diversi vedrebbero tutte "nessun run attivo" e ne creerebbero N. Il lucchetto si rilascia al COMMIT.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'agent_run:' + ctx.sessionId}))`);
      const [existing] = await tx
        .select()
        .from(agentRuns)
        .where(and(eq(agentRuns.sessionId, ctx.sessionId), eq(agentRuns.clientRequestId, p.clientRequestId)));
      if (existing) return { run: existing, created: false };

      // Un solo run attivo per sessione (anche in attesa di conferma): evita esecuzioni sovrapposte.
      const [active] = await tx
        .select({ id: agentRuns.id, status: agentRuns.status })
        .from(agentRuns)
        .where(
          and(eq(agentRuns.sessionId, ctx.sessionId), inArray(agentRuns.status, ['running', 'awaiting_confirmation'])),
        )
        .limit(1);
      if (active) {
        throw new HarnessConflictError(
          active.status === 'awaiting_confirmation'
            ? "C'è un'operazione in attesa della tua conferma: approvala o rifiutala prima di continuare."
            : "C'è già un'esecuzione in corso in questa sessione.",
        );
      }

      let conversationId = p.conversationId ?? null;
      if (conversationId) {
        const [conv] = await tx
          .select({ id: agentConversations.id })
          .from(agentConversations)
          .where(and(eq(agentConversations.id, conversationId), eq(agentConversations.sessionId, ctx.sessionId)));
        if (!conv) throw new HarnessConflictError('Conversazione non trovata in questa sessione.');
        await tx
          .update(agentConversations)
          .set({ updatedAt: new Date() })
          .where(eq(agentConversations.id, conversationId));
      } else {
        const title = p.userText.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Nuova conversazione';
        const [conv] = await tx
          .insert(agentConversations)
          .values({ sessionId: ctx.sessionId, userId: ctx.userId, title })
          .returning({ id: agentConversations.id });
        conversationId = conv!.id;
      }

      const [run] = await tx
        .insert(agentRuns)
        .values({
          sessionId: ctx.sessionId,
          conversationId,
          userId: ctx.userId,
          trigger: p.trigger,
          clientRequestId: p.clientRequestId,
          provider: p.provider,
          modelId: p.modelId,
          promptVersion: p.promptVersion,
          limits: p.limits,
        })
        .returning();
      const [seqRow] = await tx
        .select({ next: sql<number>`coalesce(max(${agentMessages.seq}), 0) + 1` })
        .from(agentMessages)
        .where(eq(agentMessages.conversationId, conversationId));
      await tx.insert(agentMessages).values({
        sessionId: ctx.sessionId,
        conversationId,
        runId: run!.id,
        seq: seqRow!.next,
        role: 'user',
        content: [{ type: 'text', text: p.userText }],
      });
      return { run: run!, created: true };
    });
  }

  async get(ctx: SessionContext, runId: string): Promise<RunRow | null> {
    const [run] = await this.db
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.sessionId, ctx.sessionId)));
    return run ?? null;
  }

  /** Trascritto completo della conversazione (tutti i run), nel formato normalizzato. */
  async loadMessages(
    conversationId: string,
  ): Promise<Array<NormalizedMessage & { seq: number; runId: string | null }>> {
    const rows = await this.db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.conversationId, conversationId))
      .orderBy(asc(agentMessages.seq));
    return rows.map((r) => ({ role: r.role, content: r.content as ContentBlock[], seq: r.seq, runId: r.runId }));
  }

  async appendMessage(run: RunRow, role: NormalizedMessage['role'], content: ContentBlock[]): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.db.insert(agentMessages).values({
          sessionId: run.sessionId,
          conversationId: run.conversationId,
          runId: run.id,
          seq: sql`(select coalesce(max(seq), 0) + 1 from agent_messages where conversation_id = ${run.conversationId})`,
          role,
          content,
        });
        return;
      } catch (e) {
        // Conflitto di numerazione (molto improbabile grazie al lease): si riprova.
        if ((e as { cause?: { code?: string } }).cause?.code !== '23505' || attempt === 2) throw e;
      }
    }
  }

  /** Registra (o aggiorna) un passo. Idempotente grazie a UNIQUE(run_id, step_key). Emette l'evento per la UI. */
  async recordStep(
    run: RunRow,
    s: {
      stepKey: string;
      iteration: number;
      type: StepType;
      status: 'started' | 'completed' | 'failed';
      payload?: Record<string, unknown>;
      durationMs?: number;
    },
  ): Promise<void> {
    const completedAt = s.status === 'started' ? null : new Date();
    const [row] = await this.db
      .insert(agentSteps)
      .values({
        sessionId: run.sessionId,
        runId: run.id,
        seq: sql`(select coalesce(max(seq), 0) + 1 from agent_steps where run_id = ${run.id})`,
        stepKey: s.stepKey,
        iteration: s.iteration,
        type: s.type,
        status: s.status,
        payload: s.payload ?? {},
        durationMs: s.durationMs ?? null,
        completedAt,
      })
      .onConflictDoUpdate({
        target: [agentSteps.runId, agentSteps.stepKey],
        // Il passo avanza (started → completed/failed) CONSERVANDO i dati già registrati (merge JSONB).
        set: {
          status: s.status,
          payload: sql`${agentSteps.payload} || excluded.payload`,
          durationMs: s.durationMs ?? null,
          completedAt,
        },
      })
      .returning({ seq: agentSteps.seq, createdAt: agentSteps.createdAt });
    const event: StepEvent = {
      type: 'step',
      runId: run.id,
      step: {
        seq: row!.seq,
        stepKey: s.stepKey,
        iteration: s.iteration,
        type: s.type,
        status: s.status,
        payload: s.payload ?? {},
        durationMs: s.durationMs ?? null,
        at: row!.createdAt.toISOString(),
      },
    };
    this.sink.emit(event);
  }

  async listSteps(ctx: SessionContext, runId: string, afterSeq = 0) {
    return this.db
      .select()
      .from(agentSteps)
      .where(and(eq(agentSteps.sessionId, ctx.sessionId), eq(agentSteps.runId, runId), gt(agentSteps.seq, afterSeq)))
      .orderBy(asc(agentSteps.seq));
  }

  /**
   * LEASE: un run può essere eseguito solo da chi detiene il lease. Lo si ottiene solo se lo stato è tra quelli
   * ammessi e nessun altro lo detiene (o il suo lease è scaduto). Imposta lo stato a `running`.
   */
  async acquireLease(
    ctx: SessionContext,
    runId: string,
    owner: string,
    seconds: number,
    allowed: RunStatus[],
  ): Promise<RunRow | null> {
    const [run] = await this.db
      .update(agentRuns)
      .set({ leaseOwner: owner, leaseExpiresAt: sql`now() + make_interval(secs => ${seconds})`, status: 'running' })
      .where(
        and(
          eq(agentRuns.id, runId),
          eq(agentRuns.sessionId, ctx.sessionId),
          inArray(agentRuns.status, allowed),
          or(
            isNull(agentRuns.leaseExpiresAt),
            lt(agentRuns.leaseExpiresAt, sql`now()`),
            eq(agentRuns.leaseOwner, owner),
          ),
        ),
      )
      .returning();
    return run ?? null;
  }

  async renewLease(runId: string, owner: string, seconds: number): Promise<void> {
    await this.db
      .update(agentRuns)
      .set({ leaseExpiresAt: sql`now() + make_interval(secs => ${seconds})` })
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.leaseOwner, owner)));
  }

  async updateCounters(
    runId: string,
    patch: Partial<
      Pick<
        RunRow,
        | 'iterationCount'
        | 'inputTokens'
        | 'outputTokens'
        | 'cacheReadTokens'
        | 'estimatedCostUsd'
        | 'usageCompleteness'
        | 'writesProposed'
      >
    >,
  ) {
    await this.db.update(agentRuns).set(patch).where(eq(agentRuns.id, runId));
  }

  /** Sospensione in attesa della conferma dell'utente: il lease viene rilasciato (nessun processo resta in attesa). */
  async suspend(runId: string): Promise<void> {
    await this.db
      .update(agentRuns)
      .set({ status: 'awaiting_confirmation', leaseOwner: null, leaseExpiresAt: null })
      .where(eq(agentRuns.id, runId));
  }

  async finish(
    runId: string,
    status: 'completed' | 'stopped' | 'failed',
    stopReason: StopReason,
    extra: { errorCode?: string; errorMessageSafe?: string } = {},
  ) {
    const [run] = await this.db
      .update(agentRuns)
      .set({
        status,
        stopReason,
        finishedAt: new Date(),
        durationMs: sql`(extract(epoch from (now() - ${agentRuns.startedAt})) * 1000)::int`,
        leaseOwner: null,
        leaseExpiresAt: null,
        errorCode: extra.errorCode ?? null,
        errorMessageSafe: extra.errorMessageSafe?.slice(0, 500) ?? null,
      })
      .where(eq(agentRuns.id, runId))
      .returning();
    return run!;
  }

  /** Conferma (la più recente) associata a una specifica tool call del modello. */
  async confirmationForCall(runId: string, toolCallId: string) {
    const [c] = await this.db
      .select()
      .from(pendingConfirmations)
      .where(and(eq(pendingConfirmations.runId, runId), eq(pendingConfirmations.toolCallId, toolCallId)))
      .orderBy(desc(pendingConfirmations.createdAt))
      .limit(1);
    return c ?? null;
  }

  /** Manutenzione: i run "running" con lease scaduto da più di `graceSeconds` diventano `interrupted` (riprendibili). */
  async markInterrupted(graceSeconds = 30): Promise<number> {
    const rows = await this.db
      .update(agentRuns)
      .set({ status: 'interrupted', leaseOwner: null, leaseExpiresAt: null })
      .where(
        and(
          eq(agentRuns.status, 'running'),
          lt(agentRuns.leaseExpiresAt, sql`now() - make_interval(secs => ${graceSeconds})`),
        ),
      )
      .returning({ id: agentRuns.id });
    return rows.length;
  }
}
