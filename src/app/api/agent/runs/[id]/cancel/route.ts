import { NextResponse } from 'next/server';
import { agentApi } from '@/server/agent-api/runtime';
import { apiHandler } from '@/server/http/api';
import { type IdRouteContext, uuidParam } from '@/server/http/params';
import { assertSameOrigin, requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Interruzione richiesta dall'utente: la conferma eventualmente aperta viene invalidata, nessuna scrittura. */
export const POST = apiHandler(async (_request: Request, context: IdRouteContext) => {
  await assertSameOrigin();
  const ctx = await requireSession();
  const id = uuidParam((await context.params).id, 'Esecuzione');
  return NextResponse.json(await agentApi().cancel(ctx, id), { headers: { 'Cache-Control': 'no-store' } });
});
