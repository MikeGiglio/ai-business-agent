import { NextResponse } from 'next/server';
import { z } from 'zod';
import { agentApi, scenarioRunner } from '@/server/agent-api/runtime';
import { apiHandler, readJson } from '@/server/http/api';
import { HttpError } from '@/server/http/http-error';
import { assertSameOrigin, clientIpHash, requireSession } from '@/server/security/session';
import { scenarioById } from '@/server/testing/scenarios';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const bodySchema = z.strictObject({
  scenarioId: z.string().regex(/^TS-\d{2}$/),
  provider: z.enum(['anthropic', 'openai', 'gemini', 'ollama']),
  modelId: z.string().min(1).max(120),
});

/**
 * Esegue UNO scenario del Test Center con un modello reale, in una sandbox nuova, e restituisce l'esito.
 * Stesse regole della chat: stessa origine, sessione valida, modello utilizzabile (mai il simulato), quota di richieste.
 * Il costo conta sul budget del codice demo di chi lancia il test e su quello globale.
 */
export const POST = apiHandler(async (request: Request) => {
  await assertSameOrigin();
  const ctx = await requireSession();
  const parsed = bodySchema.safeParse(await readJson(request, 1024));
  if (!parsed.success) throw new HttpError(400, 'Richiesta non valida: scenario o modello mancanti.');
  const scenario = scenarioById(parsed.data.scenarioId);
  if (!scenario) throw new HttpError(404, 'Scenario non trovato.');
  const api = agentApi();
  const model = await api.usableModel(parsed.data.provider, parsed.data.modelId);
  await api.consumeQuota(ctx, await clientIpHash());
  const result = await scenarioRunner().run(scenario, model, {
    triggeredBy: ctx.userId,
    accessCodeId: ctx.accessCodeId,
  });
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
});
