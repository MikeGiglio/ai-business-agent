/**
 * INTERRUTTORE PER PROVIDER (correzione C07): se un fornitore fallisce più volte di fila per motivi "di servizio"
 * (rete, timeout, sovraccarico, limite di richieste), viene segnato come DEGRADATO per qualche minuto.
 * In quel periodo le richieste falliscono SUBITO con un messaggio chiaro, invece di far aspettare l'utente
 * fino al timeout. Non contano: gli errori dovuti alla richiesta (credenziali, parametri) e le interruzioni decise dal
 * chiamante (scadenza del run), che non sono guasti del servizio.
 *
 * Lo stato è in memoria del singolo processo: su Vercel ogni istanza ha il suo. È una protezione "di cortesia",
 * non di sicurezza; i limiti di budget e di richieste restano nel database.
 */
import { ProviderError, type ModelProvider, type ModelRequest, type ModelResponse } from './model-provider';

const SERVICE_FAILURES = new Set<ProviderError['kind']>(['network', 'timeout', 'unavailable', 'rate_limit']);

interface BreakerState {
  consecutiveFailures: number;
  degradedUntil: number;
}

export interface BreakerOptions {
  failureThreshold: number;
  cooldownMs: number;
  now?: () => number;
}

export const DEFAULT_BREAKER: BreakerOptions = { failureThreshold: 3, cooldownMs: 120_000 };

export class ProviderCircuitBreaker {
  private readonly states = new Map<string, BreakerState>();
  private readonly now: () => number;

  constructor(private readonly opts: BreakerOptions = DEFAULT_BREAKER) {
    this.now = opts.now ?? Date.now;
  }

  private state(key: string): BreakerState {
    let s = this.states.get(key);
    if (!s) {
      s = { consecutiveFailures: 0, degradedUntil: 0 };
      this.states.set(key, s);
    }
    return s;
  }

  /** Secondi rimanenti di "degrado" (0 = provider utilizzabile). */
  degradedFor(key: string): number {
    const remaining = this.state(key).degradedUntil - this.now();
    return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
  }

  recordSuccess(key: string): void {
    const s = this.state(key);
    s.consecutiveFailures = 0;
    s.degradedUntil = 0;
  }

  recordFailure(key: string, error: unknown): void {
    if (!(error instanceof ProviderError) || !SERVICE_FAILURES.has(error.kind)) return;
    const s = this.state(key);
    s.consecutiveFailures++;
    if (s.consecutiveFailures >= this.opts.failureThreshold) {
      s.degradedUntil = this.now() + this.opts.cooldownMs;
      s.consecutiveFailures = 0;
    }
  }

  /** Avvolge un provider: stessa interfaccia, ma rispetta lo stato dell'interruttore (per fornitore E modello). */
  wrap(provider: ModelProvider): ModelProvider {
    return {
      id: provider.id,
      generate: async (req: ModelRequest, signal: AbortSignal): Promise<ModelResponse> => {
        const key = `${provider.id}/${req.model}`;
        const wait = this.degradedFor(key);
        if (wait > 0) {
          throw new ProviderError(
            'unavailable',
            `Il modello ${req.model} ha avuto errori ripetuti ed è temporaneamente sospeso (circa ${wait} s). ` +
              'Puoi scegliere un altro modello nelle Impostazioni.',
            false,
          );
        }
        try {
          const res = await provider.generate(req, signal);
          this.recordSuccess(key);
          return res;
        } catch (e) {
          // Interruzione decisa dal chiamante (scadenza del run): non è un guasto del fornitore e non deve
          // permettere a un singolo utente di sospendere il modello per tutti (revisione di sicurezza FASE 08).
          if (!signal.aborted) this.recordFailure(key, e);
          throw e;
        }
      },
    };
  }

  /** Modelli attualmente sospesi, con i secondi rimanenti (per lo stato di salute riservato). */
  degradedKeys(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const key of this.states.keys()) {
      const s = this.degradedFor(key);
      if (s > 0) out[key] = s;
    }
    return out;
  }
}

/** Istanza condivisa dal processo del server web. */
export const providerBreaker = new ProviderCircuitBreaker();
