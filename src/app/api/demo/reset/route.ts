import { NextResponse } from 'next/server';
import { apiHandler } from '@/server/http/api';
import { assertSameOrigin, demoSessionService, requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Ripristina i dati iniziali della SOLA sessione corrente: le altre sessioni non vengono toccate. */
export const POST = apiHandler(async () => {
  await assertSameOrigin();
  const ctx = await requireSession();
  const result = await demoSessionService().reset(ctx);
  return NextResponse.json({ ok: true, ...result });
});
