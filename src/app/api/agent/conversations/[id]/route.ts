import { NextResponse } from 'next/server';
import { agentApi } from '@/server/agent-api/runtime';
import { apiHandler } from '@/server/http/api';
import { type IdRouteContext, uuidParam } from '@/server/http/params';
import { requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Trascritto leggibile di una conversazione e riepilogo dei suoi run (token, costi, tempi). */
export const GET = apiHandler(async (_request: Request, context: IdRouteContext) => {
  const ctx = await requireSession();
  const id = uuidParam((await context.params).id, 'Conversazione');
  return NextResponse.json(await agentApi().getConversation(ctx, id), { headers: { 'Cache-Control': 'no-store' } });
});
