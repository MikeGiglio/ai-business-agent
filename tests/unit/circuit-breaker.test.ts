/** Interruttore per provider (C07): dopo errori di servizio ripetuti il fornitore viene sospeso per un po'. */
import { describe, expect, it } from 'vitest';
import { ProviderCircuitBreaker } from '@/server/providers/circuit-breaker';
import { ProviderError, type ModelProvider, type ModelResponse } from '@/server/providers/model-provider';

const okResponse: ModelResponse = {
  content: [{ type: 'text', text: 'ok' }],
  stopReason: 'end_turn',
  usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: null, cacheWriteTokens: null, source: 'reported' },
  latencyMs: 1,
  modelId: 'x',
};

function flaky(errors: ProviderError[]): ModelProvider & { calls: number } {
  const p = {
    id: 'ollama',
    calls: 0,
    async generate() {
      p.calls++;
      const e = errors.shift();
      if (e) throw e;
      return okResponse;
    },
  };
  return p;
}

const req = { model: 'x', system: '', messages: [], tools: [], maxOutputTokens: 10 };
const signal = AbortSignal.timeout(1000);

describe('ProviderCircuitBreaker', () => {
  it('3 errori di rete di fila → sospeso: la 4a richiesta fallisce SUBITO senza chiamare il fornitore', async () => {
    let now = 0;
    const breaker = new ProviderCircuitBreaker({ failureThreshold: 3, cooldownMs: 120_000, now: () => now });
    const inner = flaky([1, 2, 3].map(() => new ProviderError('network', 'giù', true)));
    const p = breaker.wrap(inner);
    for (let i = 0; i < 3; i++) await expect(p.generate(req, signal)).rejects.toMatchObject({ kind: 'network' });
    await expect(p.generate(req, signal)).rejects.toMatchObject({ kind: 'unavailable', retryable: false });
    expect(inner.calls).toBe(3);
    expect(breaker.degradedFor('ollama/x')).toBe(120);
    now += 121_000; // passato il periodo di sospensione
    await expect(p.generate(req, signal)).resolves.toMatchObject({ stopReason: 'end_turn' });
    expect(breaker.degradedFor('ollama/x')).toBe(0);
  });

  it('gli errori della richiesta (credenziali, parametri) NON sospendono il fornitore', async () => {
    const breaker = new ProviderCircuitBreaker({ failureThreshold: 2, cooldownMs: 60_000 });
    const p = breaker.wrap(
      flaky([new ProviderError('auth', 'chiave', false), new ProviderError('invalid_request', 'x', false)]),
    );
    await expect(p.generate(req, signal)).rejects.toMatchObject({ kind: 'auth' });
    await expect(p.generate(req, signal)).rejects.toMatchObject({ kind: 'invalid_request' });
    expect(breaker.degradedFor('ollama/x')).toBe(0);
  });

  it('le interruzioni decise dal chiamante (scadenza del run) non contano come guasti', async () => {
    const breaker = new ProviderCircuitBreaker({ failureThreshold: 1, cooldownMs: 60_000 });
    const p = breaker.wrap(flaky([new ProviderError('timeout', 'interrotta', true)]));
    const aborted = AbortSignal.abort();
    await expect(p.generate(req, aborted)).rejects.toMatchObject({ kind: 'timeout' });
    expect(breaker.degradedFor('ollama/x')).toBe(0);
  });

  it('un successo azzera il conteggio degli errori', async () => {
    const breaker = new ProviderCircuitBreaker({ failureThreshold: 2, cooldownMs: 60_000 });
    const inner = flaky([new ProviderError('timeout', 't', true)]);
    const p = breaker.wrap(inner);
    await expect(p.generate(req, signal)).rejects.toBeTruthy();
    await p.generate(req, signal); // successo
    inner.calls = 0;
    expect(breaker.degradedFor('ollama/x')).toBe(0);
  });
});
