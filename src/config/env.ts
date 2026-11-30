import 'server-only';
import { z } from 'zod';

/**
 * Variabili d'ambiente lato server, validate con Zod.
 *
 * Scelte importanti:
 * - La validazione è PIGRA (`serverEnv()`): `next build` non fallisce se il DB non è configurato.
 * - Le chiavi dei provider AI sono FACOLTATIVE (correzione C07): senza chiavi il gestionale,
 *   la documentazione e i risultati dei test restano disponibili; solo l'assistente risulta "non disponibile".
 * - Nessuna di queste variabili ha il prefisso NEXT_PUBLIC_: non arrivano mai al browser.
 */
const optionalSecret = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .optional();

const booleanFromString = z
  .enum(['true', 'false', '1', '0'])
  .default('true')
  .transform((v) => v === 'true' || v === '1');

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATABASE_URL_UNPOOLED: optionalSecret,
  APP_BASE_URL: z.url().default('http://localhost:3000'),
  MCP_SERVER_URL: optionalSecret,
  MCP_TOKEN_SECRET: z.string().min(32, 'MCP_TOKEN_SECRET deve avere almeno 32 caratteri'),
  SESSION_PEPPER: z.string().min(32, 'SESSION_PEPPER deve avere almeno 32 caratteri'),
  CRON_SECRET: optionalSecret,
  ADMIN_EMAIL: optionalSecret,
  ADMIN_PASSWORD_HASH: optionalSecret,
  DEMO_BOOTSTRAP_CODE: optionalSecret,
  AI_ENABLED: booleanFromString,
  AI_MONTHLY_BUDGET_USD: z.coerce.number().positive().max(1000).default(10),
  ANTHROPIC_API_KEY: optionalSecret,
  OPENAI_API_KEY: optionalSecret,
  GEMINI_API_KEY: optionalSecret,
  OLLAMA_HOST: z.url().default('http://127.0.0.1:11434'),
  OLLAMA_API_KEY: optionalSecret,
  VERCEL_AUTOMATION_BYPASS_SECRET: optionalSecret,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

/** Restituisce le variabili validate (e le memorizza). Lancia un errore leggibile se mancano. */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configurazione non valida (variabili d'ambiente):\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Solo per i test: azzera la cache. */
export function resetServerEnvCache(): void {
  cached = undefined;
}

/** Quali provider AI hanno una chiave configurata (senza mai esporre il valore). */
export function configuredAiProviders(env: ServerEnv): Record<'anthropic' | 'openai' | 'gemini' | 'ollama', boolean> {
  return {
    anthropic: Boolean(env.ANTHROPIC_API_KEY),
    openai: Boolean(env.OPENAI_API_KEY),
    gemini: Boolean(env.GEMINI_API_KEY),
    ollama: Boolean(env.OLLAMA_HOST),
  };
}
