import { z } from 'zod';
import { HttpError } from './http-error';

/** Parametro di percorso che deve essere un UUID: un valore non valido è trattato come "non trovato" (404). */
export function uuidParam(value: string, what = 'Risorsa'): string {
  if (!z.uuid().safeParse(value).success) throw new HttpError(404, `${what} non trovata.`);
  return value;
}

/** Contesto delle route dinamiche di Next 16: i parametri arrivano come Promise. */
export type IdRouteContext = { params: Promise<{ id: string }> };
