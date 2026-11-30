/**
 * Fabbrica degli adattatori dei fornitori. È l'UNICO punto in cui il codice conosce i singoli fornitori:
 * l'harness riceve un `ModelProvider` e non sa quale sia (requisito H5).
 * Se un fornitore non è configurato (chiave mancante), restituisce un provider che fallisce subito con un messaggio
 * chiaro: il resto dell'applicazione continua a funzionare (correzione C07).
 */
import type { AiModelConfig } from './model-config';
import type { ModelProvider } from './model-provider';
import { MockProvider } from './mock-provider';
import { UnavailableProvider } from './registry';

export interface ProviderEnv {
  ANTHROPIC_API_KEY?: string | undefined;
  OPENAI_API_KEY?: string | undefined;
  GEMINI_API_KEY?: string | undefined;
  OLLAMA_HOST?: string | undefined;
  OLLAMA_API_KEY?: string | undefined;
}

export function createProvider(model: AiModelConfig, _env: ProviderEnv): ModelProvider {
  switch (model.provider) {
    case 'mock':
      return new MockProvider([{ text: 'Risposta simulata (provider di test).' }]);
    default:
      // Gli adattatori reali (Anthropic, OpenAI/Gemini, Ollama) vengono aggiunti nella FASE 07.
      return new UnavailableProvider(model.provider, `Il fornitore ${model.provider} non è ancora collegato.`);
  }
}
