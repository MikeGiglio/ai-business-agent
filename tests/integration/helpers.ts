import { createHash, randomBytes } from 'node:crypto';
import { createDatabase, type DatabaseHandle } from '../../src/server/db/connection';
import { demoSessions, users } from '../../src/server/db/schema';
import { insertSessionBaseline } from '../../src/server/db/seed/session-baseline';

export function testDb(): DatabaseHandle {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL mancante');
  return createDatabase(url, { max: 4 });
}

/** Crea un utente operatore + una sessione demo con i dati iniziali (come farà il servizio della FASE 04). */
export async function createTestSession(h: DatabaseHandle, opts: { withBaseline?: boolean } = {}) {
  return h.db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ role: 'operator', displayName: 'Operatore test' }).returning();
    const [session] = await tx
      .insert(demoSessions)
      .values({
        userId: user!.id,
        kind: 'test_sandbox',
        tokenHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      .returning();
    const counts = opts.withBaseline === false ? null : await insertSessionBaseline(tx, session!.id);
    return { userId: user!.id, sessionId: session!.id, counts };
  });
}

/** Restituisce il codice SQLSTATE di un errore Postgres (es. 23503 = violazione di chiave esterna). */
export async function pgErrorCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    return err.code ?? err.cause?.code;
  }
}
