/**
 * Preparazione del database di TEST (mai quello dell'app): schema azzerato, migrazioni applicate, anagrafiche inserite.
 * Così ogni esecuzione dei test parte da uno stato noto e riproducibile.
 */
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from '../../src/server/db/connection';
import { seedSharedData } from '../../src/server/db/seed/shared';

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL non impostata: avvia `npm run db:up` e configura .env.local');
  if (!/aba_test|test/i.test(url))
    throw new Error('Per sicurezza i test girano solo su un database il cui nome contiene "test".');
  const { db, pool } = createDatabase(url, { max: 1 });
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrate(db, { migrationsFolder: 'drizzle' });
    await seedSharedData(db);
  } finally {
    await pool.end();
  }
}
