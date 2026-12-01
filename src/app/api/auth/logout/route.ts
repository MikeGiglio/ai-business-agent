import { NextResponse } from 'next/server';
import { apiHandler } from '@/server/http/api';
import { assertSameOrigin, clearSessionCookie, currentSession, demoSessionService } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/**
 * Esce dall'applicazione: la sessione viene revocata anche sul server (audit FASE 14), così un cookie copiato
 * prima dell'uscita non vale più. I dati della sessione restano fino alla scadenza, poi li elimina il cron.
 */
export const POST = apiHandler(async () => {
  await assertSameOrigin();
  const ctx = await currentSession();
  if (ctx) await demoSessionService().revoke(ctx.sessionId);
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
});
