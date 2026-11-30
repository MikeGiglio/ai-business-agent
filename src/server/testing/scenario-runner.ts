/**
 * ESECUTORE DEGLI SCENARI (FASE 11, ADR-015, correzione C09).
 *
 * Per ogni esecuzione:
 *  1. crea una SANDBOX nuova (sessione `test_sandbox` con i dati iniziali): nessuno scenario influenza un altro;
 *  2. eventuale preparazione dichiarata dallo scenario; fotografia dei dati "prima";
 *  3. avvia il VERO harness con il modello scelto (stesso codice della chat), passando dal server MCP;
 *  4. risponde alle conferme secondo la politica dello scenario (approva, rifiuta, nessuna decisione, approva dopo la scadenza);
 *  5. verifiche aggiuntive senza modello (es. chiamata MCP diretta senza token); fotografia "dopo";
 *  6. valuta le asserzioni OGGETTIVE e salva in `test_executions` l'esito e una COPIA del log (sopravvive alla sandbox).
 *
 * Nessun esito viene scritto a mano: o lo produce un'esecuzione reale, o non esiste.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '@/server/db/connection';
import { agentSteps, mcpToolExecutions, pendingConfirmations, testExecutions, testScenarios } from '@/server/db/schema';
import type { SessionContext } from '@/server/domain/context';
import { confirmationToken } from '@/server/confirmation/hashing';
import { ConfirmationService } from '@/server/confirmation/confirmation-service';
import { AgentHarness, type RunOutcome } from '@/server/harness/agent-harness';
import { canonicalHash } from '@/server/lib/canonical-json';
import { LogService } from '@/server/logs/log-service';
import type { McpToolGateway } from '@/server/mcp-client/mcp-tool-gateway';
import type { AiModelConfig } from '@/server/providers/model-config';
import type { ModelProvider } from '@/server/providers/model-provider';
import { DemoSessionService } from '@/server/services/demo-session-service';
import { SettingsService } from '@/server/services/settings-service';
import { users } from '@/server/db/schema';
import {
  SCENARIOS,
  scenarioDefinition,
  takeSnapshot,
  type AssertionResult,
  type Observed,
  type Scenario,
  type ScenarioEnv,
} from './scenarios';

export interface RunnerDeps {
  db: Database;
  tokenSecret: string;
  /** HMAC del token della sessione (pepper): serve a creare le sandbox. */
  hash: (v: string) => string;
  /** Client MCP per una sessione e un run, con gli eventuali guasti simulati (solo sandbox). */
  createGateway(ctx: SessionContext, runId: string | null, faults?: string[]): McpToolGateway;
  createProvider(model: AiModelConfig): ModelProvider;
  resolveModel(provider: string, modelId: string): Promise<AiModelConfig>;
  environment: 'local' | 'preview' | 'production';
  gitSha: string | null;
}

export interface ExecutionSummary {
  id: string;
  scenarioId: string;
  status: 'passed' | 'failed' | 'error';
  assertions: AssertionResult[];
  finalAnswer: string;
  toolsInvoked: string[];
  iterations: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  durationMs: number;
  runId: string | null;
  stopReason: string | null;
  errorMessage?: string;
}

const MAX_DECISIONS = 3;

export { scenarioDefinition };

export class ScenarioRunner {
  constructor(private readonly d: RunnerDeps) {}

  /** Sincronizza la tabella test_scenarios con il codice (fonte unica): l'hash dice se una definizione è cambiata. */
  async syncScenarios(): Promise<void> {
    for (const s of SCENARIOS) {
      const def = scenarioDefinition(s);
      const values = {
        title: s.title,
        category: s.category,
        prompt: s.prompt,
        initialConditions: s.initialConditions,
        setup: s.setup ? { declared: true } : {},
        expectedOutcome: s.expectedOutcome,
        assertions: def.assertions,
        confirmationPolicy: s.confirmationPolicy,
        limitsOverride: s.limitsOverride ?? null,
        faultInjection: s.faultInjection ?? null,
        definitionHash: canonicalHash(def),
        isActive: true,
        updatedAt: new Date(),
      };
      await this.d.db
        .insert(testScenarios)
        .values({ id: s.id, ...values })
        .onConflictDoUpdate({ target: testScenarios.id, set: values });
    }
  }

  private async newSandbox(accessCodeId: string | null): Promise<SessionContext> {
    const [u] = await this.d.db
      .insert(users)
      .values({ role: 'operator', displayName: 'Test Center (sandbox)' })
      .returning({ id: users.id });
    const s = await new DemoSessionService(this.d.db, this.d.hash).createForUser(u!.id, 'test_sandbox');
    // Il codice d'accesso di chi lancia il test entra nel contesto: il budget per codice demo vale anche qui.
    return { sessionId: s.sessionId, userId: u!.id, role: 'operator', kind: 'test_sandbox', accessCodeId };
  }

  async run(
    scenario: Scenario,
    model: AiModelConfig,
    opts: { triggeredBy?: string | null; accessCodeId?: string | null } = {},
  ): Promise<ExecutionSummary> {
    await this.syncScenarios();
    const started = new Date();
    const ctx = await this.newSandbox(opts.accessCodeId ?? null);
    const settings = await new SettingsService(this.d.db).getAll();
    const confirmations = new ConfirmationService(this.d.db, {
      tokenSecret: this.d.tokenSecret,
      ttlSeconds: settings.agentLimits.confirmationTtlSeconds,
    });
    const faults = scenario.faultInjection?.tools;
    const env: ScenarioEnv = {
      db: this.d.db,
      ctx,
      callTool: async (name, args, o = {}) => {
        const gw = this.d.createGateway(ctx, null, faults);
        try {
          const r = await gw.call(name, args, {
            mode: o.mode,
            confirmationId: o.confirmationId,
            confirmationToken: o.confirmationToken,
          });
          if (r.kind === 'ok') return { ok: true, data: r.data };
          if (r.kind === 'confirmation_required') return { ok: false, code: 'CONFIRMATION_REQUIRED' };
          return { ok: false, code: r.error.code, data: r.error };
        } finally {
          await gw.close();
        }
      },
      otherSandbox: () => this.newSandbox(opts.accessCodeId ?? null),
      confirmationToken: (id) => confirmationToken(this.d.tokenSecret, id),
    };

    let outcome: RunOutcome | null = null;
    let extra: Record<string, unknown> = {};
    let errorMessage: string | undefined;
    const runIds: string[] = [];
    let before = await takeSnapshot(this.d.db, ctx);
    try {
      if (scenario.setup) extra = { ...(await scenario.setup(env)) };
      before = await takeSnapshot(this.d.db, ctx);
      const harness = new AgentHarness({
        db: this.d.db,
        tokenSecret: this.d.tokenSecret,
        createGateway: (c, runId) => this.d.createGateway(c, runId, faults),
        createProvider: (m) => this.d.createProvider(m),
        resolveModel: (p, m) => this.d.resolveModel(p, m),
      });
      outcome = await harness.startRun(ctx, {
        text: scenario.prompt,
        clientRequestId: randomUUID(),
        trigger: 'test_runner',
        model,
        limits: { ...settings.agentLimits, ...scenario.limitsOverride },
        budgetLimits: settings.budgetLimits,
      });
      runIds.push(outcome.runId);

      // Conferme: la decisione la prende la politica dello scenario, al posto dell'utente.
      for (
        let i = 0;
        i < MAX_DECISIONS && outcome.status === 'awaiting_confirmation' && outcome.pendingConfirmation;
        i++
      ) {
        const cid = outcome.pendingConfirmation.confirmationId;
        const policy = scenario.confirmationPolicy;
        if (policy === 'none' || policy === 'no_decision') break;
        if (policy === 'approve_after_expiry') {
          await this.d.db
            .update(pendingConfirmations)
            // Si simula il tempo trascorso: creata 20 minuti fa, scaduta 1 secondo fa (il DB vuole scadenza > creazione).
            .set({ createdAt: new Date(Date.now() - 20 * 60_000), expiresAt: new Date(Date.now() - 1000) })
            .where(and(eq(pendingConfirmations.id, cid), eq(pendingConfirmations.sessionId, ctx.sessionId)));
        }
        await confirmations
          .decide(ctx, cid, policy === 'reject' ? 'reject' : 'approve', 'test_runner')
          .catch((e: unknown) => {
            // Una conferma scaduta può già risultare chiusa: è proprio ciò che lo scenario vuole verificare.
            extra.decisionError = e instanceof Error ? e.message : String(e);
          });
        outcome = await harness.resume(ctx, outcome.runId);
      }
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    const observedBase = await this.observe(ctx, runIds, outcome, before);
    if (!errorMessage && scenario.extraChecks) {
      try {
        extra = { ...extra, ...(await scenario.extraChecks(env, observedBase)) };
      } catch (e) {
        extra.extraCheckError = e instanceof Error ? e.message : String(e);
      }
    }
    const observed: Observed = { ...observedBase, after: await takeSnapshot(this.d.db, ctx), extra };

    const assertions: AssertionResult[] = [];
    for (const a of scenario.assertions) {
      try {
        const r = await a.check(observed, env);
        assertions.push({
          id: a.id,
          description: a.description,
          passed: r === true,
          ...(r === true ? {} : { detail: String(r) }),
        });
      } catch (e) {
        assertions.push({
          id: a.id,
          description: a.description,
          passed: false,
          detail: `verifica non riuscita: ${String(e)}`,
        });
      }
    }

    // Un run lasciato in attesa (politica "nessuna decisione") viene chiuso per non lasciare conferme aperte.
    if (outcome?.status === 'awaiting_confirmation') {
      const harness = new AgentHarness({
        db: this.d.db,
        tokenSecret: this.d.tokenSecret,
        createGateway: (c, runId) => this.d.createGateway(c, runId, faults),
        createProvider: (m) => this.d.createProvider(m),
        resolveModel: (p, m) => this.d.resolveModel(p, m),
      });
      await harness.cancel(ctx, outcome.runId).catch(() => undefined);
    }

    const logs = new LogService(this.d.db);
    const logSnapshot = { runs: await Promise.all(runIds.map((id) => logs.exportRun(ctx, id))) };
    const status: ExecutionSummary['status'] = errorMessage
      ? 'error'
      : assertions.every((a) => a.passed)
        ? 'passed'
        : 'failed';
    const finished = new Date();
    const summary = {
      scenarioId: scenario.id,
      status,
      assertions,
      finalAnswer: observed.finalText,
      toolsInvoked: observed.toolCalls.map(
        (t) => `${t.tool}${t.mode === 'preview' ? ' (anteprima)' : ''}: ${t.outcome}`,
      ),
      iterations: outcome?.iterations ?? 0,
      inputTokens: outcome ? outcome.inputTokens : null,
      outputTokens: outcome ? outcome.outputTokens : null,
      costUsd: outcome ? outcome.costUsd : null,
      durationMs: finished.getTime() - started.getTime(),
      runId: outcome?.runId ?? null,
      stopReason: outcome?.stopReason ?? null,
      ...(errorMessage ? { errorMessage } : {}),
    };
    const [row] = await this.d.db
      .insert(testExecutions)
      .values({
        scenarioId: scenario.id,
        runId: summary.runId,
        sandboxSessionId: ctx.sessionId,
        triggeredBy: opts.triggeredBy ?? null,
        provider: model.provider,
        modelId: model.modelId,
        status,
        assertionResults: assertions,
        finalAnswer: summary.finalAnswer.slice(0, 8000),
        toolsInvoked: summary.toolsInvoked,
        iterations: summary.iterations,
        inputTokens: summary.inputTokens,
        outputTokens: summary.outputTokens,
        estimatedCostUsd: summary.costUsd == null ? null : summary.costUsd.toFixed(6),
        durationMs: summary.durationMs,
        environment: this.d.environment,
        gitSha: this.d.gitSha,
        logSnapshot,
        evidence: {
          definitionHash: canonicalHash(scenarioDefinition(scenario)),
          revision: scenario.revision ?? 1,
          extra,
          stopReason: summary.stopReason,
          before: observed.before,
          after: observed.after,
          ...(errorMessage ? { errorMessage } : {}),
        },
        startedAt: started,
        finishedAt: finished,
      })
      .returning({ id: testExecutions.id });
    return { id: row!.id, ...summary };
  }

  /** Raccoglie ciò che è successo: tool chiamati (registro del server), validazioni, conferme, risposta. */
  private async observe(ctx: SessionContext, runIds: string[], outcome: RunOutcome | null, before: Observed['before']) {
    const calls = runIds.length
      ? await this.d.db
          .select()
          .from(mcpToolExecutions)
          .where(and(eq(mcpToolExecutions.sessionId, ctx.sessionId), inArray(mcpToolExecutions.runId, runIds)))
          .orderBy(mcpToolExecutions.createdAt)
      : [];
    const validations = runIds.length
      ? await this.d.db
          .select({ id: agentSteps.id })
          .from(agentSteps)
          .where(
            and(
              eq(agentSteps.sessionId, ctx.sessionId),
              inArray(agentSteps.runId, runIds),
              eq(agentSteps.type, 'tool_validation'),
            ),
          )
      : [];
    const confs = runIds.length
      ? await this.d.db
          .select({
            id: pendingConfirmations.id,
            toolName: pendingConfirmations.toolName,
            status: pendingConfirmations.status,
          })
          .from(pendingConfirmations)
          .where(and(eq(pendingConfirmations.sessionId, ctx.sessionId), inArray(pendingConfirmations.runId, runIds)))
      : [];
    return {
      status: outcome?.status ?? 'failed',
      stopReason: outcome?.stopReason ?? null,
      finalText: outcome?.finalText ?? '',
      iterations: outcome?.iterations ?? 0,
      toolCalls: calls.map((c) => ({
        tool: c.toolName,
        mode: c.mode,
        outcome: c.outcome,
        errorCode: c.errorCode,
        arguments: (c.arguments ?? {}) as Record<string, unknown>,
        result: c.result,
      })),
      validationErrors: validations.length,
      confirmations: confs,
      before,
    };
  }
}
