import { NextResponse } from 'next/server';
import { agentApi } from '@/server/agent-api/runtime';
import { apiHandler } from '@/server/http/api';
import { type IdRouteContext, uuidParam } from '@/server/http/params';
import { requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Passi già registrati del run dopo `after` (numero di sequenza): ricostruisce la timeline senza perdere nulla. */
export const GET = apiHandler(async (request: Request, context: IdRouteContext) => {
  const ctx = await requireSession();
  const id = uuidParam((await context.params).id, 'Esecuzione');
  const after = Number(new URL(request.url).searchParams.get('after') ?? '0');
  const steps = await agentApi().events(ctx, id, Number.isInteger(after) && after > 0 ? after : 0);
  return NextResponse.json({ runId: id, steps }, { headers: { 'Cache-Control': 'no-store' } });
});
