/**
 * ASTRAZIONE DEL MODELLO LINGUISTICO (requisito H5 della traccia, ADR-009).
 *
 * L'harness conosce SOLO questa interfaccia: non sa se sotto c'è Claude, GPT, Gemini o un modello locale.
 * Ogni adattatore converte il formato normalizzato qui sotto nel formato del proprio fornitore e viceversa
 * (messaggi, tool call, risultati, token, motivo di fine, errori).
 */

/** Blocchi di contenuto normalizzati, indipendenti dal fornitore. Vengono salvati in agent_messages.content. */
export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; arguments: Record<string, unknown> }
  | {
      type: 'tool_result';
      callId: string;
      name: string;
      ok: boolean;
      data?: unknown;
      error?: { code: string; message: string; retryable?: boolean; details?: unknown };
    }
  /** Contenuto da restituire TALE E QUALE allo stesso fornitore (es. blocchi di ragionamento firmati). */
  | { type: 'provider_opaque'; provider: string; payload: unknown };

export interface NormalizedMessage {
  role: 'user' | 'assistant' | 'tool';
  content: ContentBlock[];
}

/** Descrizione di un tool come la vede il modello (ricavata dal `tools/list` MCP). */
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ModelRequest {
  model: string;
  system: string;
  messages: NormalizedMessage[];
  tools: ToolSpec[];
  maxOutputTokens: number;
  /** Opzioni specifiche del modello lette da ai_models.request_options (es. reasoning_effort, num_ctx). */
  options?: Record<string, unknown>;
}

/** Motivo di fine risposta, normalizzato. */
export type ModelStopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';

export interface ModelUsage {
  /** null = il fornitore non ha restituito il dato (mai uno 0 inventato). */
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  source: 'reported' | 'estimated' | 'unavailable';
}

export interface ModelResponse {
  content: ContentBlock[];
  stopReason: ModelStopReason;
  usage: ModelUsage;
  latencyMs: number;
  /** Identificativo del modello che ha risposto davvero (può essere uno snapshot). */
  modelId: string;
}

export type ProviderErrorKind =
  | 'auth'
  | 'rate_limit'
  | 'overloaded'
  | 'timeout'
  | 'invalid_request'
  | 'network'
  | 'unavailable'
  | 'not_configured'
  | 'unknown';

/** Errore normalizzato del fornitore: l'harness decide se ritentare guardando solo `retryable`. */
export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface ModelProvider {
  /** Nome del fornitore (anthropic, openai, gemini, ollama, mock). */
  readonly id: string;
  generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
}
