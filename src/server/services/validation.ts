import type { z } from 'zod';
import { DomainError } from './errors';

/** Valida un input con Zod e, se non è valido, lancia un VALIDATION_ERROR con i dettagli campo per campo. */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields = result.error.issues.map((i) => ({ path: i.path.join('.') || '(radice)', message: i.message }));
    throw new DomainError('VALIDATION_ERROR', 'Parametri non validi', { fields });
  }
  return result.data;
}

/** Rende letterali i caratteri speciali di LIKE (% e _), così il testo dell'utente non diventa un "jolly". */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
