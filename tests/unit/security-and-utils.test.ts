import { describe, expect, it } from 'vitest';
import { redact } from '@/server/logging/logger';
import { canonicalHash, canonicalJson } from '@/server/lib/canonical-json';
import { withVerifiedTls } from '@/server/db/connection';
import { hashPassword, verifyPassword } from '@/server/security/crypto';
import { centsToDecimal, toCents, vatCents } from '@/server/services/money';

describe('password amministratore (scrypt)', () => {
  it('verifica la password giusta e rifiuta quella sbagliata; due hash della stessa password sono diversi (sale)', async () => {
    const h1 = await hashPassword('una-password-molto-lunga');
    const h2 = await hashPassword('una-password-molto-lunga');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt:')).toBe(true);
    // Un carattere "$" verrebbe espanso da Next.js nelle variabili d'ambiente: l'hash non deve contenerlo.
    expect(h1.includes(String.fromCharCode(36))).toBe(false);
    expect(await verifyPassword('una-password-molto-lunga', h1)).toBe(true);
    expect(await verifyPassword('password-sbagliata!!', h1)).toBe(false);
    expect(await verifyPassword('x', 'formato-non-valido')).toBe(false);
  });

  it('rifiuta password troppo corte', async () => {
    await expect(hashPassword('corta')).rejects.toThrow();
  });
});

describe('JSON canonico', () => {
  it("l'ordine delle chiavi non cambia l'hash; un valore diverso sì", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 2], c: 'x' } })).toBe('{"a":{"c":"x","d":[1,2]},"b":1}');
    expect(canonicalHash({ sku: 'MON-0001', quantity: 5 })).toBe(canonicalHash({ quantity: 5, sku: 'MON-0001' }));
    expect(canonicalHash({ sku: 'MON-0001', quantity: 5 })).not.toBe(canonicalHash({ sku: 'MON-0001', quantity: 6 }));
  });
});

describe('oscuramento dei log', () => {
  it('nasconde token, chiavi, password, cookie e intestazioni Bearer', () => {
    const out = redact({
      apiKey: 'sk-ant-1234567890abcdef',
      nested: { password: 'segreta', authorization: 'Bearer abc.def' },
      message: 'chiamata con Bearer eyJhbGciOi.xyz e chiave sk-proj-ABCDEFGHIJKLMNOP',
      ok: 'valore normale',
    }) as Record<string, unknown>;
    expect(out.apiKey).toBe('[oscurato]');
    expect(out.nested).toEqual({ password: '[oscurato]', authorization: '[oscurato]' });
    expect(String(out.message)).not.toContain('eyJhbGciOi');
    expect(String(out.message)).not.toContain('ABCDEFGHIJKLMNOP');
    expect(out.ok).toBe('valore normale');
  });

  it('oscura i token (segreti) ma lascia leggibili i CONTEGGI di token', () => {
    const out = redact({
      confirmationToken: 'abc',
      tokenHash: 'def',
      usage: { inputTokens: 2752, outputTokens: 44 },
      maxTokensPerRun: 60000,
      estimated_prompt_tokens: 3817,
    }) as Record<string, unknown>;
    expect(out.confirmationToken).toBe('[oscurato]');
    expect(out.tokenHash).toBe('[oscurato]');
    expect(out.usage).toEqual({ inputTokens: 2752, outputTokens: 44 });
    expect(out.maxTokensPerRun).toBe(60000);
    expect(out.estimated_prompt_tokens).toBe(3817);
  });
});

describe('calcoli monetari in centesimi', () => {
  it('converte senza errori di virgola mobile', () => {
    expect(toCents('289.00')).toBe(28_900);
    expect(toCents('0.1') + toCents('0.2')).toBe(toCents('0.3'));
    expect(centsToDecimal(176_290)).toBe('1762.90');
    expect(vatCents(144_500, 22)).toBe(31_790);
  });
});

describe('connessione TLS al database', () => {
  it('trasforma sslmode=require in verify-full e lascia intatti gli altri parametri', () => {
    const out = new URL(
      withVerifiedTls(
        'postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/db?sslmode=require&channel_binding=require',
      ),
    );
    expect(out.searchParams.get('sslmode')).toBe('verify-full');
    expect(out.searchParams.get('channel_binding')).toBe('require');
    expect(out.password).toBe('p');
  });

  it('non tocca URL senza sslmode (Postgres locale), con verify-full o non validi', () => {
    const local = 'postgres://aba:aba_local_dev@127.0.0.1:55432/aba';
    expect(withVerifiedTls(local)).toBe(local);
    const full = 'postgres://u:p@h/db?sslmode=verify-full';
    expect(withVerifiedTls(full)).toBe(full);
    expect(withVerifiedTls('non-un-url')).toBe('non-un-url');
  });
});
