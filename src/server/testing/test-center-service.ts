/**
 * Letture del TEST CENTER: riepiloghi per modello e per scenario, dettaglio delle esecuzioni.
 * Gli esiti sono condivisi tra le sessioni (sono evidenze del progetto, su dati sintetici delle sandbox):
 * chiunque acceda vede le stesse prove, e nessun esito esiste se non è stato eseguito davvero (C09).
 *
 * Revisioni: le statistiche usano SOLO le esecuzioni della definizione attuale di ogni scenario (stessa impronta).
 * Le esecuzioni di revisioni precedenti restano consultabili nel dettaglio, marcate come tali: nulla si cancella.
 */
import { desc, eq, sql } from 'drizzle-orm';
import type { Database } from '@/server/db/connection';
import { testExecutions } from '@/server/db/schema';
import { scenarioHash, SCENARIOS } from './scenarios';

export interface ModelKey {
  provider: string;
  modelId: string;
}

const CURRENT = new Map(SCENARIOS.map((s) => [s.id, scenarioHash(s)]));

export class TestCenterService {
  constructor(private readonly db: Database) {}

  /** Esecuzioni della definizione attuale (dati essenziali per le statistiche). */
  private async currentExecutions() {
    const rows = await this.db
      .select({
        scenarioId: testExecutions.scenarioId,
        id: testExecutions.id,
        provider: testExecutions.provider,
        modelId: testExecutions.modelId,
        status: testExecutions.status,
        durationMs: testExecutions.durationMs,
        inputTokens: testExecutions.inputTokens,
        outputTokens: testExecutions.outputTokens,
        costUsd: testExecutions.estimatedCostUsd,
        startedAt: testExecutions.startedAt,
        hash: sql<string | null>`${testExecutions.evidence}->>'definitionHash'`,
      })
      .from(testExecutions)
      .orderBy(desc(testExecutions.startedAt));
    return rows.filter((r) => r.hash && CURRENT.get(r.scenarioId) === r.hash);
  }

  /** Modelli con cui sono stati eseguiti scenari, con tasso di successo, tempi, token e costi. */
  async models() {
    const rows = await this.currentExecutions();
    const by = new Map<string, typeof rows>();
    for (const r of rows) by.set(`${r.provider}/${r.modelId}`, [...(by.get(`${r.provider}/${r.modelId}`) ?? []), r]);
    return [...by.values()].map((rs) => ({
      provider: rs[0]!.provider,
      modelId: rs[0]!.modelId,
      executions: rs.length,
      passed: rs.filter((r) => r.status === 'passed').length,
      errors: rs.filter((r) => r.status === 'error').length,
      avgDurationMs: Math.round(rs.reduce((a, r) => a + r.durationMs, 0) / rs.length),
      tokens: rs.reduce((a, r) => a + (r.inputTokens ?? 0) + (r.outputTokens ?? 0), 0),
      costUsd: rs.reduce((a, r) => a + Number(r.costUsd ?? 0), 0),
      last: rs[0]!.startedAt.toISOString(),
    }));
  }

  /** Per ogni scenario: esecuzioni, superate, ultimo esito (per il modello indicato, se c'è). */
  async scenarioStats(model?: ModelKey) {
    const rows = (await this.currentExecutions()).filter(
      (r) => !model || (r.provider === model.provider && r.modelId === model.modelId),
    );
    return SCENARIOS.map((s) => {
      const rs = rows.filter((r) => r.scenarioId === s.id);
      const l = rs[0];
      const avg = (f: (r: (typeof rs)[number]) => number) =>
        rs.length ? Math.round(rs.reduce((a, r) => a + f(r), 0) / rs.length) : null;
      return {
        id: s.id,
        revision: s.revision ?? 1,
        title: s.title,
        category: s.category,
        prompt: s.prompt,
        confirmationPolicy: s.confirmationPolicy,
        executions: rs.length,
        passed: rs.filter((r) => r.status === 'passed').length,
        avgDurationMs: avg((r) => r.durationMs),
        avgTokens: avg((r) => (r.inputTokens ?? 0) + (r.outputTokens ?? 0)),
        avgCostUsd: rs.length ? rs.reduce((a, r) => a + Number(r.costUsd ?? 0), 0) / rs.length : null,
        last: l ? { id: l.id, status: l.status, startedAt: l.startedAt.toISOString(), modelId: l.modelId } : null,
      };
    });
  }

  async executionsOf(scenarioId: string, limit = 50) {
    const rows = await this.db
      .select({
        id: testExecutions.id,
        provider: testExecutions.provider,
        modelId: testExecutions.modelId,
        status: testExecutions.status,
        assertionResults: testExecutions.assertionResults,
        toolsInvoked: testExecutions.toolsInvoked,
        finalAnswer: testExecutions.finalAnswer,
        iterations: testExecutions.iterations,
        inputTokens: testExecutions.inputTokens,
        outputTokens: testExecutions.outputTokens,
        costUsd: testExecutions.estimatedCostUsd,
        durationMs: testExecutions.durationMs,
        environment: testExecutions.environment,
        gitSha: testExecutions.gitSha,
        evidence: testExecutions.evidence,
        startedAt: testExecutions.startedAt,
      })
      .from(testExecutions)
      .where(eq(testExecutions.scenarioId, scenarioId))
      .orderBy(desc(testExecutions.startedAt))
      .limit(limit);
    const current = CURRENT.get(scenarioId);
    return rows.map((r) => {
      const ev = r.evidence as { definitionHash?: string; revision?: number };
      return {
        ...r,
        costUsd: r.costUsd == null ? null : Number(r.costUsd),
        startedAt: r.startedAt.toISOString(),
        revision: ev.revision ?? 1,
        current: Boolean(ev.definitionHash) && ev.definitionHash === current,
        /** Registrata prima che l'impronta delle revisioni venisse salvata (prima tornata della FASE 11). */
        untracked: !ev.definitionHash,
        assertionResults: r.assertionResults as Array<{
          id: string;
          description: string;
          passed: boolean;
          detail?: string;
        }>,
      };
    });
  }

  /** Copia del log salvata con l'esecuzione (per il download come evidenza). */
  async logSnapshot(executionId: string) {
    const [row] = await this.db
      .select({
        id: testExecutions.id,
        scenarioId: testExecutions.scenarioId,
        provider: testExecutions.provider,
        modelId: testExecutions.modelId,
        status: testExecutions.status,
        assertionResults: testExecutions.assertionResults,
        evidence: testExecutions.evidence,
        logSnapshot: testExecutions.logSnapshot,
        startedAt: testExecutions.startedAt,
        finishedAt: testExecutions.finishedAt,
        gitSha: testExecutions.gitSha,
        environment: testExecutions.environment,
      })
      .from(testExecutions)
      .where(eq(testExecutions.id, executionId));
    return row ?? null;
  }
}
