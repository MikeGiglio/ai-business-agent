import 'server-only';
import { cookies, headers } from 'next/headers';
import { serverEnv } from '@/config/env';
import { getDb } from '@/server/db/client';
import type { SessionContext } from '@/server/services/context';
import { DemoSessionService } from '@/server/services/demo-session-service';
import { HttpError } from '@/server/http/http-error';
import { hmacHex } from './crypto';

export { HttpError };

/**
 * Collegamento tra il mondo HTTP (cookie, intestazioni) e i servizi di business.
 * Il cookie contiene un token casuale; nel DB c'è solo il suo HMAC (vedi DemoSessionService).
 */
export const SESSION_COOKIE = 'aba_session';

export const pepperHash = (value: string) => hmacHex(serverEnv().SESSION_PEPPER, value);

export function demoSessionService() {
  return new DemoSessionService(getDb(), pepperHash);
}

/** Contesto della sessione corrente, o null se l'utente non ha una sessione valida. */
export async function currentSession(): Promise<SessionContext | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return demoSessionService().resolve(token);
}

/** Come currentSession, ma lancia un errore 401 gestito dalle route. */
export async function requireSession(): Promise<SessionContext> {
  const ctx = await currentSession();
  if (!ctx) throw new HttpError(401, 'Sessione assente o scaduta: accedi con il codice demo.');
  return ctx;
}

export async function requireAdmin(): Promise<SessionContext> {
  const ctx = await requireSession();
  if (ctx.role !== 'admin') throw new HttpError(403, "Operazione riservata all'amministratore.");
  return ctx;
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Hash dell'IP del client (mai salvato in chiaro): serve solo per il rate limiting e l'audit. */
export async function clientIpHash(): Promise<string> {
  const h = await headers();
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown';
  return pepperHash(`ip:${ip}`);
}

/**
 * Protezione CSRF per le route che modificano dati: il browser deve dichiarare un'origine uguale all'host.
 * Insieme al cookie SameSite=Lax impedisce che un sito esterno invii richieste a nome dell'utente.
 */
export async function assertSameOrigin() {
  const h = await headers();
  const origin = h.get('origin');
  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!origin || !host) throw new HttpError(403, 'Origine della richiesta non verificabile.');
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, 'Origine della richiesta non valida.');
  }
  if (originHost !== host) throw new HttpError(403, "Richiesta da un'origine diversa non consentita.");
}
