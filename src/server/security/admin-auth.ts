import 'server-only';
import { eq } from 'drizzle-orm';
import { serverEnv } from '@/config/env';
import { getDb } from '@/server/db/client';
import { users } from '@/server/db/schema';
import { verifyPassword } from './crypto';

/**
 * Accesso dell'amministratore (lo studente). Le credenziali stanno solo nelle variabili d'ambiente:
 * ADMIN_EMAIL e ADMIN_PASSWORD_HASH (hash scrypt generato con `npm run admin:hash`). Nessun account esterno.
 * Restituisce l'id dell'utente admin (creato al primo accesso) oppure null se le credenziali non sono valide.
 */
export async function authenticateAdmin(email: string, password: string): Promise<string | null> {
  const env = serverEnv();
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD_HASH) return null;
  const emailOk = email.trim().toLowerCase() === env.ADMIN_EMAIL.toLowerCase();
  // La password si verifica SEMPRE (anche con email sbagliata) per non rivelare quale dei due dati è errato.
  const passwordOk = await verifyPassword(password, env.ADMIN_PASSWORD_HASH);
  if (!emailOk || !passwordOk) return null;
  const db = getDb();
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, env.ADMIN_EMAIL)).limit(1);
  if (existing) {
    await db
      .update(users)
      .set({ lastLoginAt: new Date(), passwordHash: env.ADMIN_PASSWORD_HASH })
      .where(eq(users.id, existing.id));
    return existing.id;
  }
  const [created] = await db
    .insert(users)
    .values({
      role: 'admin',
      displayName: 'Amministratore',
      email: env.ADMIN_EMAIL,
      passwordHash: env.ADMIN_PASSWORD_HASH,
      lastLoginAt: new Date(),
    })
    .returning({ id: users.id });
  return created!.id;
}
