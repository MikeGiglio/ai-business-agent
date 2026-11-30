import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  opts: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * HMAC-SHA256 con un "pepper" segreto (variabile d'ambiente SESSION_PEPPER).
 * Usato per salvare token di sessione, codici demo e IP: anche chi leggesse il database non potrebbe ricostruirli.
 */
export const hmacHex = (pepper: string, value: string): string =>
  createHmac('sha256', pepper).update(value).digest('hex');

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };

/**
 * Hash della password dell'amministratore: formato `scrypt:N:r:p:salt:hash` (sale casuale, base64url).
 * Si usa ":" e non "$" come separatore perché Next.js espande le variabili d'ambiente: un "$" nel valore
 * verrebbe interpretato come riferimento a un'altra variabile e l'hash si rovinerebbe (problema trovato in FASE 04).
 */
export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12) throw new Error('La password deve avere almeno 12 caratteri');
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT.keylen, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), hash.toString('base64url')].join(':');
}

/** Verifica a tempo costante (timingSafeEqual): il tempo di risposta non rivela quanti caratteri sono giusti. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64url'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Confronto a tempo costante di `Authorization: Bearer <segreto>` (cron e controlli riservati). */
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!secret) return false;
  const given = Buffer.from(header ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
