import { NextResponse } from 'next/server';
import { apiHandler } from '@/server/http/api';
import { assertSameOrigin, clearSessionCookie } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Esce dall'applicazione. La sessione demo resta fino alla scadenza, poi la elimina il cron. */
export const POST = apiHandler(async () => {
  await assertSameOrigin();
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
});
