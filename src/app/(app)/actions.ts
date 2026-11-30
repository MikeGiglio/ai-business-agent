'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { clearSessionCookie, demoSessionService, requireSession } from '@/server/security/session';

/*
 * Azioni del guscio. Le Server Actions di Next controllano da sole che l'origine della richiesta coincida con
 * l'host (protezione CSRF), e ogni azione rilegge la sessione dal cookie: nessun id arriva dal browser.
 */

export async function resetDemoAction(): Promise<void> {
  const ctx = await requireSession();
  await demoSessionService().reset(ctx);
  revalidatePath('/', 'layout');
}

export async function logoutAction(): Promise<void> {
  await clearSessionCookie();
  redirect('/');
}
