import { agentApi } from '@/server/agent-api/runtime';
import { runResponse } from '@/server/agent-api/sse';
import { apiHandler, readJson } from '@/server/http/api';
import { assertSameOrigin, clientIpHash, requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
/** Il run ha un proprio timeout di 240 s (agent.limits.runTimeoutMs): la funzione ne concede 300. */
export const maxDuration = 300;

/**
 * Invio di un messaggio all'assistente → nuovo run dell'Agent Harness.
 * Corpo: { text, clientRequestId, conversationId?, provider?, modelId?, maxIterations?, maxRunUsd? }
 * Con `Accept: text/event-stream` gli eventi arrivano in tempo reale; altrimenti JSON a fine run.
 * Lo stesso clientRequestId inviato due volte NON crea un secondo run (C05).
 */
export const POST = apiHandler(async (request: Request) => {
  await assertSameOrigin();
  const ctx = await requireSession();
  const api = agentApi();
  const prepared = await api.prepare(ctx, await readJson(request), { ipHash: await clientIpHash() });
  if (prepared.kind === 'existing') {
    const runId = prepared.runId;
    return runResponse(request, () => api.describe(ctx, runId));
  }
  return runResponse(request, (sink) => api.start(ctx, prepared, sink));
});
