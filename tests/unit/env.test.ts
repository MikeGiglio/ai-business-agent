import { afterEach, describe, expect, it, vi } from 'vitest';
import { configuredAiProviders, resetServerEnvCache, serverEnvSchema } from '@/config/env';

const base = {
  DATABASE_URL: 'postgres://aba:x@127.0.0.1:55432/aba',
  MCP_TOKEN_SECRET: 'x'.repeat(32),
  SESSION_PEPPER: 'y'.repeat(32),
};

describe("validazione delle variabili d'ambiente", () => {
  afterEach(() => resetServerEnvCache());

  it('accetta la configurazione minima SENZA chiavi AI (correzione C07)', () => {
    const env = serverEnvSchema.parse(base);
    expect(env.AI_ENABLED).toBe(true);
    expect(env.AI_MONTHLY_BUDGET_USD).toBe(10);
    expect(configuredAiProviders(env)).toEqual({ anthropic: false, openai: false, gemini: false, ollama: true });
  });

  it('tratta le stringhe vuote come "non configurato"', () => {
    const env = serverEnvSchema.parse({ ...base, ANTHROPIC_API_KEY: '   ' });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('rifiuta segreti troppo corti e URL di database non Postgres', () => {
    expect(serverEnvSchema.safeParse({ ...base, MCP_TOKEN_SECRET: 'corto' }).success).toBe(false);
    expect(serverEnvSchema.safeParse({ ...base, DATABASE_URL: 'mysql://u:p@h/db' }).success).toBe(false);
  });

  it('accetta postgresql:// e interpreta AI_ENABLED=false', () => {
    const env = serverEnvSchema.parse({ ...base, DATABASE_URL: 'postgresql://u:p@h:5432/db', AI_ENABLED: 'false' });
    expect(env.AI_ENABLED).toBe(false);
  });
});

describe('impostazioni predefinite su Vercel (FASE 12)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** Lo schema calcola i valori predefiniti quando il modulo viene caricato: lo ricarichiamo con le variabili di prova. */
  async function schemaWith(vars: Record<string, string>) {
    for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
    vi.resetModules();
    return (await import('@/config/env')).serverEnvSchema;
  }

  it("in produzione l'indirizzo pubblico viene dal dominio del progetto, mai dall'header Host", async () => {
    const schema = await schemaWith({
      VERCEL: '1',
      VERCEL_ENV: 'production',
      VERCEL_URL: 'ai-business-agent-abc123-team.vercel.app',
      VERCEL_PROJECT_PRODUCTION_URL: 'ai-business-agent-lime.vercel.app',
    });
    const env = schema.parse(base);
    expect(env.APP_BASE_URL).toBe('https://ai-business-agent-lime.vercel.app');
    // Online non esiste un Ollama locale: senza OLLAMA_HOST esplicito il provider risulta non configurato.
    expect(env.OLLAMA_HOST).toBeUndefined();
  });

  it("nelle preview usa l'indirizzo del singolo deploy; APP_BASE_URL esplicito vince sempre", async () => {
    const schema = await schemaWith({
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      VERCEL_URL: 'ai-business-agent-abc123-team.vercel.app',
      VERCEL_PROJECT_PRODUCTION_URL: 'ai-business-agent-lime.vercel.app',
    });
    expect(schema.parse(base).APP_BASE_URL).toBe('https://ai-business-agent-abc123-team.vercel.app');
    expect(schema.parse({ ...base, APP_BASE_URL: 'https://esempio.test' }).APP_BASE_URL).toBe('https://esempio.test');
  });
});
