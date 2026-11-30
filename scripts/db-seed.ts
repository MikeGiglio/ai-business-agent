/**
 * Inserisce le anagrafiche condivise (categorie, prodotti, clienti), il catalogo dei modelli AI e le impostazioni.
 * Idempotente: si può rieseguire senza duplicare nulla. I dati delle sessioni demo si creano all'apertura di ogni sessione.
 * Uso: npm run db:seed   |   npm run db:seed -- --test
 */
import { createDatabase } from '../src/server/db/connection';
import { seedSharedData } from '../src/server/db/seed/shared';
import { requireEnv } from './_env';

const isTest = process.argv.includes('--test');
const url = isTest ? requireEnv('TEST_DATABASE_URL') : requireEnv('DATABASE_URL');
const { db, pool } = createDatabase(url, { max: 1 });
try {
  const budget = Number(process.env.AI_MONTHLY_BUDGET_USD ?? '10');
  const result = await seedSharedData(db, { globalMonthlyBudgetUsd: Number.isFinite(budget) ? budget : 10 });
  console.log('✅ Seed completato:', result);
} catch (err) {
  console.error('❌ Seed fallito:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
