/**
 * Errori di dominio. Sono errori PREVISTI (es. "prodotto non trovato", "giacenza insufficiente") con un codice
 * stabile e un messaggio sicuro da mostrare. Il server MCP li trasforma nel formato `{ error: { code, … } }`
 * che il modello legge (docs/01-architettura/tool-mcp.md §1.5).
 */
export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'AMBIGUOUS_MATCH'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_STATE'
  | 'FORBIDDEN'
  | 'RATE_LIMITED'
  | 'CONFLICT';

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: Record<string, unknown> | undefined;
  readonly retryable: boolean;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>, retryable = false) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
    this.retryable = retryable;
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export const isDomainError = (e: unknown): e is DomainError => e instanceof DomainError;
