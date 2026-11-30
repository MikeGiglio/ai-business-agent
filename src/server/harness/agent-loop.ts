/**
 * ╔══════════════════════════════════════════════════════════════════════════════════════════════╗
 * ║  CICLO AGENTICO (Agent Loop) — scritto a mano, senza framework agentici (requisito della traccia) ║
 * ╚══════════════════════════════════════════════════════════════════════════════════════════════╝
 *
 * I numeri [1]…[14] nei commenti corrispondono ai 14 passi della specifica del Project Work:
 *  [1] ricezione della richiesta            → AgentHarness.startRun (messaggio utente già salvato)
 *  [2] recupero dei tool dal server MCP      → drive(): gateway.discover()
 *  [3] invio richiesta + tool al modello     → callModel()
 *  [4] analisi della risposta                → callModel(): blocchi testo / tool_call
 *  [5] individuazione della tool call        → resolvePendingToolCalls()
 *  [6] validazione dei parametri             → ParameterValidator (Ajv2020 sugli schemi del server)
 *  [7] verifica del tipo di tool             → ToolCatalog.isWrite()
 *  [8] richiesta di conferma (scrittura)     → anteprima MCP + sospensione del run
 *  [9] esecuzione del tool attraverso MCP    → gateway.call()
 * [10] registrazione del risultato           → RunStore.recordStep() + messaggio `tool`
 * [11] restituzione del risultato al modello → il risultato entra nel trascritto letto alla chiamata successiva
 * [12] eventuale nuova iterazione            → while (true)
 * [13] arresto (completamento, limiti, …)    → checkStopBeforeModel(), finish()
 * [14] risposta finale all'utente            → RunOutcome.finalText
 *
 * Il TRASCRITTO normalizzato (agent_messages) è la fonte di verità: a ogni giro il ciclo lo rilegge e capisce da solo
 * se deve risolvere una tool call in sospeso o chiamare il modello. Per questo lo stesso codice gestisce sia il flusso
 * normale, sia la ripresa dopo una conferma, sia il recupero dopo un crash (correzione C05).
 */
import type { AgentLimits, BudgetLimits } from '@/config/defaults';
import { confirmationToken } from '@/server/confirmation/hashing';
import type { SessionContext } from '@/server/domain/context';
import { canonicalJson } from '@/server/lib/canonical-json';
import type { GatewayResult, McpToolGateway } from '@/server/mcp-client/mcp-tool-gateway';
import type { AiModelConfig } from '@/server/providers/model-config';
import {
  ProviderError,
  type ContentBlock,
  type ModelProvider,
  type ModelResponse,
  type NormalizedMessage,
} from '@/server/providers/model-provider';
import type { BudgetGuard, BudgetScope } from './budget-guard';
import { CostEstimator } from './cost-estimator';
import type { RunEventSink } from './events';
import { ParameterValidator } from './parameter-validator';
import { buildSystemPrompt } from './prompt-builder';
import type { RunRow, RunStore, StopReason } from './run-store';
import { ToolCatalog } from './tool-catalog';

/** Massima lunghezza del risultato di un tool passato al modello (contiene i costi e il rischio di prompt injection). */
const MAX_TOOL_RESULT_CHARS = 12_000;
const MAX_MODEL_RETRIES = 2;

export interface LoopContext {
  ctx: SessionContext;
  run: RunRow;
  model: AiModelConfig;
  provider: ModelProvider;
  gateway: McpToolGateway;
  limits: AgentLimits;
  budgetLimits: BudgetLimits;
  /** Istante (ms) oltre il quale questa invocazione si ferma (run_timeout), sotto il limite di Vercel. */
  deadline: number;
}

export interface LoopDeps {
  store: RunStore;
  budget: BudgetGuard;
  sink: RunEventSink;
  tokenSecret: string;
  now: () => number;
}

export interface RunOutcome {
  runId: string;
  conversationId: string;
  status: RunRow['status'];
  stopReason: StopReason | null;
  finalText: string | null;
  pendingConfirmation: {
    confirmationId: string;
    toolName: string;
    preview: Record<string, unknown>;
    expiresAt: string;
  } | null;
  iterations: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number | null;
}

type Resolution =
  { type: 'continue' } | { type: 'suspend'; outcome: RunOutcome } | { type: 'stop'; outcome: RunOutcome };

type Transcript = Array<NormalizedMessage & { seq: number; runId: string | null }>;

export class AgentLoop {
  constructor(private readonly deps: LoopDeps) {}

  // ───────────────────────────────────────────── ciclo principale ─────────────────────────────────────────────

  async drive(lc: LoopContext): Promise<RunOutcome> {
    // [2] TOOL DISCOVERY: i tool si leggono dal server MCP a ogni invocazione (mai elencati nel codice dell'harness).
    let catalog: ToolCatalog;
    try {
      catalog = new ToolCatalog(await lc.gateway.discover());
      await this.deps.store.recordStep(lc.run, {
        stepKey: `discover:${lc.run.iterationCount}:${this.deps.now()}`,
        iteration: lc.run.iterationCount,
        type: 'run_started',
        status: 'completed',
        payload: { tools: catalog.tools.map((t) => ({ name: t.name, access: t.access })) },
      });
    } catch (e) {
      await this.recordError(lc, 'discover', e);
      return this.finish(
        lc,
        'stopped',
        'tools_unavailable',
        'Il server dei tool (MCP) non è raggiungibile: riprova tra poco.',
      );
    }
    const validator = new ParameterValidator(catalog.tools);
    const scopes = await this.deps.budget.scopesFor(lc.ctx, lc.run.id, lc.budgetLimits);

    // [12] Il ciclo prosegue finché una condizione esplicita non lo ferma o non lo sospende.
    for (;;) {
      const transcript = await this.deps.store.loadMessages(lc.run.conversationId);

      // [5] C'è una tool call ancora senza risultato nell'ultimo messaggio dell'assistente?
      const pending = AgentLoop.unresolvedToolCalls(transcript);
      if (pending.length > 0) {
        const r = await this.resolvePendingToolCalls(lc, catalog, validator, transcript, pending);
        if (r.type !== 'continue') return r.outcome;
        continue;
      }

      // [13] Condizioni di arresto da controllare PRIMA di spendere una nuova chiamata al modello.
      const stop = this.checkStopBeforeModel(lc);
      if (stop) return this.finish(lc, 'stopped', stop.reason, stop.message);

      // [3]-[4] Chiamata al modello (con prenotazione del budget).
      const response = await this.callModel(lc, catalog, transcript, scopes);
      if ('stop' in response) return response.stop;

      const toolCalls = response.content.filter((b) => b.type === 'tool_call');
      const text = AgentLoop.textOf(response.content);
      if (toolCalls.length === 0) {
        // [13]-[14] Il modello ha risposto senza chiedere tool: il compito è concluso.
        if (response.stopReason === 'max_tokens') {
          return this.finish(
            lc,
            'stopped',
            'output_truncated',
            text || 'La risposta è stata interrotta perché troppo lunga.',
          );
        }
        return this.finish(lc, 'completed', 'completed', text);
      }
      // Altrimenti si torna in cima: la tool call è ora "in sospeso" e verrà risolta al giro successivo.
    }
  }

  // ───────────────────────────────────────────── risoluzione delle tool call ─────────────────────────────────────────────

  private async resolvePendingToolCalls(
    lc: LoopContext,
    catalog: ToolCatalog,
    validator: ParameterValidator,
    transcript: Transcript,
    pending: Array<Extract<ContentBlock, { type: 'tool_call' }>>,
  ): Promise<Resolution> {
    const [call, ...extra] = pending;
    if (!call) return { type: 'continue' };
    const iteration = lc.run.iterationCount;

    // ADR-010: una sola tool call per turno. Le altre ricevono un errore esplicito (il modello potrà richiederle dopo).
    for (const other of extra) {
      await this.appendToolResult(lc, other, {
        kind: 'error',
        outcome: null,
        error: {
          code: 'ONE_TOOL_PER_TURN',
          message: 'Si esegue un solo tool per volta: ripeti questa chiamata dopo aver letto il risultato della prima.',
          retryable: true,
        },
      });
    }

    const stepKey = `it${iteration}:tool:${call.id}`;
    const correlationId = `${lc.run.id}:${stepKey}`;

    // Tool inesistente (il modello se l'è "inventato").
    if (!catalog.has(call.name)) {
      await this.deps.store.recordStep(lc.run, {
        stepKey: `${stepKey}:validation`,
        iteration,
        type: 'tool_validation',
        status: 'failed',
        payload: { tool: call.name, reason: 'TOOL_NOT_FOUND' },
      });
      return this.afterResult(lc, call, {
        kind: 'error',
        outcome: null,
        error: {
          code: 'TOOL_NOT_FOUND',
          message: `Il tool "${call.name}" non esiste. Tool disponibili: ${catalog.names().join(', ')}.`,
          retryable: false,
        },
      });
    }

    // [6] PARAMETER VALIDATION contro lo schema JSON pubblicato dal server.
    const validation = validator.validate(call.name, call.arguments);
    if (!validation.ok) {
      await this.deps.store.recordStep(lc.run, {
        stepKey: `${stepKey}:validation`,
        iteration,
        type: 'tool_validation',
        status: 'failed',
        payload: { tool: call.name, arguments: call.arguments, issues: validation.issues },
      });
      return this.afterResult(lc, call, {
        kind: 'error',
        outcome: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Parametri non validi per il tool: correggili e riprova.',
          retryable: false,
          details: validation.issues,
        },
      });
    }

    // Rilevamento dei cicli: la stessa chiamata con gli stessi argomenti ripetuta troppe volte.
    const identical = AgentLoop.countIdenticalCalls(transcript, lc.run.id, call);
    if (identical > lc.limits.maxIdenticalCalls) {
      await this.appendToolResult(lc, call, {
        kind: 'error',
        outcome: null,
        error: {
          code: 'LOOP_DETECTED',
          message: 'Chiamata ripetuta troppe volte con gli stessi argomenti.',
          retryable: false,
        },
      });
      return {
        type: 'stop',
        outcome: await this.finish(
          lc,
          'stopped',
          'loop_detected',
          'Mi sono fermato perché stavo ripetendo la stessa operazione senza progressi.',
        ),
      };
    }

    // [7] Tipo di tool: le scritture passano dal percorso con conferma umana.
    if (catalog.isWrite(call.name)) return this.resolveWriteCall(lc, call, stepKey, correlationId);

    // [9] Esecuzione di un tool di lettura attraverso MCP.
    await this.deps.store.recordStep(lc.run, {
      stepKey,
      iteration,
      type: 'tool_call',
      status: 'started',
      payload: { tool: call.name, arguments: call.arguments, access: 'read' },
    });
    const started = this.deps.now();
    const result = await lc.gateway.call(call.name, call.arguments, {
      mode: 'execute',
      correlationId,
      toolCallId: call.id,
      timeoutMs: lc.limits.toolCallTimeoutMs,
    });
    await this.recordToolResultStep(lc, stepKey, iteration, call, result, this.deps.now() - started);
    return this.afterResult(lc, call, result);
  }

  /** [8] HUMAN-IN-THE-LOOP: anteprima → sospensione → (decisione dell'utente) → esecuzione o rifiuto. */
  private async resolveWriteCall(
    lc: LoopContext,
    call: Extract<ContentBlock, { type: 'tool_call' }>,
    stepKey: string,
    correlationId: string,
  ): Promise<Resolution> {
    const iteration = lc.run.iterationCount;
    const confirmation = await this.deps.store.confirmationForCall(lc.run.id, call.id);

    if (!confirmation) {
      // Limite di scritture proposte per run (contiene i danni di una richiesta malevola o di un modello "confuso").
      if (lc.run.writesProposed >= lc.limits.maxWritesPerRun) {
        return this.afterResult(lc, call, {
          kind: 'error',
          outcome: null,
          error: {
            code: 'WRITE_LIMIT',
            message: `Limite di ${lc.limits.maxWritesPerRun} operazioni di scrittura per richiesta raggiunto.`,
            retryable: false,
          },
        });
      }
      // Anteprima calcolata DAL SERVER sui dati reali: crea la richiesta di conferma, non modifica nulla.
      await this.deps.store.recordStep(lc.run, {
        stepKey: `${stepKey}:preview`,
        iteration,
        type: 'tool_call',
        status: 'started',
        payload: { tool: call.name, arguments: call.arguments, access: 'write', mode: 'preview' },
      });
      const started = this.deps.now();
      const preview = await lc.gateway.call(call.name, call.arguments, {
        mode: 'preview',
        correlationId,
        toolCallId: call.id,
        timeoutMs: lc.limits.toolCallTimeoutMs,
      });
      if (preview.kind !== 'confirmation_required') {
        // Errore già in fase di anteprima (es. giacenza insufficiente): nessuna conferma da chiedere.
        await this.recordToolResultStep(lc, `${stepKey}:preview`, iteration, call, preview, this.deps.now() - started);
        return this.afterResult(lc, call, preview);
      }
      await this.deps.store.updateCounters(lc.run.id, { writesProposed: lc.run.writesProposed + 1 });
      lc.run.writesProposed += 1;
      await this.deps.store.recordStep(lc.run, {
        stepKey: `${stepKey}:preview`,
        iteration,
        type: 'tool_call',
        status: 'completed',
        durationMs: this.deps.now() - started,
      });
      await this.deps.store.recordStep(lc.run, {
        stepKey: `${stepKey}:confirmation`,
        iteration,
        type: 'confirmation_requested',
        status: 'completed',
        durationMs: this.deps.now() - started,
        payload: {
          tool: call.name,
          confirmation_id: preview.confirmationId,
          preview: preview.preview,
          expires_at: preview.expiresAt,
        },
      });
      return {
        type: 'suspend',
        outcome: await this.suspend(lc, preview.confirmationId, call.name, preview.preview, preview.expiresAt),
      };
    }

    // La conferma esiste: si agisce in base alla DECISIONE registrata nel database (mai in base al testo del modello).
    switch (confirmation.status) {
      case 'pending': {
        if (confirmation.expiresAt.getTime() > this.deps.now()) {
          return {
            type: 'suspend',
            outcome: await this.suspend(
              lc,
              confirmation.id,
              call.name,
              confirmation.preview as Record<string, unknown>,
              confirmation.expiresAt.toISOString(),
            ),
          };
        }
        return this.decidedResult(lc, call, stepKey, 'expired', {
          code: 'CONFIRMATION_EXPIRED',
          message: 'La richiesta di conferma è scaduta senza risposta: nessun dato è stato modificato.',
        });
      }
      case 'approved':
      case 'consumed': {
        await this.deps.store.recordStep(lc.run, {
          stepKey: `${stepKey}:decision`,
          iteration,
          type: 'confirmation_decided',
          status: 'completed',
          payload: { confirmation_id: confirmation.id, decision: 'approved' },
        });
        await this.deps.store.recordStep(lc.run, {
          stepKey,
          iteration,
          type: 'tool_call',
          status: 'started',
          payload: {
            tool: call.name,
            arguments: call.arguments,
            access: 'write',
            mode: 'execute',
            confirmation_id: confirmation.id,
          },
        });
        const started = this.deps.now();
        // [9] Il token NON viene dal modello: lo ricalcola l'harness con il segreto del server (vedi confirmation/hashing.ts).
        const result = await lc.gateway.call(call.name, call.arguments, {
          mode: 'execute',
          confirmationId: confirmation.id,
          confirmationToken: confirmationToken(this.deps.tokenSecret, confirmation.id),
          correlationId,
          toolCallId: call.id,
          timeoutMs: lc.limits.toolCallTimeoutMs,
        });
        await this.recordToolResultStep(lc, stepKey, iteration, call, result, this.deps.now() - started);
        return this.afterResult(lc, call, result);
      }
      case 'rejected':
        return this.decidedResult(lc, call, stepKey, 'rejected', {
          code: 'USER_REJECTED',
          message: "L'utente ha rifiutato l'operazione: nessun dato è stato modificato.",
        });
      case 'expired':
        return this.decidedResult(lc, call, stepKey, 'expired', {
          code: 'CONFIRMATION_EXPIRED',
          message: 'La richiesta di conferma è scaduta: nessun dato è stato modificato.',
        });
      case 'invalidated':
        return this.decidedResult(lc, call, stepKey, 'invalidated', {
          code: 'CONFIRMATION_STALE',
          message: `La conferma non è più valida (${confirmation.invalidatedReason ?? 'dati cambiati'}): nessun dato è stato modificato. Se serve, proponi di nuovo l'operazione.`,
        });
      case 'failed': {
        const stored = (confirmation.result as { error?: { code: string; message: string } } | null)?.error;
        return this.decidedResult(
          lc,
          call,
          stepKey,
          'failed',
          stored ?? { code: 'TOOL_ERROR', message: "L'operazione non è andata a buon fine." },
        );
      }
    }
  }

  private async decidedResult(
    lc: LoopContext,
    call: Extract<ContentBlock, { type: 'tool_call' }>,
    stepKey: string,
    decision: string,
    error: { code: string; message: string },
  ): Promise<Resolution> {
    await this.deps.store.recordStep(lc.run, {
      stepKey: `${stepKey}:decision`,
      iteration: lc.run.iterationCount,
      type: 'confirmation_decided',
      status: 'completed',
      payload: { decision, code: error.code },
    });
    return this.afterResult(lc, call, { kind: 'error', outcome: null, error: { ...error, retryable: false } });
  }

  /** [10]-[11] Salva il risultato nel trascritto (il modello lo leggerà) e controlla gli errori consecutivi. */
  private async afterResult(
    lc: LoopContext,
    call: Extract<ContentBlock, { type: 'tool_call' }>,
    result: GatewayResult,
  ): Promise<Resolution> {
    await this.appendToolResult(lc, call, result);
    const transcript = await this.deps.store.loadMessages(lc.run.conversationId);
    if (AgentLoop.trailingToolErrors(transcript, lc.run.id) >= lc.limits.maxConsecutiveToolErrors) {
      return {
        type: 'stop',
        outcome: await this.finish(
          lc,
          'stopped',
          'consecutive_tool_errors',
          'Mi sono fermato dopo diversi errori consecutivi degli strumenti. Riprova più tardi o riformula la richiesta.',
        ),
      };
    }
    return { type: 'continue' };
  }

  private async appendToolResult(
    lc: LoopContext,
    call: Extract<ContentBlock, { type: 'tool_call' }>,
    result: GatewayResult,
  ): Promise<void> {
    const block: ContentBlock =
      result.kind === 'error'
        ? { type: 'tool_result', callId: call.id, name: call.name, ok: false, error: result.error }
        : { type: 'tool_result', callId: call.id, name: call.name, ok: true, data: AgentLoop.limitSize(result.data) };
    await this.deps.store.appendMessage(lc.run, 'tool', [block]);
  }

  private async recordToolResultStep(
    lc: LoopContext,
    stepKey: string,
    iteration: number,
    call: Extract<ContentBlock, { type: 'tool_call' }>,
    result: GatewayResult,
    durationMs: number,
  ) {
    await this.deps.store.recordStep(lc.run, {
      stepKey,
      iteration,
      type: 'tool_call',
      status: result.kind === 'error' ? 'failed' : 'completed',
      durationMs,
    });
    await this.deps.store.recordStep(lc.run, {
      stepKey: `${stepKey}:result`,
      iteration,
      type: 'tool_result',
      status: result.kind === 'error' ? 'failed' : 'completed',
      durationMs,
      payload: {
        tool: call.name,
        arguments: call.arguments,
        outcome: result.kind === 'confirmation_required' ? 'confirmation_required' : result.outcome,
        ...(result.kind === 'error' ? { error: result.error } : { result: AgentLoop.limitSize(result.data) }),
      },
    });
  }

  // ───────────────────────────────────────────── chiamata al modello ─────────────────────────────────────────────

  private checkStopBeforeModel(lc: LoopContext): { reason: StopReason; message: string } | null {
    if (lc.run.iterationCount >= lc.limits.maxIterationsDefault) {
      return {
        reason: 'max_iterations',
        message: `Ho raggiunto il limite di ${lc.limits.maxIterationsDefault} passaggi per questa richiesta. Ecco cosa sono riuscito a fare finora; puoi chiedermi di continuare.`,
      };
    }
    if (this.deps.now() >= lc.deadline) {
      return { reason: 'run_timeout', message: 'Il tempo massimo per questa richiesta è scaduto.' };
    }
    if (lc.run.inputTokens + lc.run.outputTokens >= lc.limits.maxTokensPerRun) {
      return { reason: 'token_limit', message: 'È stato raggiunto il limite di token per questa richiesta.' };
    }
    return null;
  }

  private async callModel(
    lc: LoopContext,
    catalog: ToolCatalog,
    transcript: Transcript,
    scopes: BudgetScope[],
  ): Promise<ModelResponse | { stop: RunOutcome }> {
    const iteration = lc.run.iterationCount + 1;
    const stepKey = `it${iteration}:model`;
    const messages: NormalizedMessage[] = transcript.map(({ role, content }) => ({ role, content }));
    const system = buildSystemPrompt(new Date(this.deps.now()));
    const tools = catalog.specs();
    const maxOutputTokens = lc.model.defaultMaxOutputTokens;

    // C02: prenotazione atomica del costo massimo plausibile PRIMA di chiamare il modello.
    const promptTokens = CostEstimator.estimatePromptTokens(system, messages, tools);
    const worstCase = CostEstimator.worstCase(lc.model.pricing, promptTokens, maxOutputTokens);
    const reservation = await this.deps.budget.reserve(scopes, worstCase, lc.run.id);
    if (!reservation.ok) {
      await this.deps.store.recordStep(lc.run, {
        stepKey: `${stepKey}:budget`,
        iteration,
        type: 'error',
        status: 'failed',
        payload: { code: 'BUDGET_EXCEEDED', scope: reservation.scope, requested_usd: worstCase },
      });
      return {
        stop: await this.finish(
          lc,
          'stopped',
          'budget_exceeded',
          `Il budget disponibile per l'assistente (${AgentLoop.scopeLabel(reservation.scope)}) è esaurito: non ho effettuato altre chiamate al modello.`,
        ),
      };
    }

    await this.deps.store.updateCounters(lc.run.id, { iterationCount: iteration });
    lc.run.iterationCount = iteration;
    await this.deps.store.recordStep(lc.run, {
      stepKey,
      iteration,
      type: 'model_request',
      status: 'started',
      payload: {
        provider: lc.model.provider,
        model: lc.model.modelId,
        messages: messages.length,
        tools: tools.length,
        estimated_prompt_tokens: promptTokens,
        reserved_usd: reservation.amountUsd,
      },
    });

    let response: ModelResponse;
    try {
      response = await this.generateWithRetry(
        lc,
        { model: lc.model.modelId, system, messages, tools, maxOutputTokens, options: lc.model.requestOptions },
        iteration,
      );
    } catch (e) {
      const pe =
        e instanceof ProviderError
          ? e
          : new ProviderError('unknown', 'Errore imprevisto del fornitore del modello', false);
      await this.deps.budget.settle(
        reservation.reservationId,
        {
          provider: lc.model.provider,
          modelId: lc.model.modelId,
          ctx: lc.ctx,
          runId: lc.run.id,
          stepKey,
          callStatus: 'error',
          usage: null,
          pricing: lc.model.pricing,
          costUsd: null,
          latencyMs: null,
        },
        { chargeOnUnknown: false },
      );
      await this.deps.store.recordStep(lc.run, {
        stepKey,
        iteration,
        type: 'model_request',
        status: 'failed',
        payload: {
          provider: lc.model.provider,
          error: { kind: pe.kind, message: pe.message, retryable: pe.retryable },
        },
      });
      const stopReason: StopReason =
        pe.kind === 'timeout' && this.deps.now() >= lc.deadline ? 'run_timeout' : 'provider_error';
      return {
        stop: await this.finish(lc, 'stopped', stopReason, AgentLoop.providerMessage(pe), {
          errorCode: `PROVIDER_${pe.kind.toUpperCase()}`,
          errorMessageSafe: pe.message,
        }),
      };
    }

    // Token tracking e cost estimation (costo STIMATO dai token reali e dal listino in ai_models).
    const costUsd = CostEstimator.actual(lc.model.pricing, response.usage);
    await this.deps.budget.settle(reservation.reservationId, {
      provider: lc.model.provider,
      modelId: response.modelId,
      ctx: lc.ctx,
      runId: lc.run.id,
      stepKey,
      callStatus: 'success',
      usage: response.usage,
      pricing: lc.model.pricing,
      costUsd,
      latencyMs: response.latencyMs,
    });
    lc.run.inputTokens += response.usage.inputTokens ?? 0;
    lc.run.outputTokens += response.usage.outputTokens ?? 0;
    lc.run.cacheReadTokens += response.usage.cacheReadTokens ?? 0;
    lc.run.estimatedCostUsd = (Number(lc.run.estimatedCostUsd) + (costUsd ?? 0)).toFixed(6);
    if (costUsd === null || response.usage.inputTokens === null) lc.run.usageCompleteness = 'partial';
    await this.deps.store.updateCounters(lc.run.id, {
      inputTokens: lc.run.inputTokens,
      outputTokens: lc.run.outputTokens,
      cacheReadTokens: lc.run.cacheReadTokens,
      estimatedCostUsd: lc.run.estimatedCostUsd,
      usageCompleteness: lc.run.usageCompleteness,
    });
    const toolCalls = response.content.filter((b) => b.type === 'tool_call');
    await this.deps.store.recordStep(lc.run, {
      stepKey,
      iteration,
      type: 'model_request',
      status: 'completed',
      durationMs: response.latencyMs,
    });
    await this.deps.store.recordStep(lc.run, {
      stepKey: `${stepKey}:response`,
      iteration,
      type: 'model_response',
      status: 'completed',
      durationMs: response.latencyMs,
      payload: {
        provider: lc.model.provider,
        model: response.modelId,
        stop_reason: response.stopReason,
        text: AgentLoop.textOf(response.content),
        tool_calls: toolCalls,
        usage: response.usage,
        cost_usd: costUsd,
      },
    });
    await this.deps.store.appendMessage(lc.run, 'assistant', response.content);
    const text = AgentLoop.textOf(response.content);
    if (text) this.deps.sink.emit({ type: 'assistant_text', runId: lc.run.id, text });
    return response;
  }

  /** Nuovi tentativi SOLO per errori ritentabili (rate limit, sovraccarico, rete), con attesa crescente. */
  private async generateWithRetry(
    lc: LoopContext,
    request: Parameters<ModelProvider['generate']>[0],
    iteration: number,
  ): Promise<ModelResponse> {
    let attempt = 0;
    for (;;) {
      const remaining = lc.deadline - this.deps.now();
      const signal = AbortSignal.timeout(Math.max(1, Math.min(lc.limits.modelCallTimeoutMs, remaining)));
      try {
        return await lc.provider.generate(request, signal);
      } catch (e) {
        const pe = e instanceof ProviderError ? e : AgentLoop.asProviderError(e);
        const backoff = 500 * 2 ** attempt;
        if (!pe.retryable || attempt >= MAX_MODEL_RETRIES || this.deps.now() + backoff >= lc.deadline) throw pe;
        attempt++;
        await this.deps.store.recordStep(lc.run, {
          stepKey: `it${iteration}:retry${attempt}`,
          iteration,
          type: 'retry',
          status: 'completed',
          payload: { kind: pe.kind, message: pe.message, wait_ms: backoff },
        });
        await new Promise((r) => setTimeout(r, backoff));
      }
    }
  }

  // ───────────────────────────────────────────── chiusura e sospensione ─────────────────────────────────────────────

  private async suspend(
    lc: LoopContext,
    confirmationId: string,
    toolName: string,
    preview: Record<string, unknown>,
    expiresAt: string,
  ): Promise<RunOutcome> {
    await this.deps.store.suspend(lc.run.id);
    this.deps.sink.emit({
      type: 'confirmation_required',
      runId: lc.run.id,
      confirmationId,
      toolName,
      preview,
      expiresAt,
    });
    return {
      ...this.outcomeBase(lc, 'awaiting_confirmation', null, null),
      pendingConfirmation: { confirmationId, toolName, preview, expiresAt },
    };
  }

  /** [13]-[14] Chiude il run: nessuna tool call resta senza risposta, stato e motivo di arresto vengono registrati. */
  async finish(
    lc: LoopContext,
    status: 'completed' | 'stopped' | 'failed',
    stopReason: StopReason,
    finalText: string | null,
    extra: { errorCode?: string; errorMessageSafe?: string } = {},
  ): Promise<RunOutcome> {
    const transcript = await this.deps.store.loadMessages(lc.run.conversationId);
    for (const call of AgentLoop.unresolvedToolCalls(transcript)) {
      await this.appendToolResult(lc, call, {
        kind: 'error',
        outcome: null,
        error: { code: 'RUN_STOPPED', message: `Esecuzione interrotta (${stopReason}).`, retryable: false },
      });
    }
    if (status !== 'completed' && finalText)
      await this.deps.store.appendMessage(lc.run, 'assistant', [{ type: 'text', text: finalText }]);
    const run = await this.deps.store.finish(lc.run.id, status, stopReason, extra);
    lc.run = { ...lc.run, ...run };
    await this.deps.store.recordStep(lc.run, {
      stepKey: 'stop',
      iteration: lc.run.iterationCount,
      type: 'stop',
      status: 'completed',
      payload: { status, stop_reason: stopReason, final_text: finalText },
    });
    const outcome = this.outcomeBase(lc, status, stopReason, finalText);
    this.deps.sink.emit({
      type: 'run_finished',
      runId: lc.run.id,
      status,
      stopReason,
      finalText,
      iterations: outcome.iterations,
      inputTokens: outcome.inputTokens,
      outputTokens: outcome.outputTokens,
      costUsd: outcome.costUsd,
      durationMs: outcome.durationMs ?? 0,
    });
    return outcome;
  }

  private outcomeBase(
    lc: LoopContext,
    status: RunRow['status'],
    stopReason: StopReason | null,
    finalText: string | null,
  ): RunOutcome {
    return {
      runId: lc.run.id,
      conversationId: lc.run.conversationId,
      status,
      stopReason,
      finalText,
      pendingConfirmation: null,
      iterations: lc.run.iterationCount,
      inputTokens: lc.run.inputTokens,
      outputTokens: lc.run.outputTokens,
      costUsd: Number(lc.run.estimatedCostUsd),
      durationMs: lc.run.durationMs ?? null,
    };
  }

  private async recordError(lc: LoopContext, where: string, e: unknown) {
    await this.deps.store.recordStep(lc.run, {
      stepKey: `error:${where}:${this.deps.now()}`,
      iteration: lc.run.iterationCount,
      type: 'error',
      status: 'failed',
      payload: { where, message: e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300) },
    });
  }

  // ───────────────────────────────────────────── funzioni di supporto (pure) ─────────────────────────────────────────────

  /** Tool call dell'ULTIMO messaggio dell'assistente che non hanno ancora un risultato. */
  static unresolvedToolCalls(
    transcript: Array<NormalizedMessage>,
  ): Array<Extract<ContentBlock, { type: 'tool_call' }>> {
    let lastAssistant = -1;
    for (let i = transcript.length - 1; i >= 0; i--) {
      if (transcript[i]!.role === 'assistant') {
        lastAssistant = i;
        break;
      }
    }
    if (lastAssistant < 0) return [];
    const calls = transcript[lastAssistant]!.content.filter(
      (b): b is Extract<ContentBlock, { type: 'tool_call' }> => b.type === 'tool_call',
    );
    const answered = new Set(
      transcript
        .slice(lastAssistant + 1)
        .flatMap((m) => m.content)
        .filter((b): b is Extract<ContentBlock, { type: 'tool_result' }> => b.type === 'tool_result')
        .map((b) => b.callId),
    );
    return calls.filter((c) => !answered.has(c.id));
  }

  static countIdenticalCalls(
    transcript: Transcript,
    runId: string,
    call: { name: string; arguments: Record<string, unknown> },
  ): number {
    const key = `${call.name}:${canonicalJson(call.arguments)}`;
    return transcript
      .filter((m) => m.runId === runId && m.role === 'assistant')
      .flatMap((m) => m.content)
      .filter((b) => b.type === 'tool_call' && `${b.name}:${canonicalJson(b.arguments)}` === key).length;
  }

  /** Numero di risultati di tool in errore consecutivi alla fine del trascritto del run. */
  static trailingToolErrors(transcript: Transcript, runId: string): number {
    const results = transcript
      .filter((m) => m.runId === runId && m.role === 'tool')
      .flatMap((m) => m.content)
      .filter((b): b is Extract<ContentBlock, { type: 'tool_result' }> => b.type === 'tool_result');
    let n = 0;
    for (let i = results.length - 1; i >= 0; i--) {
      const r = results[i]!;
      // Un rifiuto dell'utente o una giacenza insufficiente sono esiti legittimi, non guasti degli strumenti.
      const benign = [
        'USER_REJECTED',
        'INSUFFICIENT_STOCK',
        'NOT_FOUND',
        'INVALID_STATE',
        'ONE_TOOL_PER_TURN',
      ].includes(r.error?.code ?? '');
      if (r.ok || benign) break;
      n++;
    }
    return n;
  }

  static textOf(content: ContentBlock[]): string {
    return content
      .filter((b): b is Extract<ContentBlock, { type: 'text' }> => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
  }

  static limitSize(data: unknown): unknown {
    const s = JSON.stringify(data);
    if (s.length <= MAX_TOOL_RESULT_CHARS) return data;
    return {
      truncated: true,
      note: 'Risultato troppo lungo: mostrata solo la parte iniziale.',
      partial: s.slice(0, MAX_TOOL_RESULT_CHARS),
    };
  }

  private static asProviderError(e: unknown): ProviderError {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
      return new ProviderError('timeout', 'Il modello non ha risposto in tempo', true);
    return new ProviderError('unknown', msg.slice(0, 200), false);
  }

  private static providerMessage(e: ProviderError): string {
    switch (e.kind) {
      case 'not_configured':
        return 'Il modello selezionato non è configurato su questo server. Scegli un altro modello nelle Impostazioni.';
      case 'auth':
        return "Il fornitore del modello ha rifiutato le credenziali. Contatta l'amministratore.";
      case 'rate_limit':
      case 'overloaded':
        return 'Il fornitore del modello è momentaneamente sovraccarico. Riprova tra poco o scegli un altro modello.';
      case 'timeout':
        return 'Il modello non ha risposto in tempo. Riprova.';
      default:
        return 'Il servizio del modello non è disponibile in questo momento. Il gestionale resta utilizzabile; riprova più tardi o cambia modello.';
    }
  }

  private static scopeLabel(scope: BudgetScope['scope']): string {
    return {
      global: 'budget mensile complessivo',
      access_code: 'budget mensile del codice demo',
      session: 'budget della sessione',
      run: 'budget della singola richiesta',
    }[scope];
  }
}
