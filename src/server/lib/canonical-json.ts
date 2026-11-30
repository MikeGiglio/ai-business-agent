import { createHash } from 'node:crypto';

/**
 * JSON CANONICO (ispirato a RFC 8785): chiavi ordinate alfabeticamente a ogni livello, nessuno spazio.
 * Due oggetti con lo stesso contenuto producono sempre la stessa stringa e quindi lo stesso hash,
 * indipendentemente dall'ordine in cui il modello ha scritto le chiavi.
 * Serve per legare una conferma agli argomenti ESATTI dell'operazione e per l'impronta dell'anteprima.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Numero non finito nel JSON canonico');
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

/** Hash canonico di un valore qualsiasi. */
export const canonicalHash = (value: unknown): string => sha256(canonicalJson(value));
