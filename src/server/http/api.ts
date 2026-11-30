import 'server-only';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { isDomainError, type DomainErrorCode } from '@/server/services/errors';
import { logger } from '@/server/logging/logger';
import { HttpError } from './http-error';

/**
 * Involucro comune delle route API: trasforma gli errori in risposte JSON coerenti e SICURE.
 * - errori previsti (DomainError, HttpError) → messaggio chiaro con codice;
 * - errori imprevisti → 500 con un `error_id`: il dettaglio resta solo nei log del server.
 */
const STATUS_BY_CODE: Record<DomainErrorCode, number> = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  AMBIGUOUS_MATCH: 409,
  INSUFFICIENT_STOCK: 409,
  INVALID_STATE: 409,
  CONFLICT: 409,
  FORBIDDEN: 403,
  RATE_LIMITED: 429,
};

export function apiHandler<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json(
          { error: { code: `HTTP_${err.status}`, message: err.message, ...err.extra } },
          { status: err.status },
        );
      }
      if (isDomainError(err)) {
        return NextResponse.json({ error: err.toJSON() }, { status: STATUS_BY_CODE[err.code] });
      }
      const errorId = randomUUID();
      logger.error('Errore non gestito in una route API', { errorId, error: err });
      return NextResponse.json(
        { error: { code: 'INTERNAL_ERROR', message: 'Si è verificato un errore interno.', error_id: errorId } },
        { status: 500 },
      );
    }
  };
}

/** Legge e valida il corpo JSON della richiesta (massimo 32 KB). */
export async function readJson(request: Request, maxBytes = 32_768): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Richiesta troppo grande.');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'JSON non valido.');
  }
}
