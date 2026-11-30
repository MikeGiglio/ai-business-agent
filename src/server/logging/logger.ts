/**
 * Logger strutturato (una riga JSON per evento, leggibile nei log di Vercel) con OSCURAMENTO automatico
 * dei campi sensibili: token, chiavi, password, cookie e intestazioni di autorizzazione non finiscono mai nei log.
 */
// "token" al SINGOLARE è un segreto (confirmationToken, accessToken, tokenHash); "tokens" al plurale è un CONTEGGIO
// (inputTokens, outputTokens, maxTokensPerRun) e deve restare leggibile nei log (correzione della FASE 10).
const SENSITIVE_KEY = /(token(?!s)|secret|password|authorization|cookie|api[_-]?key|pepper|bearer)/i;
const MAX_STRING = 2_000;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[profondità massima]';
  if (typeof value === 'string') {
    const masked = value
      .replace(/(sk-[A-Za-z0-9_-]{8})[A-Za-z0-9_-]+/g, '$1…')
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer [oscurato]');
    return masked.length > MAX_STRING ? `${masked.slice(0, MAX_STRING)}… [troncato]` : masked;
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    if (value instanceof Error) return { name: value.name, message: redact(value.message, depth + 1) };
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SENSITIVE_KEY.test(k) ? '[oscurato]' : redact(v, depth + 1),
      ]),
    );
  }
  return value;
}

type Level = 'debug' | 'info' | 'warn' | 'error';

function write(level: Level, message: string, fields: Record<string, unknown> = {}) {
  if (level === 'debug' && process.env.NODE_ENV === 'production') return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg: message, ...(redact(fields) as object) });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (m: string, f?: Record<string, unknown>) => write('debug', m, f),
  info: (m: string, f?: Record<string, unknown>) => write('info', m, f),
  warn: (m: string, f?: Record<string, unknown>) => write('warn', m, f),
  error: (m: string, f?: Record<string, unknown>) => write('error', m, f),
};
