import { NextResponse } from 'next/server';
import { apiHandler } from '@/server/http/api';
import { currentSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

/** Informazioni sulla sessione corrente, senza dati sensibili. */
export const GET = apiHandler(async () => {
  const ctx = await currentSession();
  if (!ctx) return NextResponse.json({ authenticated: false }, { headers: noStore });
  return NextResponse.json(
    { authenticated: true, role: ctx.role, kind: ctx.kind, session_id: ctx.sessionId },
    { headers: noStore },
  );
});
