import { agentApi } from '@/server/agent-api/runtime';
import { runResponse } from '@/server/agent-api/sse';
import { apiHandler } from '@/server/http/api';
import { type IdRouteContext, uuidParam } from '@/server/http/params';
import { assertSameOrigin, requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/** Ripresa di un run interrotto (es. funzione serverless terminata a metà): pulsante "Riprendi" (C05). */
export const POST = apiHandler(async (request: Request, context: IdRouteContext) => {
  await assertSameOrigin();
  const ctx = await requireSession();
  const id = uuidParam((await context.params).id, 'Esecuzione');
  const api = agentApi();
  return runResponse(request, (sink) => api.recover(ctx, id, sink));
});
