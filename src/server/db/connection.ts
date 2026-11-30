import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema';

/**
 * Creazione della connessione a PostgreSQL con il driver `pg` (ADR-008): transazioni interattive
 * (SELECT … FOR UPDATE) identiche su Neon (endpoint pooled) e sul Postgres locale in Docker.
 * Questo modulo NON importa `server-only`, così lo possono usare anche gli script da riga di comando e i test.
 */
export type Database = NodePgDatabase<typeof schema>;
/** Transazione Drizzle: stessa API del database, ma tutto avviene dentro BEGIN … COMMIT. */
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
/** Molte funzioni accettano indifferentemente il database o una transazione già aperta. */
export type DbOrTx = Database | Tx;

export interface DatabaseHandle {
  db: Database;
  pool: Pool;
}

/**
 * Rende esplicita la verifica completa del certificato TLS.
 * Gli URL di Neon usano `sslmode=require`, che il driver `pg` di oggi tratta già come `verify-full`
 * (verifica del certificato e del nome del server) ma con un avviso: nella prossima versione maggiore
 * `require` passerà alla semantica di libpq, più debole (cifra senza verificare il certificato).
 * Scriverlo in chiaro mantiene la protezione di oggi anche dopo l'aggiornamento e toglie l'avviso dai log.
 * Gli URL senza `sslmode` (il Postgres locale in Docker) restano come sono.
 */
export function withVerifiedTls(connectionString: string): string {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return connectionString;
  }
  const mode = url.searchParams.get('sslmode');
  if (mode === 'prefer' || mode === 'require' || mode === 'verify-ca') {
    url.searchParams.set('sslmode', 'verify-full');
    return url.toString();
  }
  return connectionString;
}

/** Crea un pool dedicato. Script e test lo chiudono da soli con `pool.end()`. */
export function createDatabase(
  connectionString: string,
  config: Omit<PoolConfig, 'connectionString'> = {},
): DatabaseHandle {
  const pool = new Pool({
    connectionString: withVerifiedTls(connectionString),
    max: 5, // serverless: pochi collegamenti per istanza, il pooler di Neon fa il resto
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ...config,
  });
  return { pool, db: drizzle(pool, { schema }) };
}
