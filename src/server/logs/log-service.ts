/**
 * SERVIZIO DEI LOG (FASE 10, requisiti H4, U14, R25): legge in sola lettura ciò che l'harness, il server MCP e il
 * sistema dei costi hanno registrato, e lo presenta per l'interfaccia, l'esportazione e il monitoraggio.
 *
 * Regole:
 *  - ogni lettura dell'operatore è filtrata per la SUA sessione (C03); le viste globali sono solo dell'amministratore;
 *  - verso il browser e nelle esportazioni i testi d'errore grezzi dei fornitori vengono tolti (publicStepPayload);
 *    nel database resta tutto, per il debug;
 *  - i costi sono STIMATI dai token e dal listino; i costi REALI arrivano dalle console (ai_cost_reconciliations).
 */
import { and, asc, desc, eq, gte, ilike, inArray, lt, sql, type SQL } from 'drizzle-orm';
import type { Database } from '@/server/db/connection';
import {
  agentConversations,
  agentRuns,
  agentSteps,
  aiCostReconciliations,
  aiUsageLedger,
  auditLogs,
  mcpToolExecutions,
  pendingConfirmations,
} from '@/server/db/schema';
import type { SessionContext } from '@/server/domain/context';
import { publicStepPayload } from '@/server/agent-api/public-payload';

export type RunFilter = 'tutti' | 'completati' | 'in-attesa' | 'fermati' | 'errori';
const RUN_FILTER_STATUS: Record<Exclude<RunFilter, 'tutti'>, Array<(typeof agentRuns.$inferSelect)['status']>> = {
  completati: ['completed'],
  'in-attesa': ['awaiting_confirmation', 'running', 'interrupted'],
  fermati: ['stopped'],
  errori: ['failed'],
};

export type McpFilter = 'tutte' | 'riuscite' | 'errori' | 'conferme';
const MCP_OK = ['success', 'idempotent_replay'] as const;
const MCP_CONFIRM = ['confirmation_required'] as const;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const num = (v: string | number | null | undefined) => (v == null ? null : Number(v));

export class LogService {
  constructor(private readonly db: Database) {}

  // ───────────────────────────────────────────── esecuzioni (run)

  async runCounts(ctx: SessionContext): Promise<Record<RunFilter, number>> {
    const rows = await this.db
      .select({ status: agentRuns.status, n: sql<number>`count(*)::int` })
      .from(agentRuns)
      .where(eq(agentRuns.sessionId, ctx.sessionId))
      .groupBy(agentRuns.status);
    const by = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
    const sum = (ss: readonly string[]) => ss.reduce((a, s) => a + (by[s] ?? 0), 0);
    return {
      tutti: rows.reduce((a, r) => a + r.n, 0),
      completati: sum(RUN_FILTER_STATUS.completati),
      'in-attesa': sum(RUN_FILTER_STATUS['in-attesa']),
      fermati: sum(RUN_FILTER_STATUS.fermati),
      errori: sum(RUN_FILTER_STATUS.errori),
    };
  }

  async listRuns(
    ctx: SessionContext,
    f: { filter?: RunFilter; model?: string; q?: string; limit?: number; offset?: number } = {},
  ) {
    const conds: SQL[] = [eq(agentRuns.sessionId, ctx.sessionId)];
    if (f.filter && f.filter !== 'tutti') conds.push(inArray(agentRuns.status, RUN_FILTER_STATUS[f.filter]));
    if (f.model) conds.push(eq(agentRuns.modelId, f.model));
    if (f.q) conds.push(ilike(agentConversations.title, `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
    const where = and(...conds);
    const limit = Math.min(f.limit ?? 25, 100);
    const rows = await this.db
      .select({
        id: agentRuns.id,
        conversationId: agentRuns.conversationId,
        title: agentConversations.title,
        status: agentRuns.status,
        stopReason: agentRuns.stopReason,
        trigger: agentRuns.trigger,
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
      .where(where)
      .orderBy(desc(agentRuns.startedAt))
      .limit(limit)
      .offset(f.offset ?? 0);
    const [count] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(agentRuns)
      .innerJoin(agentConversations, eq(agentConversations.id, agentRuns.conversationId))
      .where(where);
    const models = await this.db
      .selectDistinct({ modelId: agentRuns.modelId })
      .from(agentRuns)
      .where(eq(agentRuns.sessionId, ctx.sessionId))
      .orderBy(asc(agentRuns.modelId));
    return {
      runs: rows.map((r) => ({ ...r, costUsd: Number(r.costUsd), startedAt: r.startedAt.toISOString() })),
      total: count?.n ?? 0,
      models: models.map((m) => m.modelId),
    };
  }

  /**
   * Tutto ciò che riguarda un run: dati del run, passi (filtrati), chiamate MCP, consumi del ledger, conferme.
   * `includeInternal` (solo amministratore) aggiunge il messaggio d'errore interno salvato.
   */
  async runDetail(ctx: SessionContext, runId: string, opts: { includeInternal?: boolean } = {}) {
    const [run] = await this.db
      .select({ run: agentRuns, title: agentConversations.title })
      .from(agentRuns)
      .innerJoin(agentConversations, eq(agentConversations.id, agentRuns.conversationId))
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.sessionId, ctx.sessionId)));
    if (!run) return null;
    const r = run.run;
    const [steps, tools, usage, confirmations] = await Promise.all([
      this.db
        .select()
        .from(agentSteps)
        .where(and(eq(agentSteps.runId, r.id), eq(agentSteps.sessionId, ctx.sessionId)))
        .orderBy(asc(agentSteps.seq)),
      this.db
        .select()
        .from(mcpToolExecutions)
        .where(and(eq(mcpToolExecutions.runId, r.id), eq(mcpToolExecutions.sessionId, ctx.sessionId)))
        .orderBy(asc(mcpToolExecutions.createdAt)),
      this.db
        .select()
        .from(aiUsageLedger)
        .where(and(eq(aiUsageLedger.runId, r.id), eq(aiUsageLedger.sessionId, ctx.sessionId)))
        .orderBy(asc(aiUsageLedger.occurredAt)),
      this.db
        .select({
          id: pendingConfirmations.id,
          toolName: pendingConfirmations.toolName,
          status: pendingConfirmations.status,
          createdAt: pendingConfirmations.createdAt,
          expiresAt: pendingConfirmations.expiresAt,
          decidedAt: pendingConfirmations.decidedAt,
          consumedAt: pendingConfirmations.consumedAt,
          invalidatedReason: pendingConfirmations.invalidatedReason,
          preview: pendingConfirmations.preview,
        })
        .from(pendingConfirmations)
        .where(and(eq(pendingConfirmations.runId, r.id), eq(pendingConfirmations.sessionId, ctx.sessionId)))
        .orderBy(asc(pendingConfirmations.createdAt)),
    ]);
    return {
      run: {
        id: r.id,
        conversationId: r.conversationId,
        title: run.title,
        trigger: r.trigger,
        provider: r.provider,
        modelId: r.modelId,
        promptVersion: r.promptVersion,
        status: r.status,
        stopReason: r.stopReason,
        iterations: r.iterationCount,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        cacheReadTokens: r.cacheReadTokens,
        costUsd: Number(r.estimatedCostUsd),
        usageCompleteness: r.usageCompleteness,
        writesProposed: r.writesProposed,
        limits: r.limits,
        startedAt: r.startedAt.toISOString(),
        finishedAt: iso(r.finishedAt),
        durationMs: r.durationMs,
        errorCode: r.errorCode,
        ...(opts.includeInternal ? { errorMessageInternal: r.errorMessageSafe } : {}),
      },
      steps: steps.map((s) => ({
        seq: s.seq,
        stepKey: s.stepKey,
        iteration: s.iteration,
        type: s.type,
        status: s.status,
        durationMs: s.durationMs,
        at: s.createdAt.toISOString(),
        completedAt: iso(s.completedAt),
        payload: publicStepPayload(s.type, s.payload as Record<string, unknown>),
      })),
      toolCalls: tools.map((t) => ({
        id: t.id,
        at: t.createdAt.toISOString(),
        correlationId: t.correlationId,
        tool: t.toolName,
        access: t.access,
        mode: t.mode,
        arguments: t.arguments,
        argumentsHash: t.argumentsHash,
        outcome: t.outcome,
        errorCode: t.errorCode,
        confirmationId: t.confirmationId,
        durationMs: t.durationMs,
      })),
      usage: usage.map((u) => ({
        at: u.occurredAt.toISOString(),
        stepKey: u.stepKey,
        provider: u.provider,
        modelId: u.modelId,
        callStatus: u.callStatus,
        inputTokens: u.inputTokens,
        outputTokens: u.outputTokens,
        cacheReadTokens: u.cacheReadTokens,
        usageSource: u.usageSource,
        estimatedCostUsd: num(u.estimatedCostUsd),
        latencyMs: u.latencyMs,
      })),
      confirmations: confirmations.map((c) => ({
        ...c,
        createdAt: c.createdAt.toISOString(),
        expiresAt: c.expiresAt.toISOString(),
        decidedAt: iso(c.decidedAt),
        consumedAt: iso(c.consumedAt),
      })),
    };
  }

  /** Esportazione di un run come documento JSON autodescritto (evidenze dell'elaborato, correzione C09). */
  async exportRun(ctx: SessionContext, runId: string) {
    const detail = await this.runDetail(ctx, runId);
    if (!detail) return null;
    const transcript = await this.db.execute<{
      seq: number;
      role: string;
      content: unknown;
      run_id: string | null;
    }>(sql`
      SELECT seq, role, content, run_id FROM agent_messages
      WHERE session_id = ${ctx.sessionId} AND conversation_id = ${detail.run.conversationId}
      ORDER BY seq`);
    return {
      format: 'ai-business-agent/run-export@1',
      exported_at: new Date().toISOString(),
      notice:
        'Dati di una sessione demo con dati sintetici (NovaDesk S.r.l. è fittizia). Costi STIMATI dai token e dal listino in ai_models.',
      ...detail,
      // Il trascritto della conversazione del run (blocchi normalizzati; i blocchi opachi del fornitore esclusi).
      transcript: transcript.rows.map((m) => ({
        seq: m.seq,
        role: m.role,
        runId: m.run_id,
        content: (m.content as Array<{ type: string }>).filter((b) => b.type !== 'provider_opaque'),
      })),
    };
  }

  // ───────────────────────────────────────────── chiamate MCP

  async mcpCounts(ctx: SessionContext): Promise<Record<McpFilter, number>> {
    const rows = await this.db
      .select({ outcome: mcpToolExecutions.outcome, n: sql<number>`count(*)::int` })
      .from(mcpToolExecutions)
      .where(eq(mcpToolExecutions.sessionId, ctx.sessionId))
      .groupBy(mcpToolExecutions.outcome);
    const total = rows.reduce((a, r) => a + r.n, 0);
    const ok = rows.filter((r) => (MCP_OK as readonly string[]).includes(r.outcome)).reduce((a, r) => a + r.n, 0);
    const conf = rows
      .filter((r) => (MCP_CONFIRM as readonly string[]).includes(r.outcome))
      .reduce((a, r) => a + r.n, 0);
    return { tutte: total, riuscite: ok, conferme: conf, errori: total - ok - conf };
  }

  async listMcpCalls(
    ctx: SessionContext,
    f: { filter?: McpFilter; tool?: string; limit?: number; offset?: number } = {},
  ) {
    const conds: SQL[] = [eq(mcpToolExecutions.sessionId, ctx.sessionId)];
    if (f.filter === 'riuscite') conds.push(inArray(mcpToolExecutions.outcome, [...MCP_OK]));
    if (f.filter === 'conferme') conds.push(inArray(mcpToolExecutions.outcome, [...MCP_CONFIRM]));
    if (f.filter === 'errori')
      conds.push(sql`${mcpToolExecutions.outcome} NOT IN ('success', 'idempotent_replay', 'confirmation_required')`);
    if (f.tool) conds.push(eq(mcpToolExecutions.toolName, f.tool));
    const where = and(...conds);
    const rows = await this.db
      .select({
        id: mcpToolExecutions.id,
        at: mcpToolExecutions.createdAt,
        runId: mcpToolExecutions.runId,
        tool: mcpToolExecutions.toolName,
        access: mcpToolExecutions.access,
        mode: mcpToolExecutions.mode,
        outcome: mcpToolExecutions.outcome,
        errorCode: mcpToolExecutions.errorCode,
        durationMs: mcpToolExecutions.durationMs,
        arguments: mcpToolExecutions.arguments,
      })
      .from(mcpToolExecutions)
      .where(where)
      .orderBy(desc(mcpToolExecutions.createdAt))
      .limit(Math.min(f.limit ?? 50, 200))
      .offset(f.offset ?? 0);
    const [count] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(mcpToolExecutions)
      .where(where);
    return { calls: rows.map((r) => ({ ...r, at: r.at.toISOString() })), total: count?.n ?? 0 };
  }

  // ───────────────────────────────────────────── consumi AI

  /**
   * Consumi dal ledger (che sopravvive alla cancellazione delle sessioni, C01).
   * scope 'session' → solo la sessione corrente; 'global' (solo admin) → tutto il periodo indicato.
   */
  async usageSummary(ctx: SessionContext, opts: { scope: 'session' | 'global'; since: Date }) {
    const conds: SQL[] = [gte(aiUsageLedger.occurredAt, opts.since)];
    if (opts.scope === 'session') conds.push(eq(aiUsageLedger.sessionId, ctx.sessionId));
    const where = and(...conds);
    const byModel = await this.db
      .select({
        provider: aiUsageLedger.provider,
        modelId: aiUsageLedger.modelId,
        calls: sql<number>`count(*)::int`,
        errors: sql<number>`count(*) filter (where ${aiUsageLedger.callStatus} <> 'success')::int`,
        inputTokens: sql<number>`coalesce(sum(${aiUsageLedger.inputTokens}), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(${aiUsageLedger.outputTokens}), 0)::int`,
        missingUsage: sql<number>`count(*) filter (where ${aiUsageLedger.usageSource} = 'unavailable')::int`,
        costUsd: sql<string>`coalesce(sum(${aiUsageLedger.estimatedCostUsd}), 0)::text`,
        avgLatencyMs: sql<number>`coalesce(round(avg(${aiUsageLedger.latencyMs})), 0)::int`,
      })
      .from(aiUsageLedger)
      .where(where)
      .groupBy(aiUsageLedger.provider, aiUsageLedger.modelId)
      .orderBy(asc(aiUsageLedger.provider), asc(aiUsageLedger.modelId));
    const byDay = await this.db
      .select({
        day: sql<string>`to_char((${aiUsageLedger.occurredAt} AT TIME ZONE 'Europe/Rome')::date, 'YYYY-MM-DD')`,
        calls: sql<number>`count(*)::int`,
        tokens: sql<number>`coalesce(sum(${aiUsageLedger.inputTokens}), 0)::int + coalesce(sum(${aiUsageLedger.outputTokens}), 0)::int`,
        costUsd: sql<string>`coalesce(sum(${aiUsageLedger.estimatedCostUsd}), 0)::text`,
      })
      .from(aiUsageLedger)
      .where(where)
      .groupBy(sql`1`)
      .orderBy(sql`1`);
    const models = byModel.map((m) => ({ ...m, costUsd: Number(m.costUsd) }));
    return {
      scope: opts.scope,
      since: opts.since.toISOString(),
      totals: {
        calls: models.reduce((a, m) => a + m.calls, 0),
        errors: models.reduce((a, m) => a + m.errors, 0),
        inputTokens: models.reduce((a, m) => a + m.inputTokens, 0),
        outputTokens: models.reduce((a, m) => a + m.outputTokens, 0),
        missingUsage: models.reduce((a, m) => a + m.missingUsage, 0),
        costUsd: models.reduce((a, m) => a + m.costUsd, 0),
      },
      byModel: models,
      byDay: byDay.map((d) => ({ ...d, costUsd: Number(d.costUsd) })),
    };
  }

  /** Costi reali registrati dall'amministratore e confronto con la stima per fornitore e mese. */
  async reconciliations() {
    const real = await this.db
      .select()
      .from(aiCostReconciliations)
      .orderBy(desc(aiCostReconciliations.period), asc(aiCostReconciliations.provider));
    const estimated = await this.db
      .select({
        provider: aiUsageLedger.provider,
        period: sql<string>`to_char(${aiUsageLedger.occurredAt} AT TIME ZONE 'UTC', 'YYYY-MM')`,
        costUsd: sql<string>`coalesce(sum(${aiUsageLedger.estimatedCostUsd}), 0)::text`,
      })
      .from(aiUsageLedger)
      .groupBy(aiUsageLedger.provider, sql`2`);
    const est = new Map(estimated.map((e) => [`${e.provider}/${e.period}`, Number(e.costUsd)]));
    return real.map((r) => ({
      id: r.id,
      provider: r.provider,
      period: r.period,
      realCostUsd: Number(r.realCostUsd),
      estimatedCostUsd: est.get(`${r.provider}/${r.period}`) ?? 0,
      source: r.source,
      evidencePath: r.evidencePath,
      note: r.note,
      recordedAt: r.recordedAt.toISOString(),
    }));
  }

  // ───────────────────────────────────────────── audit (solo amministratore)

  async listAudit(f: { action?: string; limit?: number; before?: number } = {}) {
    const conds: SQL[] = [];
    if (f.action) conds.push(ilike(auditLogs.action, `${f.action.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
    if (f.before) conds.push(lt(auditLogs.id, f.before));
    const rows = await this.db
      .select()
      .from(auditLogs)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(auditLogs.id))
      .limit(Math.min(f.limit ?? 100, 500));
    return rows.map((a) => ({
      id: a.id,
      at: a.occurredAt.toISOString(),
      actorType: a.actorType,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      sessionId: a.sessionId,
      metadata: a.metadata,
    }));
  }
}
