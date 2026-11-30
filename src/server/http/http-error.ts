/** Errore HTTP previsto (401, 403, 413, 429…) con messaggio sicuro da mostrare all'utente. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}
