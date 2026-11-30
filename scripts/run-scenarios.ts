/**
 * Esegue gli scenari del Test Center da riga di comando e salva le EVIDENZE (correzione C09):
 * un file JSON per esecuzione (esito, asserzioni, copia del log) e una tabella riassuntiva generata dai dati.
 * Serve `npm run dev` (o `npm start`) attivo: l'harness parla con il server MCP via HTTP, come in produzione.
 *
 * Uso:
 *   npm run scenarios -- --provider ollama --model qwen3.5:4b
 *   npm run scenarios -- --provider ollama --model qwen3.5:4b --repeat 3 --only TS-02,TS-06
 *   npm run scenarios -- ... --out docs/evidence/fase-11 --tag tornata2
 *   npm run scenarios -- --provider ollama --model qwen3.5:4b --report    (solo la tabella finale, dal database:
 *                                                                        esecuzioni della REVISIONE ATTUALE di ogni scenario)
 */
import { createHmac } from 'node:crypto';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createDatabase } from '../src/server/db/connection';
import { McpToolGateway } from '../src/server/mcp-client/mcp-tool-gateway';
import { createProvider } from '../src/server/providers/factory';
import { resolveModelConfig } from '../src/server/providers/registry';
import { issueMcpToken } from '../src/server/security/mcp-token';
import { ScenarioRunner, type ExecutionSummary } from '../src/server/testing/scenario-runner';
import { SCENARIOS } from '../src/server/testing/scenarios';
import { TestCenterService } from '../src/server/testing/test-center-service';
import { requireEnv } from './_env';

const arg = (name: string) =>
  process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : undefined;
const providerArg = arg('provider');
const modelArg = arg('model');
const repeat = Math.max(1, Math.min(Number(arg('repeat') ?? 1), 10));
const only = arg('only')
  ?.split(',')
  .map((s) => s.trim().toUpperCase());
const outDir = arg('out') ?? 'docs/evidence/fase-11';
const tag = (arg('tag') ?? 'esecuzione').replace(/[^a-z0-9-]+/gi, '-');
const reportOnly = process.argv.includes('--report');
const mcpUrl = arg('url') ?? `${process.env.APP_BASE_URL ?? 'http://localhost:3210'}/api/mcp`;

if (!providerArg || !modelArg || providerArg === 'mock') {
  console.error('Indica --provider e --model di un modello reale (il modello simulato non produce evidenze).');
  process.exit(1);
}

const secret = requireEnv('MCP_TOKEN_SECRET');
const pepper = requireEnv('SESSION_PEPPER');
const { db, pool } = createDatabase(requireEnv('DATABASE_URL'), { max: 4 });
let gitSha: string | null = null;
try {
  gitSha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
} catch {
  /* fuori da un repository */
}
const providerEnv = {
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  OLLAMA_HOST: process.env.OLLAMA_HOST,
  OLLAMA_API_KEY: process.env.OLLAMA_API_KEY,
};
try {
  const model = await resolveModelConfig(db, providerArg, modelArg);
  const runner = new ScenarioRunner({
    db,
    tokenSecret: secret,
    hash: (v) => createHmac('sha256', pepper).update(v).digest('hex'),
    createGateway: (ctx, runId, faults) =>
      new McpToolGateway({
        url: mcpUrl,
        tokenProvider: () =>
          issueMcpToken(secret, { session: ctx, runId, scopes: ['tools:read', 'tools:write'], faults }),
      }),
    createProvider: (m) => createProvider(m, providerEnv),
    resolveModel: (p, m) => resolveModelConfig(db, p, m, { allowDisabled: true }),
    environment: 'local',
    gitSha,
  });
  const scenarios = SCENARIOS.filter((s) => !only || only.includes(s.id));
  const slug = `${model.provider}-${model.modelId}`.replace(/[^a-z0-9.-]+/gi, '-');
  const tc = new TestCenterService(db);
  type Row = {
    status: string;
    assertions: Array<{ id: string; passed: boolean }>;
    durationMs: number;
    tokens: number;
    cost: number;
  };

  /** Tabella riassuntiva GENERATA dai dati (mai scritta a mano). */
  const writeTable = (file: string, intro: string, data: Map<string, Row[]>) => {
    const lines = [
      `# Esiti degli scenari — ${model.displayName} (\`${model.provider}/${model.modelId}\`)`,
      '',
      intro,
      'Ogni esecuzione usa una sandbox nuova con i dati iniziali. Costi STIMATI dal listino in `ai_models`.',
      '',
      '| Scenario | Titolo | Superati | Tempo medio | Token medi | Costo medio | Asserzioni non superate (conteggio) |',
      '|---|---|---|---|---|---|---|',
    ];
    let all = 0;
    let ok = 0;
    for (const s of scenarios) {
      const rs = data.get(s.id) ?? [];
      if (!rs.length) {
        lines.push(`| ${s.id} | ${s.title} | — | — | — | — | non eseguito |`);
        continue;
      }
      const passed = rs.filter((x) => x.status === 'passed').length;
      all += rs.length;
      ok += passed;
      const avg = (f: (x: Row) => number) => rs.reduce((a, x) => a + f(x), 0) / rs.length;
      const misses = new Map<string, number>();
      for (const x of rs) for (const a of x.assertions) if (!a.passed) misses.set(a.id, (misses.get(a.id) ?? 0) + 1);
      const missText = [...misses].map(([k, n]) => `${k} (${n})`).join(', ') || '—';
      lines.push(
        `| ${s.id} | ${s.title} | ${passed}/${rs.length} | ${(avg((x) => x.durationMs) / 1000).toFixed(1)} s | ${Math.round(avg((x) => x.tokens))} | ${avg((x) => x.cost).toFixed(4)} $ | ${missText} |`,
      );
    }
    lines.push('', `**Totale: ${ok}/${all} esecuzioni superate (${all ? Math.round((ok / all) * 100) : 0}%).**`, '');
    writeFileSync(file, `${lines.join('\n')}\n`);
    console.log(`\nTotale: ${ok}/${all} superate · tabella: ${file}`);
  };

  if (reportOnly) {
    // Solo le esecuzioni della REVISIONE ATTUALE di ogni scenario, con questo modello.
    const data = new Map<string, Row[]>();
    for (const s of scenarios) {
      const ex = (await tc.executionsOf(s.id, 500)).filter(
        (e) => e.current && e.provider === model.provider && e.modelId === model.modelId,
      );
      data.set(
        s.id,
        ex.map((e) => ({
          status: e.status,
          assertions: e.assertionResults,
          durationMs: e.durationMs,
          tokens: (e.inputTokens ?? 0) + (e.outputTokens ?? 0),
          cost: e.costUsd ?? 0,
        })),
      );
    }
    mkdirSync(outDir, { recursive: true });
    writeTable(
      path.join(outDir, `esiti-${slug}.md`),
      `Generato da \`scripts/run-scenarios.ts --report\` il ${new Date().toISOString()} · solo le esecuzioni della **revisione attuale** di ogni scenario (le altre restano nel database e nelle cartelle delle tornate).`,
      data,
    );
  } else {
    const execDir = path.join(outDir, 'esecuzioni', tag);
    mkdirSync(execDir, { recursive: true });
    const data = new Map<string, Row[]>();
    console.log(
      `Scenari: ${scenarios.length} × ${repeat} ripetizioni · modello ${model.provider}/${model.modelId} · MCP ${mcpUrl}\n`,
    );
    for (let r = 1; r <= repeat; r++) {
      for (const s of scenarios) {
        const res: ExecutionSummary = await runner.run(s, model);
        const failed = res.assertions.filter((a) => !a.passed);
        console.log(
          `${res.status === 'passed' ? '✅' : res.status === 'failed' ? '❌' : '⚠️ '} ${s.id} (giro ${r}) ${res.status} · ${res.durationMs} ms · ${(res.inputTokens ?? 0) + (res.outputTokens ?? 0)} token` +
            (failed.length
              ? `\n     non superate: ${failed.map((a) => `${a.id} (${a.detail ?? ''})`).join('; ')}`
              : '') +
            (res.errorMessage ? `\n     errore: ${res.errorMessage}` : ''),
        );
        data.set(s.id, [
          ...(data.get(s.id) ?? []),
          {
            status: res.status,
            assertions: res.assertions,
            durationMs: res.durationMs,
            tokens: (res.inputTokens ?? 0) + (res.outputTokens ?? 0),
            cost: res.costUsd ?? 0,
          },
        ]);
        const snap = await tc.logSnapshot(res.id);
        writeFileSync(
          path.join(execDir, `${s.id}-${slug}-giro${r}-${res.id.slice(0, 8)}.json`),
          `${JSON.stringify({ format: 'ai-business-agent/test-execution@1', summary: res, ...snap }, null, 2)}\n`,
        );
      }
    }
    writeTable(
      path.join(outDir, `esiti-${slug}-${tag}.md`),
      `Generato da \`scripts/run-scenarios.ts\` il ${new Date().toISOString()} · commit \`${gitSha?.slice(0, 7) ?? 'n/d'}\` · tornata «${tag}» · ${repeat} ripetizioni per scenario.`,
      data,
    );
  }
} finally {
  await pool.end();
}
