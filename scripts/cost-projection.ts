/**
 * Stima dei costi di esercizio per l'elaborato (D7, FASE 15), GENERATA dai dati (correzione C09).
 *
 * Parte dai token REALI misurati negli scenari del Test Center con il modello locale (revisione attuale di ogni
 * scenario) e li moltiplica per il listino dei modelli cloud salvato in `ai_models`.
 * Limite dichiarato nel file prodotto: i token sono contati con il tokenizzatore di Qwen; un altro modello conta
 * in modo un po' diverso e può fare più o meno iterazioni. È una STIMA, non un consumo misurato.
 *
 * Uso: npm run costs:projection   (scrive docs/evidence/fase-15/stima-costi.md)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createDatabase } from '../src/server/db/connection';
import { aiModels } from '../src/server/db/schema';
import { CostEstimator } from '../src/server/harness/cost-estimator';
import type { ModelPricing } from '../src/server/providers/model-config';
import { SCENARIOS } from '../src/server/testing/scenarios';
import { TestCenterService } from '../src/server/testing/test-center-service';
import { requireEnv } from './_env';

const SOURCE = { provider: 'ollama', modelId: 'qwen3.5:4b' };
const OUT = process.env.COSTS_OUT ?? 'docs/evidence/fase-15/stima-costi.md';
// Ipotesi d'uso per la proiezione mensile (dichiarata nel file): una piccola impresa, giorni lavorativi.
const REQUESTS_PER_DAY = [50, 200];
const WORKING_DAYS = 22;

const usd = (n: number, digits = 4) => `${n.toFixed(digits)} $`;

const { db, pool } = createDatabase(requireEnv('DATABASE_URL'), { max: 2 });
try {
  const tc = new TestCenterService(db);
  const models = (await db.select().from(aiModels)).filter((m) => m.provider !== 'mock' && m.provider !== 'ollama');

  type Avg = { id: string; title: string; runs: number; input: number; output: number };
  const avgs: Avg[] = [];
  for (const s of SCENARIOS) {
    const ex = (await tc.executionsOf(s.id, 500)).filter(
      (e) =>
        e.current &&
        e.provider === SOURCE.provider &&
        e.modelId === SOURCE.modelId &&
        e.inputTokens !== null &&
        e.outputTokens !== null,
    );
    if (!ex.length) continue;
    const mean = (f: (x: (typeof ex)[number]) => number) => ex.reduce((a, x) => a + f(x), 0) / ex.length;
    avgs.push({
      id: s.id,
      title: s.title,
      runs: ex.length,
      input: Math.round(mean((x) => x.inputTokens!)),
      output: Math.round(mean((x) => x.outputTokens!)),
    });
  }

  /** Costo di un'esecuzione con il prezzo A PAGAMENTO del modello (anche se ha un piano gratuito). */
  const cost = (pricing: ModelPricing, input: number, output: number) =>
    CostEstimator.actual(
      { ...pricing, free: false },
      { inputTokens: input, outputTokens: output, cacheReadTokens: null, cacheWriteTokens: null, source: 'estimated' },
    ) ?? 0;

  const lines: string[] = [
    '# Stima dei costi di esercizio per scenario',
    '',
    `Generato da \`scripts/cost-projection.ts\` il ${new Date().toISOString()}.`,
    '',
    `**Origine dei token:** media delle esecuzioni REALI della revisione attuale di ogni scenario con \`${SOURCE.provider}/${SOURCE.modelId}\` (Test Center, FASE 11). Ogni esecuzione somma tutte le chiamate al modello del ciclo (più iterazioni = più token d'ingresso).`,
    '',
    '**Prezzi:** listino in `ai_models` (USD per milione di token, verificato il giorno indicato), **tariffa a pagamento** anche per i modelli che hanno un piano gratuito. Nessuna cache considerata: è il caso peggiore.',
    '',
    '> **È una stima, non un consumo misurato.** I token sono contati dal tokenizzatore di Qwen: Claude, GPT e Gemini contano in modo diverso e possono fare un numero diverso di iterazioni. Il consumo reale con Claude Haiku 5.5 si misura quando sarà disponibile la chiave Anthropic.',
    '',
    '## Listino usato',
    '',
    '| Modello | Ruolo | Ingresso $/Mtok | Uscita $/Mtok | Piano gratuito | Verificato il |',
    '|---|---|---|---|---|---|',
    ...models.map((m) => {
      const p = m.pricing as ModelPricing;
      return `| ${m.provider}/${m.modelId} | ${m.tier} | ${p.input} | ${p.output} | ${p.free ? 'sì' : 'no'} | ${m.pricingVerifiedAt ?? '—'} |`;
    }),
    '',
    '## Costo stimato per esecuzione',
    '',
    `| Scenario | Titolo | Esecuzioni | Token in | Token out | ${models.map((m) => m.modelId).join(' | ')} |`,
    `|---|---|---|---|---|${models.map(() => '---').join('|')}|`,
  ];
  for (const a of avgs) {
    lines.push(
      `| ${a.id} | ${a.title} | ${a.runs} | ${a.input} | ${a.output} | ${models
        .map((m) => usd(cost(m.pricing as ModelPricing, a.input, a.output)))
        .join(' | ')} |`,
    );
  }
  const avgIn = avgs.reduce((x, a) => x + a.input, 0) / avgs.length;
  const avgOut = avgs.reduce((x, a) => x + a.output, 0) / avgs.length;
  lines.push(
    `| **Media** | ${avgs.length} scenari | ${avgs.reduce((x, a) => x + a.runs, 0)} | ${Math.round(avgIn)} | ${Math.round(avgOut)} | ${models
      .map((m) => `**${usd(cost(m.pricing as ModelPricing, avgIn, avgOut))}**`)
      .join(' | ')} |`,
    '',
    '## Proiezione mensile',
    '',
    `Ipotesi: una richiesta "media" (media dei ${avgs.length} scenari), ${WORKING_DAYS} giorni lavorativi al mese.`,
    '',
    `| Richieste al giorno | Richieste al mese | ${models.map((m) => m.modelId).join(' | ')} |`,
    `|---|---|${models.map(() => '---').join('|')}|`,
  );
  for (const perDay of REQUESTS_PER_DAY) {
    const n = perDay * WORKING_DAYS;
    lines.push(
      `| ${perDay} | ${n} | ${models.map((m) => usd(cost(m.pricing as ModelPricing, avgIn, avgOut) * n, 2)).join(' | ')} |`,
    );
  }
  lines.push(
    '',
    "Il modello locale (`ollama/qwen3.5:4b`) ha costo per token 0: il costo è l'hardware e l'elettricità del computer che lo esegue.",
    '',
  );
  mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
  writeFileSync(OUT, `${lines.join('\n')}`);
  console.log(`✅ ${OUT}: ${avgs.length} scenari, ${models.length} modelli`);
} finally {
  await pool.end();
}
