/**
 * VERIFICA DI DISPONIBILITÀ dei modelli (correzione C06): interroga l'API "models" del fornitore e registra l'esito
 * in `ai_models` (availability_status, availability_checked_at, availability_detail). Usata dall'amministratore.
 */
import Anthropic from '@anthropic-ai/sdk';
import { and, eq } from 'drizzle-orm';
import { Ollama } from 'ollama';
import OpenAI from 'openai';
import type { Database } from '@/server/db/connection';
import { aiModels } from '@/server/db/schema';
import { GEMINI_OPENAI_BASE_URL, type ProviderEnv } from './factory';
import type { AiModelConfig } from './model-config';

export interface AvailabilityResult {
  status: 'available' | 'unavailable' | 'unknown';
  detail: string;
}

export async function checkModelAvailability(
  model: Pick<AiModelConfig, 'provider' | 'modelId'>,
  env: ProviderEnv,
): Promise<AvailabilityResult> {
  try {
    switch (model.provider) {
      case 'anthropic': {
        if (!env.ANTHROPIC_API_KEY) return { status: 'unknown', detail: 'ANTHROPIC_API_KEY non configurata' };
        const m = await new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0 }).models.retrieve(model.modelId);
        return { status: 'available', detail: `${m.display_name} (id ${m.id})` };
      }
      case 'openai':
      case 'gemini': {
        const key = model.provider === 'openai' ? env.OPENAI_API_KEY : env.GEMINI_API_KEY;
        if (!key) return { status: 'unknown', detail: `chiave ${model.provider} non configurata` };
        const client = new OpenAI({
          apiKey: key,
          maxRetries: 0,
          ...(model.provider === 'gemini' ? { baseURL: GEMINI_OPENAI_BASE_URL } : {}),
        });
        const m = await client.models.retrieve(model.provider === 'gemini' ? `models/${model.modelId}` : model.modelId);
        return { status: 'available', detail: `id ${m.id}` };
      }
      case 'ollama': {
        if (!env.OLLAMA_HOST) return { status: 'unknown', detail: 'OLLAMA_HOST non configurato' };
        const list = await new Ollama({ host: env.OLLAMA_HOST }).list();
        const found = list.models.find((m) => m.name === model.modelId || m.model === model.modelId);
        return found
          ? {
              status: 'available',
              detail: `installato (${found.details.parameter_size}, ${found.details.quantization_level})`,
            }
          : { status: 'unavailable', detail: 'modello non installato in Ollama' };
      }
      case 'mock':
        return { status: 'available', detail: 'provider simulato per i test' };
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { status: 'unavailable', detail: msg.slice(0, 300) };
  }
}

export async function checkAndRecord(
  db: Database,
  model: Pick<AiModelConfig, 'provider' | 'modelId'>,
  env: ProviderEnv,
): Promise<AvailabilityResult> {
  const r = await checkModelAvailability(model, env);
  await db
    .update(aiModels)
    .set({ availabilityStatus: r.status, availabilityCheckedAt: new Date(), availabilityDetail: r.detail })
    .where(and(eq(aiModels.provider, model.provider), eq(aiModels.modelId, model.modelId)));
  return r;
}
