import { afterEach, describe, expect, it } from 'vitest';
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
