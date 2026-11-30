/**
 * AGENT HARNESS — facciata usata da API web, CLI e Test Center.
 *
 *  startRun   [1] riceve la richiesta dell'utente, crea il run (idempotente sul clientRequestId) e avvia il ciclo
 *  resume     dopo la decisione dell'utente su una conferma (approvata, rifiutata, scaduta, non più valida)
 *  recover    riprende un run interrotto (funzione serverless terminata a metà): stesso codice del ciclo normale
 *  cancel     interruzione su richiesta dell'utente
 *  maintenance  (cron) run con lease scaduto → `interrupted`; conferme scadute → chiusura dei run in attesa
 *
 * Dipendenze INIETTATE (nessun import di servizi di business o del server MCP: ADR-004):
 * il client MCP, il provider del modello e il catalogo dei modelli arrivano dall'esterno.
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import type { AgentLimits, BudgetLimits } from '@/config/defaults';
import type { Database } from '@/server/db/connection';
import { agentRuns, pendingConfirmations } from '@/server/db/schema';
import type { SessionContext } from '@/server/domain/context';
import type { McpToolGateway } from '@/server/mcp-client/mcp-tool-gateway';
import type { AiModelConfig } from '@/server/providers/model-config';
import type { ModelProvider } from '@/server/providers/model-provider';
import { AgentLoop, type LoopContext, type RunOutcome } from './agent-loop';
import { BudgetGuard } from './budget-guard';
import { noopSink, type RunEventSink } from './events';
import { PROMPT_VERSION } from './prompt-builder';
import { HarnessConflictError, RunStore, type RunRow } from './run-store';

export interface HarnessDeps {
  db: Database;
  tokenSecret: string;
  /** Crea il client MCP per un run (con il token legato a sessione e run). */
  createGateway(ctx: SessionContext, runId: string): McpToolGateway;
  /** Crea l'adattatore del fornitore del modello. */
  createProvider(model: AiModelConfig): ModelProvider;
  /** Legge la configurazione di un modello dal catalogo `ai_models` (C06). */
  resolveModel(provider: string, modelId: string): Promise<AiModelConfig>;
  now?: () => number;
}

export interface StartRunInput {
  text: string;
  conversationId?: string | null;
  clientRequestId: string;
  trigger: 'chat' | 'cli' | 'test_runner';
  model: AiModelConfig;
  limits: AgentLimits;
  budgetLimits: BudgetLimits;
}

export class HarnessInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HarnessInputError';
  }
}

export { HarnessConflictError };
export type { RunOutcome };

export class AgentHarness {
  private readonly now: () => number;

  constructor(private readonly deps: HarnessDeps) {
    this.now = deps.now ?? Date.now;
  }

  private parts(sink: RunEventSink) {
    const store = new RunStore(this.deps.db, sink);
    const budget = new BudgetGuard(this.deps.db, { reservationTtlSeconds: 300 });
    const loop = new AgentLoop({ store, budget, sink, tokenSecret: this.deps.tokenSecret, now: this.now });
    return { store, budget, loop };
  }

  /** [1] Ricezione della richiesta dell'utente. */
  async startRun(ctx: SessionContext, input: StartRunInput, sink: RunEventSink = noopSink): Promise<RunOutcome> {
    const text = input.text.trim();
    if (!text) throw new HarnessInputError('Il messaggio è vuoto.');
    if (text.length > input.limits.maxUserMessageChars) {
      throw new HarnessInputError(`Il messaggio supera i ${input.limits.maxUserMessageChars} caratteri consentiti.`);
    }
    if (!input.model.supportsTools)
      throw new HarnessInputError("Il modello selezionato non supporta l'uso di strumenti.");
    const { store } = this.parts(sink);
    const { run, created } = await store.startOrGet(ctx, {
      conversationId: input.conversationId ?? null,
      clientRequestId: input.clientRequestId,
      trigger: input.trigger,
      provider: input.model.provider,
      modelId: input.model.modelId,
      promptVersion: PROMPT_VERSION,
      limits: { agent: input.limits, budget: input.budgetLimits },
      userText: text,
    });
    // Doppio invio della stessa richiesta: si restituisce lo stato del run esistente, senza rieseguirlo (C05).
    if (!created) return this.describe(ctx, run.id);
    sink.emit({
      type: 'run_started',
      runId: run.id,
      conversationId: run.conversationId,
      provider: input.model.provider,
      model: input.model.modelId,
    });
    return this.execute(ctx, run.id, ['running'], sink, input.model);
  }

  /** Ripresa dopo la decisione dell'utente (la decisione è già nel database: l'harness la legge da lì). */
  async resume(ctx: SessionContext, runId: string, sink: RunEventSink = noopSink): Promise<RunOutcome> {
    return this.execute(ctx, runId, ['awaiting_confirmation'], sink);
  }

  /** Recupero di un run interrotto o con lease scaduto (C05). */
  async recover(ctx: SessionContext, runId: string, sink: RunEventSink = noopSink): Promise<RunOutcome> {
    return this.execute(ctx, runId, ['interrupted', 'running'], sink);
  }

  private async execute(
    ctx: SessionContext,
    runId: string,
    allowed: RunRow['status'][],
    sink: RunEventSink,
    modelOverride?: AiModelConfig,
  ): Promise<RunOutcome> {
    const { store, loop } = this.parts(sink);
    const owner = randomUUID();
    const existing = await store.get(ctx, runId);
    if (!existing) throw new HarnessConflictError('Esecuzione non trovata in questa sessione.');
    const limits = existing.limits as { agent: AgentLimits; budget: BudgetLimits };
    const run = await store.acquireLease(ctx, runId, owner, limits.agent.leaseSeconds, allowed);
    // Lease non ottenuto: un altro processo sta già eseguendo il run, oppure lo stato non lo consente.
    if (!run) return this.describe(ctx, runId);
    const model = modelOverride ?? (await this.deps.resolveModel(run.provider, run.modelId));
    const gateway = this.deps.createGateway(ctx, run.id);
    const lc: LoopContext = {
      ctx,
      run,
      model,
      provider: this.deps.createProvider(model),
      gateway,
      limits: limits.agent,
      budgetLimits: limits.budget,
      deadline: this.now() + limits.agent.runTimeoutMs,
    };
    try {
      return await loop.drive(lc);
    } catch (e) {
      // Errore imprevisto: il run si chiude in modo sicuro, senza dettagli interni verso l'utente.
      return loop.finish(
        lc,
        'failed',
        'internal_error',
        "Si è verificato un errore interno. L'operazione non è stata completata.",
        {
          errorCode: 'INTERNAL_ERROR',
          errorMessageSafe: e instanceof Error ? e.message : String(e),
        },
      );
    } finally {
      await gateway.close();
    }
  }

  /** Interruzione richiesta dall'utente: la conferma eventualmente aperta viene invalidata. */
  async cancel(ctx: SessionContext, runId: string): Promise<RunOutcome> {
    const { store, loop } = this.parts(noopSink);
    const owner = randomUUID();
    const existing = await store.get(ctx, runId);
    if (!existing) throw new HarnessConflictError('Esecuzione non trovata in questa sessione.');
    const limits = existing.limits as { agent: AgentLimits; budget: BudgetLimits };
    const run = await store.acquireLease(ctx, runId, owner, limits.agent.leaseSeconds, [
      'awaiting_confirmation',
      'interrupted',
      'running',
    ]);
    if (!run) return this.describe(ctx, runId);
    await this.deps.db
      .update(pendingConfirmations)
      .set({ status: 'invalidated', invalidatedReason: "Esecuzione interrotta dall'utente" })
      .where(and(eq(pendingConfirmations.runId, runId), inArray(pendingConfirmations.status, ['pending', 'approved'])));
    const model = await this.deps.resolveModel(run.provider, run.modelId);
    const lc: LoopContext = {
      ctx,
      run,
      model,
      provider: this.deps.createProvider(model),
      gateway: this.deps.createGateway(ctx, run.id),
      limits: limits.agent,
      budgetLimits: limits.budget,
      deadline: this.now(),
    };
    try {
      return await loop.finish(lc, 'stopped', 'cancelled_by_user', 'Esecuzione interrotta su tua richiesta.');
    } finally {
      await lc.gateway.close();
    }
  }

  /** Stato attuale di un run letto dal database (usato anche per le richieste ripetute e dalla UI dopo un ricaricamento). */
  async describe(ctx: SessionContext, runId: string): Promise<RunOutcome> {
    const store = new RunStore(this.deps.db, noopSink);
    const run = await store.get(ctx, runId);
    if (!run) throw new HarnessConflictError('Esecuzione non trovata in questa sessione.');
    const transcript = await store.loadMessages(run.conversationId);
    const lastAssistant = [...transcript].reverse().find((m) => m.runId === run.id && m.role === 'assistant');
    let pendingConfirmation: RunOutcome['pendingConfirmation'] = null;
    if (run.status === 'awaiting_confirmation') {
      const [c] = await this.deps.db
        .select()
        .from(pendingConfirmations)
        .where(and(eq(pendingConfirmations.runId, run.id), eq(pendingConfirmations.status, 'pending')))
        .orderBy(desc(pendingConfirmations.createdAt))
        .limit(1);
      if (c)
        pendingConfirmation = {
          confirmationId: c.id,
          toolName: c.toolName,
          preview: c.preview as Record<string, unknown>,
          expiresAt: c.expiresAt.toISOString(),
        };
    }
    return {
      runId: run.id,
      conversationId: run.conversationId,
      status: run.status,
      stopReason: run.stopReason,
      finalText: lastAssistant ? AgentLoop.textOf(lastAssistant.content) || null : null,
      pendingConfirmation,
      iterations: run.iterationCount,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      costUsd: Number(run.estimatedCostUsd),
      durationMs: run.durationMs,
    };
  }

  /**
   * Manutenzione periodica (cron):
   *  - run "running" con lease scaduto → `interrupted` (riprendibili);
   *  - run in attesa la cui conferma è scaduta → chiusi con `confirmation_expired` (il modello non viene richiamato).
   */
  async maintenance(): Promise<{ interrupted: number; expiredWaiting: number }> {
    const { store, loop } = this.parts(noopSink);
    const interrupted = await store.markInterrupted(30);
    await this.deps.db
      .update(pendingConfirmations)
      .set({ status: 'expired' })
      .where(
        and(
          inArray(pendingConfirmations.status, ['pending', 'approved']),
          lt(pendingConfirmations.expiresAt, new Date(this.now())),
        ),
      );
    const waiting = await this.deps.db.select().from(agentRuns).where(eq(agentRuns.status, 'awaiting_confirmation'));
    let expiredWaiting = 0;
    for (const run of waiting) {
      const [open] = await this.deps.db
        .select({ id: pendingConfirmations.id })
        .from(pendingConfirmations)
        .where(
          and(eq(pendingConfirmations.runId, run.id), inArray(pendingConfirmations.status, ['pending', 'approved'])),
        )
        .limit(1);
      if (open) continue;
      const ctx: SessionContext = {
        sessionId: run.sessionId,
        userId: run.userId,
        role: 'operator',
        kind: 'demo',
        accessCodeId: null,
      };
      const limits = run.limits as { agent: AgentLimits; budget: BudgetLimits };
      const leased = await store.acquireLease(ctx, run.id, randomUUID(), limits.agent.leaseSeconds, [
        'awaiting_confirmation',
      ]);
      if (!leased) continue;
      const model = await this.deps.resolveModel(leased.provider, leased.modelId);
      const lc: LoopContext = {
        ctx,
        run: leased,
        model,
        provider: this.deps.createProvider(model),
        gateway: this.deps.createGateway(ctx, run.id),
        limits: limits.agent,
        budgetLimits: limits.budget,
        deadline: this.now(),
      };
      try {
        await loop.finish(
          lc,
          'stopped',
          'confirmation_expired',
          'La richiesta di conferma è scaduta senza risposta: nessun dato è stato modificato.',
        );
        expiredWaiting++;
      } finally {
        await lc.gateway.close();
      }
    }
    return { interrupted, expiredWaiting };
  }
}
