/**
 * Fabbrica degli adattatori dei fornitori: l'UNICO punto in cui il codice conosce i singoli fornitori.
 * L'harness riceve un `ModelProvider` e non sa quale sia (requisito H5).
 * Se manca la chiave, restituisce un provider che fallisce subito con un messaggio chiaro: il resto
 * dell'applicazione continua a funzionare (correzione C07).
 */
import { AnthropicProvider } from './anthropic-provider';
import type { AiModelConfig } from './model-config';
import type { ModelProvider } from './model-provider';
import { MockProvider } from './mock-provider';
import { OllamaProvider } from './ollama-provider';
import { OpenAICompatibleProvider } from './openai-compatible-provider';
import { UnavailableProvider } from './registry';

export const GEMINI_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';

export interface ProviderEnv {
  ANTHROPIC_API_KEY?: string | undefined;
  OPENAI_API_KEY?: string | undefined;
  GEMINI_API_KEY?: string | undefined;
  OLLAMA_HOST?: string | undefined;
  OLLAMA_API_KEY?: string | undefined;
}

const missing = (provider: string, variable: string) =>
  new UnavailableProvider(provider, `Il fornitore ${provider} non è configurato su questo server (manca ${variable}).`);

export function createProvider(model: AiModelConfig, env: ProviderEnv): ModelProvider {
  switch (model.provider) {
    case 'anthropic':
      return env.ANTHROPIC_API_KEY
        ? new AnthropicProvider(env.ANTHROPIC_API_KEY)
        : missing('anthropic', 'ANTHROPIC_API_KEY');
    case 'openai':
      return env.OPENAI_API_KEY
        ? new OpenAICompatibleProvider('openai', env.OPENAI_API_KEY)
        : missing('openai', 'OPENAI_API_KEY');
    case 'gemini':
      return env.GEMINI_API_KEY
        ? new OpenAICompatibleProvider('gemini', env.GEMINI_API_KEY, { baseURL: GEMINI_OPENAI_BASE_URL })
        : missing('gemini', 'GEMINI_API_KEY');
    case 'ollama':
      return env.OLLAMA_HOST
        ? new OllamaProvider({ host: env.OLLAMA_HOST, apiKey: env.OLLAMA_API_KEY })
        : missing('ollama', 'OLLAMA_HOST');
    case 'mock':
      return new MockProvider([{ text: 'Risposta simulata (provider di test).' }]);
  }
}
