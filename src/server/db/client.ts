import 'server-only';
import { attachDatabasePool } from '@vercel/functions';
import { serverEnv } from '@/config/env';
import { createDatabase, type Database, type DatabaseHandle } from './connection';

export type { Database, DbOrTx, Tx } from './connection';

// Singleton per processo (in sviluppo sopravvive al ricaricamento a caldo di Next.js).
const globalForDb = globalThis as unknown as { __abaDb?: DatabaseHandle };

/** Database dell'applicazione. La configurazione viene validata alla prima chiamata, non all'import. */
export function getDb(): Database {
  if (!globalForDb.__abaDb) {
    const handle = createDatabase(serverEnv().DATABASE_URL);
    // Su Vercel (Fluid compute) chiude i collegamenti inattivi prima che l'istanza venga sospesa.
    if (process.env.VERCEL) attachDatabasePool(handle.pool);
    globalForDb.__abaDb = handle;
  }
  return globalForDb.__abaDb.db;
}
