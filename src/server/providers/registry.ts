/**
 * PROVIDER REGISTRY: dal catalogo `ai_models` (C06) all'adattatore concreto del fornitore.
 * Gli SDK dei fornitori vengono caricati SOLO qui e SOLO quando servono (correzione C07):
 * il gestionale non dipende dalla disponibilità dei provider AI.
 */
import { and, eq } from 'drizzle-orm';
import type { ModelPricing } from '@/config/ai-models';
import type { Database } from '@/server/db/connection';
import { aiModels } from '@/server/db/schema';
import type { AiModelConfig } from './model-config';
import { ProviderError, type ModelProvider } from './model-provider';

export class ModelNotAvailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelNotAvailableError';
  }
}

type AiModelRow = typeof aiModels.$inferSelect;

export const toModelConfig = (r: AiModelRow): AiModelConfig => ({
  provider: r.provider,
  modelId: r.modelId,
  displayName: r.displayName,
  contextWindow: r.contextWindow,
  maxOutputTokens: r.maxOutputTokens,
  defaultMaxOutputTokens: r.defaultMaxOutputTokens,
  supportsTools: r.supportsTools,
  pricing: r.pricing as ModelPricing,
  requestOptions: (r.requestOptions ?? {}) as Record<string, unknown>,
});

/** Modello richiesto (se abilitato) oppure quello predefinito. */
export async function resolveModelConfig(
  db: Database,
  provider?: string | null,
  modelId?: string | null,
  opts: { allowDisabled?: boolean } = {},
): Promise<AiModelConfig> {
  if (provider && modelId) {
    const [row] = await db
      .select()
      .from(aiModels)
      .where(and(eq(aiModels.provider, provider as AiModelRow['provider']), eq(aiModels.modelId, modelId)));
    if (!row) throw new ModelNotAvailableError(`Modello ${provider}/${modelId} non presente nel catalogo.`);
    if (!row.enabled && !opts.allowDisabled)
      throw new ModelNotAvailableError(`Il modello ${row.displayName} è disattivato.`);
    return toModelConfig(row);
  }
  const [def] = await db
    .select()
    .from(aiModels)
    .where(and(eq(aiModels.isDefault, true), eq(aiModels.enabled, true)));
  if (!def) throw new ModelNotAvailableError('Nessun modello predefinito abilitato nel catalogo.');
  return toModelConfig(def);
}

/** Provider fittizio usato quando un fornitore non è configurato: fallisce subito con un messaggio chiaro. */
export class UnavailableProvider implements ModelProvider {
  constructor(
    readonly id: string,
    private readonly reason: string,
  ) {}
  async generate(): Promise<never> {
    throw new ProviderError('not_configured', this.reason, false);
  }
}
