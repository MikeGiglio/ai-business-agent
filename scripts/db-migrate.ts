/**
 * Applica le migrazioni SQL versionate della cartella ./drizzle.
 * Uso: npm run db:migrate            (database dell'app: DATABASE_URL_UNPOOLED o DATABASE_URL)
 *      npm run db:migrate -- --test  (database dei test: TEST_DATABASE_URL)
 * NOTA: non viene MAI eseguito durante la build (vedi docs/01-architettura/database.md §8).
 */
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from '../src/server/db/connection';
import { requireEnv } from './_env';

const isTest = process.argv.includes('--test');
const url = isTest ? requireEnv('TEST_DATABASE_URL') : process.env.DATABASE_URL_UNPOOLED || requireEnv('DATABASE_URL');
const { db, pool } = createDatabase(url, { max: 1 });
const started = Date.now();
try {
  await migrate(db, { migrationsFolder: 'drizzle' });
  const { rows } = await pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
  );
  console.log(`✅ Migrazioni applicate in ${Date.now() - started} ms — tabelle nello schema public: ${rows[0]?.n}`);
} catch (err) {
  console.error('❌ Migrazione fallita:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
