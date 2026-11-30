/**
 * SERVIZIO APPLICATIVO DELL'ASSISTENTE (FASE 08): il punto di incontro tra le route HTTP e l'Agent Harness.
 *
 * Le route restano sottili (cookie, Origin, streaming); qui stanno le regole, così si possono testare senza HTTP:
 *  - validazione dell'input (Zod) e limiti scelti dall'operatore (solo PIÙ BASSI dei massimi globali);
 *  - assistente attivo, fornitore abilitato, modello presente e abilitato nel catalogo (C06);
 *  - limite di richieste per sessione (ora e giorno), contato solo per i run NUOVI (un doppio invio non consuma quota);
 *  - decisione sulla conferma (human-in-the-loop) + ripresa del run;
 *  - letture per la UI: conversazioni, trascritto, eventi passati (ripresa dopo una connessione persa).
 *
 * Il budget NON è controllato qui: lo prenota l'harness prima di ogni chiamata al modello (C02).
 */
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AgentLimits, BudgetLimits } from '@/config/defaults';
import type { ConfirmationService } from '@/server/confirmation/confirmation-service';
import type { Database } from '@/server/db/connection';
import { agentConversations, agentMessages, agentRuns, aiModels, pendingConfirmations } from '@/server/db/schema';
import type { SessionContext } from '@/server/domain/context';
import {
  type AgentHarness,
  HarnessConflictError,
  HarnessInputError,
  type RunOutcome,
} from '@/server/harness/agent-harness';
import { BudgetGuard } from '@/server/harness/budget-guard';
import { noopSink, type RunEventSink } from '@/server/harness/events';
import { publicSink, publicStepPayload } from './public-payload';
import { RunStore } from '@/server/harness/run-store';
import { HttpError } from '@/server/http/http-error';
import type { AiModelConfig } from '@/server/providers/model-config';
import type { ContentBlock } from '@/server/providers/model-provider';
import { ModelNotAvailableError, resolveModelConfig } from '@/server/providers/registry';
import { hitRateLimit } from '@/server/security/rate-limit';
import { SettingsService, type EffectiveSettings } from '@/server/services/settings-service';

export const startRunSchema = z.strictObject({
  text: z.string().min(1, 'Scrivi un messaggio.'),
  conversationId: z.uuid().nullish(),
  clientRequestId: z.uuid({ message: 'clientRequestId deve essere un UUID generato dal client.' }),
  provider: z.enum(['anthropic', 'openai', 'gemini', 'ollama', 'mock']).optional(),
  modelId: z.string().min(1).max(120).optional(),
  /** L'operatore può solo ABBASSARE il numero massimo di iterazioni (mai oltre il limite globale). */
  maxIterations: z.number().int().min(1).max(50).optional(),
  /** L'operatore può solo ABBASSARE il budget del singolo run. */
  maxRunUsd: z.number().positive().max(100).optional(),
});
export type StartRunBody = z.infer<typeof startRunSchema>;

export const decisionSchema = z.strictObject({ decision: z.enum(['approve', 'reject']) });

export interface AgentApiOptions {
  db: Database;
  harness: AgentHarness;
  confirmations: ConfirmationService;
  /** Fornitori con credenziali presenti su questo server (le chiavi non escono mai dal server). */
  configuredProviders: ReadonlySet<string>;
  /** Il provider simulato è ammesso solo nei test automatici, mai nella chat web (C09: evidenze reali). */
  allowMockProvider?: boolean;
}

/** Riepilogo leggibile di un messaggio del trascritto (per la UI): niente blocchi opachi del fornitore. */
export interface TranscriptItem {
  seq: number;
  runId: string | null;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }>;
  toolResults: Array<{ callId: string; name: string; ok: boolean; errorCode: string | null }>;
}

export class AgentApiService {
  private readonly settings: SettingsService;

  constructor(private readonly o: AgentApiOptions) {
    this.settings = new SettingsService(o.db);
  }

  // ────────────────────────────────────────────── modelli

  /** Modelli selezionabili, con lo stato di configurazione (nessuna chiave esposta). */
  async listModels() {
    const s = await this.settings.getAll();
    const rows = await this.o.db.select().from(aiModels).orderBy(asc(aiModels.tier), asc(aiModels.displayName));
    return {
      aiEnabled: s.aiEnabled,
      models: rows
        .filter((r) => r.provider !== 'mock' || this.o.allowMockProvider)
        .map((r) => ({
          provider: r.provider,
          modelId: r.modelId,
          displayName: r.displayName,
          tier: r.tier,
          isDefault: r.isDefault,
          enabled: r.enabled && s.enabledProviders.includes(r.provider),
          configured: this.o.configuredProviders.has(r.provider),
          availability: r.availabilityStatus,
          availabilityCheckedAt: r.availabilityCheckedAt?.toISOString() ?? null,
          pricing: r.pricing,
        })),
    };
  }

  // ────────────────────────────────────────────── avvio di un run

  /**
   * Controlli prima dell'avvio. Restituisce `existing` se il clientRequestId è già stato usato
   * (doppio invio): in quel caso si restituisce lo stato del run esistente senza consumare quota.
   */
  async prepare(ctx: SessionContext, raw: unknown, meta: { ipHash?: string | null } = {}) {
    const parsed = startRunSchema.safeParse(raw);
    if (!parsed.success) {
      throw new HttpError(400, 'Richiesta non valida.', { issues: z.flattenError(parsed.error).fieldErrors });
    }
    const body = parsed.data;

    const [dup] = await this.o.db
      .select({ id: agentRuns.id })
      .from(agentRuns)
      .where(and(eq(agentRuns.sessionId, ctx.sessionId), eq(agentRuns.clientRequestId, body.clientRequestId)));
    if (dup) return { kind: 'existing', runId: dup.id } as const;

    const s = await this.settings.getAll();
    if (!s.aiEnabled) throw new HttpError(503, "L'assistente AI è disattivato dall'amministratore.");

    const model = await this.resolveModel(body, s.enabledProviders);

    const limits: AgentLimits = {
      ...s.agentLimits,
      // Solo più basso del valore globale (revisione di sicurezza: prima si poteva salire fino al massimo assoluto).
      maxIterationsDefault: Math.min(
        body.maxIterations ?? s.agentLimits.maxIterationsDefault,
        s.agentLimits.maxIterationsDefault,
      ),
    };
    const budgetLimits: BudgetLimits = {
      ...s.budgetLimits,
      runUsd: Math.min(body.maxRunUsd ?? s.budgetLimits.runUsd, s.budgetLimits.runUsd),
    };

    await this.consumeQuota(ctx, meta.ipHash ?? null, s.rateLimits);
    return { kind: 'new', body, model, limits, budgetLimits } as const;
  }

  /**
   * Limite di richieste per sessione e, più largo, per indirizzo IP (aprire tante sessioni non moltiplica la quota):
   * protegge il budget e il servizio da invii a raffica. Usato dalla chat e dal Test Center.
   */
  async consumeQuota(ctx: SessionContext, ipHash: string | null, rateLimits?: EffectiveSettings['rateLimits']) {
    const rl = rateLimits ?? (await this.settings.getAll()).rateLimits;
    const quotas: Array<[string, number, number, string]> = [
      [`runs:hour:${ctx.sessionId}`, 3600, rl.runsPerSessionPerHour, "nell'ultima ora"],
      [`runs:day:${ctx.sessionId}`, 86_400, rl.runsPerSessionPerDay, 'nelle ultime 24 ore'],
    ];
    if (ipHash)
      quotas.push([`runs:ip:hour:${ipHash}`, 3600, rl.runsPerSessionPerHour * 3, "nell'ultima ora da questa rete"]);
    for (const [key, window, limit, label] of quotas) {
      const r = await hitRateLimit(this.o.db, key, window, limit);
      if (!r.allowed) {
        throw new HttpError(429, `Hai raggiunto il limite di ${limit} richieste all'assistente ${label}.`, {
          retry_after_seconds: r.retryAfterSeconds,
        });
      }
    }
  }

  /** Modello utilizzabile per una richiesta (stesse regole della chat): attivo, fornitore abilitato e configurato. */
  async usableModel(provider?: string, modelId?: string): Promise<AiModelConfig> {
    const s = await this.settings.getAll();
    if (!s.aiEnabled) throw new HttpError(503, "L'assistente AI è disattivato dall'amministratore.");
    const parsed = startRunSchema.shape.provider.safeParse(provider);
    if (!parsed.success) throw new HttpError(400, 'Fornitore non valido.');
    return this.resolveModel(
      { text: 'x', clientRequestId: '00000000-0000-4000-8000-000000000000', provider: parsed.data, modelId },
      s.enabledProviders,
    );
  }

  private async resolveModel(body: StartRunBody, enabledProviders: string[]): Promise<AiModelConfig> {
    if ((body.provider && !body.modelId) || (!body.provider && body.modelId)) {
      throw new HttpError(400, 'Indica sia il fornitore sia il modello, oppure nessuno dei due (modello predefinito).');
    }
    const mockRequested = body.provider === 'mock';
    if (mockRequested && !this.o.allowMockProvider) {
      throw new HttpError(403, 'Il modello simulato è riservato ai test automatici.');
    }
    let model: AiModelConfig;
    try {
      // Il modello simulato è disattivato nel catalogo: lo si usa solo nei test che lo consentono esplicitamente.
      model = await resolveModelConfig(this.o.db, body.provider, body.modelId, { allowDisabled: mockRequested });
    } catch (e) {
      if (e instanceof ModelNotAvailableError) throw new HttpError(409, e.message);
      throw e;
    }
    if (model.provider !== 'mock' && !enabledProviders.includes(model.provider)) {
      throw new HttpError(409, `Il fornitore ${model.provider} è disattivato dall'amministratore.`);
    }
    if (model.provider !== 'mock' && !this.o.configuredProviders.has(model.provider)) {
      throw new HttpError(
        409,
        `${model.displayName} non è configurato su questo server (manca la chiave del fornitore). Scegli un altro modello.`,
      );
    }
    return model;
  }

  /** Esegue il run (dopo `prepare`). Gli eventi arrivano al `sink` mentre il ciclo lavora. */
  async start(
    ctx: SessionContext,
    prepared: Extract<Awaited<ReturnType<AgentApiService['prepare']>>, { kind: 'new' }>,
    sink: RunEventSink = noopSink,
  ): Promise<RunOutcome> {
    return this.wrap(() =>
      this.o.harness.startRun(
        ctx,
        {
          text: prepared.body.text,
          conversationId: prepared.body.conversationId ?? null,
          clientRequestId: prepared.body.clientRequestId,
          trigger: 'chat',
          model: prepared.model,
          limits: prepared.limits,
          budgetLimits: prepared.budgetLimits,
        },
        publicSink(sink),
      ),
    );
  }

  // ────────────────────────────────────────────── human-in-the-loop

  /**
   * Decisione dell'utente su una conferma, poi ripresa del run.
   * Idempotente: la stessa decisione ripetuta (doppio clic) dà lo stesso esito; una decisione diversa dopo
   * la prima dà 409. Se i dati sono cambiati dall'anteprima, la conferma diventa `invalidated` (C04) e il run
   * riprende comunicando al modello che l'anteprima non è più valida: nessuna scrittura.
   */
  async decide(ctx: SessionContext, confirmationId: string, raw: unknown, sink: RunEventSink = noopSink) {
    const parsed = decisionSchema.safeParse(raw);
    if (!parsed.success) throw new HttpError(400, 'La decisione deve essere "approve" oppure "reject".');
    const [c] = await this.o.db
      .select({ runId: pendingConfirmations.runId })
      .from(pendingConfirmations)
      .where(and(eq(pendingConfirmations.id, confirmationId), eq(pendingConfirmations.sessionId, ctx.sessionId)));
    if (!c) throw new HttpError(404, 'Richiesta di conferma non trovata.');
    const decision = await this.o.confirmations.decide(ctx, confirmationId, parsed.data.decision, 'user');
    // Il token di conferma NON viene restituito al browser: l'harness lo ricalcola dal segreto del server.
    const safeDecision = { id: decision.id, status: decision.status, reason: decision.reason ?? null };
    if (!c.runId) return { decision: safeDecision, outcome: null };
    const outcome = await this.wrap(() => this.o.harness.resume(ctx, c.runId!, publicSink(sink)));
    return { decision: safeDecision, outcome };
  }

  async listOpenConfirmations(ctx: SessionContext) {
    const rows = await this.o.confirmations.listOpen(ctx);
    return rows.map((c) => ({
      id: c.id,
      runId: c.runId,
      toolName: c.toolName,
      preview: c.preview,
      expiresAt: c.expiresAt.toISOString(),
    }));
  }

  // ────────────────────────────────────────────── controllo del run

  cancel(ctx: SessionContext, runId: string) {
    return this.wrap(() => this.o.harness.cancel(ctx, runId));
  }

  recover(ctx: SessionContext, runId: string, sink: RunEventSink = noopSink) {
    return this.wrap(() => this.o.harness.recover(ctx, runId, publicSink(sink)));
  }

  describe(ctx: SessionContext, runId: string) {
    return this.wrap(() => this.o.harness.describe(ctx, runId));
  }

  /** Passi già registrati (per ricostruire la timeline dopo un ricaricamento o una connessione persa). */
  async events(ctx: SessionContext, runId: string, afterSeq: number) {
    const store = new RunStore(this.o.db, noopSink);
    const run = await store.get(ctx, runId);
    if (!run) throw new HttpError(404, 'Esecuzione non trovata in questa sessione.');
    const steps = await store.listSteps(ctx, runId, afterSeq);
    return steps.map((s) => ({
      seq: s.seq,
      stepKey: s.stepKey,
      iteration: s.iteration,
      type: s.type,
      status: s.status,
      payload: publicStepPayload(s.type, s.payload as Record<string, unknown>),
      durationMs: s.durationMs,
      at: s.createdAt.toISOString(),
    }));
  }

  // ────────────────────────────────────────────── budget e manutenzione

  /** Budget residuo della sessione, del codice demo e globale (per la UI). */
  async budgetStatus(ctx: SessionContext) {
    const s = await this.settings.getAll();
    const guard = new BudgetGuard(this.o.db, { reservationTtlSeconds: s.budgetLimits.reservationTtlSeconds });
    return { runLimitUsd: s.budgetLimits.runUsd, scopes: await guard.status(ctx, s.budgetLimits) };
  }

  /**
   * Manutenzione periodica (cron): prenotazioni di budget scadute (addebitate per prudenza, C02),
   * run con lease scaduto → `interrupted` (riprendibili, C05), run in attesa di una conferma scaduta → chiusi.
   */
  async maintenance() {
    const s = await this.settings.getAll();
    const guard = new BudgetGuard(this.o.db, { reservationTtlSeconds: s.budgetLimits.reservationTtlSeconds });
    const expiredReservations = await guard.expireStaleReservations();
    const runs = await this.o.harness.maintenance();
    return { expiredReservations, ...runs };
  }

  /** Ultimi run della sessione (Panoramica, Log dell'agente): stato, modello, token, costo stimato, durata. */
  async recentRuns(ctx: SessionContext, limit = 5) {
    const rows = await this.o.db
      .select({
        id: agentRuns.id,
        conversationId: agentRuns.conversationId,
        title: agentConversations.title,
        status: agentRuns.status,
        stopReason: agentRuns.stopReason,
        provider: agentRuns.provider,
        modelId: agentRuns.modelId,
        promptVersion: agentRuns.promptVersion,
        iterations: agentRuns.iterationCount,
        inputTokens: agentRuns.inputTokens,
        outputTokens: agentRuns.outputTokens,
        costUsd: agentRuns.estimatedCostUsd,
        durationMs: agentRuns.durationMs,
        startedAt: agentRuns.startedAt,
      })
      .from(agentRuns)
      .innerJoin(agentConversations, eq(agentConversations.id, agentRuns.conversationId))
      .where(eq(agentRuns.sessionId, ctx.sessionId))
      .orderBy(desc(agentRuns.startedAt))
      .limit(Math.min(limit, 200));
    return rows.map((r) => ({ ...r, costUsd: Number(r.costUsd), startedAt: r.startedAt.toISOString() }));
  }

  // ────────────────────────────────────────────── conversazioni

  async listConversations(ctx: SessionContext) {
    return this.o.db
      .select({
        id: agentConversations.id,
        title: agentConversations.title,
        createdAt: agentConversations.createdAt,
        updatedAt: agentConversations.updatedAt,
      })
      .from(agentConversations)
      .where(eq(agentConversations.sessionId, ctx.sessionId))
      .orderBy(desc(agentConversations.updatedAt))
      .limit(100);
  }

  async getConversation(ctx: SessionContext, conversationId: string) {
    const [conv] = await this.o.db
      .select()
      .from(agentConversations)
      .where(and(eq(agentConversations.id, conversationId), eq(agentConversations.sessionId, ctx.sessionId)));
    if (!conv) throw new HttpError(404, 'Conversazione non trovata in questa sessione.');
    const messages = await this.o.db
      .select()
      .from(agentMessages)
      .where(and(eq(agentMessages.conversationId, conv.id), eq(agentMessages.sessionId, ctx.sessionId)))
      .orderBy(asc(agentMessages.seq));
    const runs = await this.o.db
      .select({
        id: agentRuns.id,
        status: agentRuns.status,
        stopReason: agentRuns.stopReason,
        provider: agentRuns.provider,
        modelId: agentRuns.modelId,
        iterations: agentRuns.iterationCount,
        inputTokens: agentRuns.inputTokens,
        outputTokens: agentRuns.outputTokens,
        costUsd: agentRuns.estimatedCostUsd,
        durationMs: agentRuns.durationMs,
        startedAt: agentRuns.startedAt,
      })
      .from(agentRuns)
      .where(and(eq(agentRuns.conversationId, conv.id), eq(agentRuns.sessionId, ctx.sessionId)))
      .orderBy(asc(agentRuns.startedAt));
    const active = runs.find((r) => ['running', 'awaiting_confirmation', 'interrupted'].includes(r.status));
    return {
      id: conv.id,
      title: conv.title,
      createdAt: conv.createdAt.toISOString(),
      activeRunId: active?.id ?? null,
      runs: runs.map((r) => ({ ...r, costUsd: Number(r.costUsd), startedAt: r.startedAt.toISOString() })),
      transcript: messages.map((m) => AgentApiService.summarize(m.seq, m.runId, m.role, m.content as ContentBlock[])),
    };
  }

  static summarize(
    seq: number,
    runId: string | null,
    role: TranscriptItem['role'],
    content: ContentBlock[],
  ): TranscriptItem {
    const item: TranscriptItem = { seq, runId, role, text: '', toolCalls: [], toolResults: [] };
    const texts: string[] = [];
    for (const b of content) {
      if (b.type === 'text') texts.push(b.text);
      else if (b.type === 'tool_call') item.toolCalls.push({ id: b.id, name: b.name, arguments: b.arguments });
      else if (b.type === 'tool_result') {
        item.toolResults.push({ callId: b.callId, name: b.name, ok: b.ok, errorCode: b.error?.code ?? null });
      }
      // provider_opaque (es. ragionamento firmato) non viene mostrato.
    }
    item.text = texts.join('\n');
    return item;
  }

  /** Traduce gli errori dell'harness in errori HTTP sicuri. */
  private async wrap<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof HarnessInputError) throw new HttpError(400, e.message);
      if (e instanceof HarnessConflictError) throw new HttpError(409, e.message);
      if (e instanceof ModelNotAvailableError) throw new HttpError(409, e.message);
      throw e;
    }
  }
}
