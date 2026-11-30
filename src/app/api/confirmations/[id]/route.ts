import { agentApi } from '@/server/agent-api/runtime';
import { runResponse } from '@/server/agent-api/sse';
import { apiHandler, readJson } from '@/server/http/api';
import { type IdRouteContext, uuidParam } from '@/server/http/params';
import { assertSameOrigin, requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * HUMAN-IN-THE-LOOP: decisione dell'utente su un'operazione di scrittura proposta dall'agente.
 * Corpo: { decision: "approve" | "reject" }. Richiede il cookie di sessione e la stessa origine:
 * il modello non può approvare da solo, e un sito esterno non può approvare a nome dell'utente.
 * Dopo la decisione il run riprende (streaming SSE se richiesto). Il token di conferma non esce dal server.
 */
export const POST = apiHandler(async (request: Request, context: IdRouteContext) => {
  await assertSameOrigin();
  const ctx = await requireSession();
  const id = uuidParam((await context.params).id, 'Conferma');
  const body = await readJson(request, 1024);
  const api = agentApi();
  return runResponse(request, (sink) => api.decide(ctx, id, body, sink));
});
