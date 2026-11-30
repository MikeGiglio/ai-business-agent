import { NextResponse } from 'next/server';
import { agentApi } from '@/server/agent-api/runtime';
import { apiHandler } from '@/server/http/api';
import { type IdRouteContext, uuidParam } from '@/server/http/params';
import { requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Stato attuale di un run (dopo un ricaricamento della pagina, o per vedere se è in attesa di conferma). */
export const GET = apiHandler(async (_request: Request, context: IdRouteContext) => {
  const ctx = await requireSession();
  const id = uuidParam((await context.params).id, 'Esecuzione');
  return NextResponse.json(await agentApi().describe(ctx, id), { headers: { 'Cache-Control': 'no-store' } });
});
