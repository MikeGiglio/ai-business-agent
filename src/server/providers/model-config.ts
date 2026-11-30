/**
 * Configurazione di un modello come letta dalla tabella `ai_models` (C06): nessun ID o prezzo nel codice dell'harness.
 */
import type { ModelPricing } from '@/config/ai-models';

export interface AiModelConfig {
  provider: 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'mock';
  modelId: string;
  displayName: string;
  contextWindow: number;
  maxOutputTokens: number;
  defaultMaxOutputTokens: number;
  supportsTools: boolean;
  pricing: ModelPricing;
  requestOptions: Record<string, unknown>;
}

export type { ModelPricing };
