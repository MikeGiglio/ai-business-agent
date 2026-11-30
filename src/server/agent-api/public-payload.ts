/**
 * Filtro dei dati dei passi verso il BROWSER (revisione di sicurezza FASE 08).
 *
 * Nel database i passi conservano tutto, compresi i messaggi d'errore grezzi di SDK, Ollama o rete: servono per il
 * debug e per i log dell'amministratore. Verso l'utente demo invece quei testi potrebbero rivelare indirizzi interni
 * o corpi di risposta dei fornitori, quindi si mandano solo i codici (tipo di errore, ripetibile sì/no).
 *
 * I messaggi dei risultati dei tool restano: li produce il nostro server MCP, già normalizzati e sicuri.
 */
import type { RunEvent, RunEventSink } from '@/server/harness/events';

/** Tipi di passo che possono contenere testo d'errore grezzo. */
const RAW_ERROR_STEPS = new Set(['error', 'retry', 'model_request', 'model_response']);

export function publicStepPayload(type: string, payload: Record<string, unknown>): Record<string, unknown> {
  if (!RAW_ERROR_STEPS.has(type)) return payload;
  const { message: _message, error, ...rest } = payload;
  void _message;
  const out: Record<string, unknown> = { ...rest };
  if (error && typeof error === 'object') {
    const { message: _m, ...safeError } = error as Record<string, unknown>;
    void _m;
    out.error = safeError;
  }
  return out;
}

/** Applica il filtro agli eventi in tempo reale (SSE) prima che escano dal server. */
export function publicSink(sink: RunEventSink): RunEventSink {
  return {
    emit(event: RunEvent) {
      if (event.type === 'step') {
        sink.emit({
          ...event,
          step: { ...event.step, payload: publicStepPayload(event.step.type, event.step.payload) },
        });
      } else {
        sink.emit(event);
      }
    },
  };
}
