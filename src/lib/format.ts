/**
 * Formattazione all'italiana, sempre nel fuso Europe/Rome: importi in euro, numeri, date.
 * Un valore mancante si mostra come trattino lungo, mai come 0 (regola "dati onesti").
 */
const TZ = 'Europe/Rome';
export const DASH = '—';

const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const int = new Intl.NumberFormat('it-IT');
const usd = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });

export const formatEur = (v: number | null | undefined) => (v == null ? DASH : eur.format(v));
export const formatEur0 = (v: number | null | undefined) => (v == null ? DASH : eur0.format(v));
export const formatInt = (v: number | null | undefined) => (v == null ? DASH : int.format(v));
export const formatUsd = (v: number | null | undefined) => (v == null ? DASH : usd.format(v));

export function formatDate(v: string | Date | null | undefined) {
  if (!v) return DASH;
  return new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ }).format(
    new Date(v),
  );
}

export function formatDateTime(v: string | Date | null | undefined) {
  if (!v) return DASH;
  return new Intl.DateTimeFormat('it-IT', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TZ,
  }).format(new Date(v));
}

export function formatTime(v: string | Date | null | undefined) {
  if (!v) return DASH;
  return new Intl.DateTimeFormat('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: TZ,
  }).format(new Date(v));
}

export function formatMonth(yyyyMm: string) {
  const [y, m] = yyyyMm.split('-').map(Number);
  return new Intl.DateTimeFormat('it-IT', { month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y!, m! - 1, 1)),
  );
}

export function formatMs(ms: number | null | undefined) {
  if (ms == null) return DASH;
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })} s`;
}

/**
 * Etichette degli stati, con il tono del bollino (pallido, testo scuro dello stesso tono).
 * Il colore solo dove serve un'azione (da confermare, sotto riordino, esaurito): ciò che va bene resta grigio.
 */
export const ORDER_STATUS: Record<string, { label: string; tone: 'neutral' | 'warning' | 'positive' | 'negative' }> = {
  pending: { label: 'Da confermare', tone: 'warning' },
  confirmed: { label: 'Confermato', tone: 'neutral' },
  shipped: { label: 'Spedito', tone: 'neutral' },
  delivered: { label: 'Consegnato', tone: 'neutral' },
  cancelled: { label: 'Annullato', tone: 'neutral' },
};

export const STOCK_STATUS: Record<string, { label: string; tone: 'neutral' | 'warning' | 'positive' | 'negative' }> = {
  disponibile: { label: 'Disponibile', tone: 'neutral' },
  limitato: { label: 'Sotto riordino', tone: 'warning' },
  esaurito: { label: 'Esaurito', tone: 'negative' },
};

/** Le 13 condizioni di arresto del ciclo (requisito H1), in parole. */
export const STOP_REASON: Record<string, string> = {
  completed: 'Completato',
  max_iterations: 'Raggiunto il numero massimo di iterazioni',
  run_timeout: 'Tempo massimo superato',
  budget_exceeded: 'Budget esaurito',
  token_limit: 'Limite di token raggiunto',
  consecutive_tool_errors: 'Troppi errori consecutivi degli strumenti',
  loop_detected: 'Chiamata ripetuta senza progressi',
  tools_unavailable: 'Server MCP non raggiungibile',
  provider_error: 'Errore del fornitore del modello',
  output_truncated: 'Risposta del modello troncata',
  confirmation_expired: 'Conferma scaduta senza risposta',
  cancelled_by_user: 'Interrotto da te',
  internal_error: 'Errore interno',
};

/** Stati di un run dell'agente. */
export const RUN_STATUS: Record<string, { label: string; tone: 'neutral' | 'warning' | 'positive' | 'negative' }> = {
  completed: { label: 'Completato', tone: 'neutral' },
  awaiting_confirmation: { label: 'Attende la tua conferma', tone: 'warning' },
  running: { label: 'In corso', tone: 'neutral' },
  interrupted: { label: 'Interrotto', tone: 'warning' },
  stopped: { label: 'Fermato', tone: 'warning' },
  failed: { label: 'Errore', tone: 'negative' },
};

/** Esiti di una chiamata a un tool MCP (registro del server, mcp_tool_executions). */
export const MCP_OUTCOME: Record<string, { label: string; tone: 'neutral' | 'warning' | 'positive' | 'negative' }> = {
  success: { label: 'Riuscita', tone: 'neutral' },
  idempotent_replay: { label: 'Ripetizione (stesso esito)', tone: 'neutral' },
  confirmation_required: { label: 'Anteprima, attende conferma', tone: 'warning' },
  validation_error: { label: 'Parametri non validi', tone: 'negative' },
  business_error: { label: 'Regola di business', tone: 'warning' },
  confirmation_invalid: { label: 'Conferma non valida', tone: 'negative' },
  confirmation_stale: { label: 'Dati cambiati', tone: 'warning' },
  confirmation_expired: { label: 'Conferma scaduta', tone: 'warning' },
  unauthorized: { label: 'Non autorizzata', tone: 'negative' },
  internal_error: { label: 'Errore interno', tone: 'negative' },
  timeout: { label: 'Tempo scaduto', tone: 'negative' },
};

export const CONFIRMATION_STATUS: Record<string, string> = {
  pending: 'In attesa',
  approved: 'Approvata',
  rejected: 'Rifiutata',
  expired: 'Scaduta',
  invalidated: 'Non più valida',
  consumed: 'Eseguita',
  failed: 'Esecuzione fallita',
};

/** Numero con il nome al singolare o al plurale: «1 chiamata», «3 chiamate». */
export const plural = (n: number, one: string, many: string) => `${formatInt(n)} ${n === 1 ? one : many}`;
