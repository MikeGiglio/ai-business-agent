import { defineConfig } from 'drizzle-kit';

/**
 * Configurazione di drizzle-kit: genera le migrazioni SQL versionate nella cartella ./drizzle.
 * Usa l'URL "unpooled" quando c'è, perché le migrazioni non devono passare dal pooler di Neon.
 */
const url =
  process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || 'postgres://aba:aba_local_dev@127.0.0.1:55432/aba';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/db/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url },
  strict: true,
  verbose: true,
});
