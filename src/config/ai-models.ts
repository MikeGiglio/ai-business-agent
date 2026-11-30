/**
 * Catalogo INIZIALE dei modelli AI (correzione C06, ADR-012).
 * Questi valori vengono copiati nella tabella `ai_models` al primo seed; da lì in poi l'amministratore li modifica
 * dall'interfaccia, senza toccare il codice. Tutti i dati sono stati verificati il 30/11/2026 su fonti ufficiali:
 * vedi docs/01-architettura/verifiche-tecniche.md §2.
 */

export interface PricingTier {
  /** Si applica quando il prompt supera questa soglia di token (es. Haiku 5.5 oltre 100.000). */
  whenPromptTokensAbove: number;
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite5m?: number;
}

/** Prezzi in USD per milione di token. */
export interface ModelPricing {
  currency: 'USD';
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite5m?: number;
  cacheWrite1h?: number;
  tiers?: PricingTier[];
  /** true = chiamate gratuite (piano gratuito o modello locale): il costo stimato è 0. */
  free?: boolean;
  note?: string;
}

export interface AiModelSeed {
  provider: 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'mock';
  modelId: string;
  displayName: string;
  tier: 'primary' | 'advanced' | 'alternative' | 'local' | 'test';
  enabled: boolean;
  isDefault: boolean;
  supportsTools: boolean;
  contextWindow: number;
  maxOutputTokens: number;
  defaultMaxOutputTokens: number;
  pricing: ModelPricing;
  pricingSourceUrl: string | null;
  pricingVerifiedAt: string | null;
  requestOptions: Record<string, unknown>;
  notes: string;
}

export const AI_MODEL_SEEDS: AiModelSeed[] = [
  {
    provider: 'anthropic',
    modelId: 'claude-haiku-5-5',
    displayName: 'Claude Haiku 5.5',
    tier: 'primary',
    enabled: true,
    isDefault: true,
    supportsTools: true,
    contextWindow: 1_000_000,
    maxOutputTokens: 128_000,
    defaultMaxOutputTokens: 2048,
    pricing: {
      currency: 'USD',
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      cacheWrite5m: 0.125,
      cacheWrite1h: 0.2,
      tiers: [{ whenPromptTokensAbove: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite5m: 0.625 }],
    },
    pricingSourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing',
    pricingVerifiedAt: '2026-11-30',
    requestOptions: {},
    notes:
      'Modello principale della demo. Non inviare temperature/top_p (errore 400 sui modelli attuali). Ritiro non prima del 07/10/2027.',
  },
  {
    provider: 'anthropic',
    modelId: 'claude-sonnet-5-5',
    displayName: 'Claude Sonnet 5.5',
    tier: 'advanced',
    enabled: true,
    isDefault: false,
    supportsTools: true,
    contextWindow: 1_000_000,
    maxOutputTokens: 128_000,
    defaultMaxOutputTokens: 2048,
    pricing: { currency: 'USD', input: 2, output: 10, cacheRead: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 4 },
    pricingSourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing',
    pricingVerifiedAt: '2026-11-30',
    requestOptions: {},
    notes:
      'Modello avanzato. tool_choice forzato non supportato (si usa solo "auto"). Ritiro non prima del 28/09/2027.',
  },
  {
    provider: 'openai',
    modelId: 'gpt-6-luna',
    displayName: 'GPT-6 Luna',
    tier: 'alternative',
    enabled: true,
    isDefault: false,
    supportsTools: true,
    contextWindow: 1_050_000,
    maxOutputTokens: 128_000,
    defaultMaxOutputTokens: 2048,
    pricing: { currency: 'USD', input: 0.1, output: 0.5, cacheRead: 0.01 },
    pricingSourceUrl: 'https://developers.openai.com/api/docs/models/gpt-6-luna',
    pricingVerifiedAt: '2026-11-30',
    requestOptions: { reasoning_effort: 'none' },
    notes: 'Con Chat Completions il function calling richiede reasoning_effort "none" (documentazione ufficiale).',
  },
  {
    provider: 'gemini',
    modelId: 'gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash (piano gratuito)',
    tier: 'alternative',
    enabled: true,
    isDefault: false,
    supportsTools: true,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    defaultMaxOutputTokens: 2048,
    pricing: {
      currency: 'USD',
      input: 0.75,
      output: 3.75,
      cacheRead: 0.075,
      free: true,
      note: 'Piano gratuito: costo 0. Prezzi a pagamento indicativi validi fino al 31/12/2026 (dal 2027: 1,50 / 7,50). Nel piano gratuito i contenuti sono usati per migliorare i prodotti Google: solo dati sintetici.',
    },
    pricingSourceUrl: 'https://aistudio.google.com/docs/pricing',
    pricingVerifiedAt: '2026-11-30',
    requestOptions: {},
    notes:
      'Endpoint compatibile OpenAI (beta secondo Google): https://generativelanguage.googleapis.com/v1beta/openai/',
  },
  {
    provider: 'gemini',
    modelId: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash-Lite (piano gratuito)',
    tier: 'alternative',
    enabled: false,
    isDefault: false,
    supportsTools: true,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    defaultMaxOutputTokens: 2048,
    pricing: {
      currency: 'USD',
      input: 0.3,
      output: 2.5,
      cacheRead: 0.03,
      free: true,
      note: 'Piano gratuito: costo 0.',
    },
    pricingSourceUrl: 'https://aistudio.google.com/docs/pricing',
    pricingVerifiedAt: '2026-11-30',
    requestOptions: {},
    notes: 'Alternativa gratuita più leggera, disattivata di default.',
  },
  {
    provider: 'ollama',
    modelId: 'qwen3.5:4b',
    displayName: 'Qwen 3.5 4B (Ollama, locale)',
    tier: 'local',
    enabled: true,
    isDefault: false,
    supportsTools: true,
    contextWindow: 262_144,
    maxOutputTokens: 8192,
    defaultMaxOutputTokens: 2048,
    pricing: { currency: 'USD', input: 0, output: 0, free: true, note: 'Esecuzione locale: nessun costo per token.' },
    pricingSourceUrl: null,
    pricingVerifiedAt: '2026-11-30',
    requestOptions: { num_ctx: 16384, think: false },
    notes: 'Funziona solo in esecuzione locale (non su Vercel). Tool calling verificato nello spike F.',
  },
  {
    provider: 'mock',
    modelId: 'mock-scripted',
    displayName: 'Mock deterministico (solo test)',
    tier: 'test',
    enabled: false,
    isDefault: false,
    supportsTools: true,
    contextWindow: 100_000,
    maxOutputTokens: 4096,
    defaultMaxOutputTokens: 1024,
    pricing: { currency: 'USD', input: 0, output: 0, free: true },
    pricingSourceUrl: null,
    pricingVerifiedAt: null,
    requestOptions: {},
    notes: 'Provider simulato per i test automatici del ciclo agentico.',
  },
];
