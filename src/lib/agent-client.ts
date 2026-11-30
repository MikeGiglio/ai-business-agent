/**
 * Client del browser per le API dell'assistente (FASE 08): legge lo streaming SSE evento per evento.
 * Usa fetch + ReadableStream (non EventSource) perché le richieste sono POST con corpo JSON.
 */

export interface StepData {
  seq: number;
  stepKey: string;
  iteration: number;
  type: string;
  status: 'started' | 'completed' | 'failed';
  payload: Record<string, unknown>;
  durationMs: number | null;
  at: string;
}

export interface RunOutcome {
  runId: string;
  conversationId: string;
  status: string;
  stopReason: string | null;
  finalText: string | null;
  pendingConfirmation: {
    confirmationId: string;
    toolName: string;
    preview: Record<string, unknown>;
    expiresAt: string;
  } | null;
  iterations: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number | null;
}

export type AgentEvent =
  | { event: 'run_started'; data: { runId: string; conversationId: string; provider: string; model: string } }
  | { event: 'step'; data: { runId: string; step: StepData } }
  | { event: 'assistant_text'; data: { runId: string; text: string } }
  | {
      event: 'confirmation_required';
      data: {
        runId: string;
        confirmationId: string;
        toolName: string;
        preview: Record<string, unknown>;
        expiresAt: string;
      };
    }
  | { event: 'run_finished'; data: Record<string, unknown> }
  | { event: 'outcome'; data: unknown }
  | { event: 'error'; data: { code: string; message: string } };

export class AgentApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** POST con risposta SSE: chiama `onEvent` per ogni evento, restituisce il dato dell'evento `outcome`. */
export async function postStream(url: string, body: unknown, onEvent: (e: AgentEvent) => void): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body || !(res.headers.get('content-type') ?? '').includes('text/event-stream')) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new AgentApiError(res.status, data?.error?.message ?? `Errore ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let outcome: unknown = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const name = /^event: (.+)$/m.exec(chunk)?.[1];
      const raw = /^data: (.+)$/m.exec(chunk)?.[1];
      if (!name || !raw) continue; // commenti di battito (": ping")
      const e = { event: name, data: JSON.parse(raw) } as AgentEvent;
      if (e.event === 'outcome') outcome = e.data;
      if (e.event === 'error') throw new AgentApiError(0, e.data.message);
      onEvent(e);
    }
  }
  return outcome;
}

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
  const data = (await res.json().catch(() => null)) as T & { error?: { message?: string } };
  if (!res.ok) throw new AgentApiError(res.status, data?.error?.message ?? `Errore ${res.status}`);
  return data;
}

export async function postJson<T>(url: string, body: unknown = {}): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as T & { error?: { message?: string } };
  if (!res.ok) throw new AgentApiError(res.status, data?.error?.message ?? `Errore ${res.status}`);
  return data;
}

/** Preferenze dell'operatore salvate nel browser (modello scelto, iterazioni massime): mai segreti. */
export const PREFS_KEY = 'aba_agent_prefs';
export interface AgentPrefs {
  provider?: string;
  modelId?: string;
  maxIterations?: number;
}
export function readPrefs(): AgentPrefs {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as AgentPrefs;
  } catch {
    return {};
  }
}
export function writePrefs(p: AgentPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p));
}
