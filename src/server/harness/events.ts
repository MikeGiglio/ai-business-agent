/**
 * Eventi emessi dal ciclo mentre lavora: la UI li mostra in tempo reale (timeline, chiamate MCP, token, costi)
 * e la CLI li stampa. Gli stessi dati restano comunque nel database (agent_steps), quindi una pagina ricaricata
 * o una connessione persa non perdono nulla.
 */
export interface StepEvent {
  type: 'step';
  runId: string;
  step: {
    seq: number;
    stepKey: string;
    iteration: number;
    type: string;
    status: 'started' | 'completed' | 'failed';
    payload: Record<string, unknown>;
    durationMs: number | null;
    at: string;
  };
}

export type RunEvent =
  | { type: 'run_started'; runId: string; conversationId: string; provider: string; model: string }
  | StepEvent
  | { type: 'assistant_text'; runId: string; text: string }
  | {
      type: 'confirmation_required';
      runId: string;
      confirmationId: string;
      toolName: string;
      preview: Record<string, unknown>;
      expiresAt: string;
    }
  | {
      type: 'run_finished';
      runId: string;
      status: string;
      stopReason: string | null;
      finalText: string | null;
      iterations: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
      durationMs: number;
    };

export interface RunEventSink {
  emit(event: RunEvent): void;
}

export const noopSink: RunEventSink = { emit: () => undefined };

/** Raccoglie gli eventi in memoria (usato nei test e dal Test Center). */
export class CollectingSink implements RunEventSink {
  readonly events: RunEvent[] = [];
  emit(event: RunEvent): void {
    this.events.push(event);
  }
}
