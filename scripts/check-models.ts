/**
 * Verifica la disponibilità di tutti i modelli del catalogo `ai_models` (correzione C06) interrogando le API
 * "models" dei fornitori, e salva l'esito nel database. Uso: npm run models:check
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createDatabase } from '../src/server/db/connection';
import { aiModels } from '../src/server/db/schema';
import { checkAndRecord } from '../src/server/providers/availability';
import { requireEnv } from './_env';

const { db, pool } = createDatabase(requireEnv('DATABASE_URL'), { max: 2 });
const env = {
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || undefined,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || undefined,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
  OLLAMA_HOST: process.env.OLLAMA_HOST || undefined,
  OLLAMA_API_KEY: process.env.OLLAMA_API_KEY || undefined,
};
try {
  const models = await db
    .select({ provider: aiModels.provider, modelId: aiModels.modelId, enabled: aiModels.enabled })
    .from(aiModels);
  const results = [];
  for (const m of models) {
    const r = await checkAndRecord(db, m, env);
    results.push({ ...m, ...r });
    console.log(`${m.provider.padEnd(9)} ${m.modelId.padEnd(24)} ${r.status.padEnd(11)} ${r.detail}`);
  }
  // Cartella di lavoro ignorata da git (FASE 14): per un'evidenza di fase, SMOKE_DIR=docs/evidence/fase-XX.
  const dir = process.env.SMOKE_DIR ?? '.playwright/smoke';
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    `${dir}/models-check.json`,
    JSON.stringify({ checked_at: new Date().toISOString(), results }, null, 2),
  );
} finally {
  await pool.end();
}
