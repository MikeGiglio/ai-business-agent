'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { clearSessionCookie, currentSession, demoSessionService, requireSession } from '@/server/security/session';

/*
 * Azioni del guscio. Le Server Actions di Next controllano da sole che l'origine della richiesta coincida con
 * l'host (protezione CSRF), e ogni azione rilegge la sessione dal cookie: nessun id arriva dal browser.
 */

export async function resetDemoAction(): Promise<void> {
  const ctx = await requireSession();
  await demoSessionService().reset(ctx);
  revalidatePath('/', 'layout');
}

/** Esce e revoca la sessione anche sul server: un cookie copiato prima dell'uscita non vale più (audit FASE 14). */
export async function logoutAction(): Promise<void> {
  const ctx = await currentSession();
  if (ctx) await demoSessionService().revoke(ctx.sessionId);
  await clearSessionCookie();
  redirect('/');
}
