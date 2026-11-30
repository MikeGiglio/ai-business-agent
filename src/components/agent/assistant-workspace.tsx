'use client';

import { ArrowUp, Plus, RotateCcw, Square } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Pill } from '@/components/app/primitives';
import { Button } from '@/components/ui/button';
import {
  AgentApiError,
  getJson,
  postJson,
  postStream,
  readPrefs,
  writePrefs,
  type AgentEvent,
  type RunOutcome,
  type StepData,
} from '@/lib/agent-client';
import { formatDateTime, formatInt, formatMs, formatUsd, RUN_STATUS, STOP_REASON } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ConfirmationDialog, type PendingConfirmation } from './confirmation-dialog';
import { mergeSteps, RunTimeline } from './run-timeline';

export interface ConversationItem {
  id: string;
  title: string;
  updatedAt: string;
}
export interface ModelItem {
  provider: string;
  modelId: string;
  displayName: string;
  enabled: boolean;
  configured: boolean;
  isDefault: boolean;
}
interface TranscriptItem {
  seq: number;
  runId: string | null;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }>;
  toolResults: Array<{ callId: string; name: string; ok: boolean; errorCode: string | null }>;
}
export interface ConversationDetail {
  id: string;
  title: string;
  activeRunId: string | null;
  runs: Array<{ id: string; status: string; stopReason: string | null; modelId: string }>;
  transcript: TranscriptItem[];
}

const MAX_CHARS = 2000;
const EXAMPLES = [
  'Abbiamo 5 unità disponibili di MON-0001?',
  'Quali prodotti sono sotto il punto di riordino?',
  'Crea un ordine di 2 MON-0001 per il cliente CUS-00017.',
  'Annulla l’ordine ORD-2026-00238: il cliente ha cambiato idea.',
];

/**
 * AREA DI LAVORO DELL'ASSISTENTE (requisito U10): conversazioni, chat, chiamate MCP in tempo reale, token, costi,
 * tempi e finestra di conferma. Parla SOLO con le API della FASE 08 (nessun accesso diretto ai dati).
 */
export interface InitialState {
  detail: ConversationDetail;
  steps: StepData[];
  run: RunOutcome | null;
}

const noopSubscribe = () => () => undefined;

export function AssistantWorkspace({
  initialConversations,
  initial,
  initialPrompt,
  models,
  aiEnabled,
}: {
  initialConversations: ConversationItem[];
  /** Conversazione aperta, già caricata dal server (trascritto, passi, stato del run). */
  initial: InitialState | null;
  initialPrompt: string;
  models: ModelItem[];
  aiEnabled: boolean;
}) {
  const router = useRouter();
  const usable = models.filter((m) => m.enabled && m.configured);
  const [conversations, setConversations] = useState(initialConversations);
  const [convId, setConvId] = useState<string | null>(initial?.detail.id ?? null);
  const [detail, setDetail] = useState<ConversationDetail | null>(initial?.detail ?? null);
  const [steps, setSteps] = useState<StepData[]>(initial?.steps ?? []);
  const [run, setRun] = useState<RunOutcome | null>(initial?.run ?? null);
  const [pending, setPending] = useState<PendingConfirmation | null>(initial?.run?.pendingConfirmation ?? null);
  const [dialogOpen, setDialogOpen] = useState(Boolean(initial?.run?.pendingConfirmation));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(initialPrompt.slice(0, MAX_CHARS));
  const [optimistic, setOptimistic] = useState<string | null>(null);
  const [live, setLive] = useState<{ model: string; inTok: number; outTok: number; cost: number } | null>(null);
  const [picked, setPicked] = useState<string>('');
  const scrollRef = useRef<HTMLDivElement>(null);

  // Modello: scelta esplicita, altrimenti preferenza salvata nel browser, altrimenti il predefinito se configurato,
  // altrimenti il primo usabile. La preferenza si legge con useSyncExternalStore: sul server vale "nessuna".
  const savedPrefs = useSyncExternalStore(
    noopSubscribe,
    () => localStorage.getItem('aba_agent_prefs') ?? '',
    () => '',
  );
  const keyOf = (m: ModelItem) => `${m.provider}/${m.modelId}`;
  const prefs = savedPrefs ? (JSON.parse(savedPrefs) as { provider?: string; modelId?: string }) : {};
  const fallback =
    usable.find((m) => keyOf(m) === `${prefs.provider}/${prefs.modelId}`) ??
    usable.find((m) => m.isDefault) ??
    usable[0];
  const model = picked || (fallback ? keyOf(fallback) : '');

  const scrollToEnd = () =>
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }));

  const loadConversation = useCallback(async (id: string) => {
    const d = await getJson<ConversationDetail>(`/api/agent/conversations/${id}`);
    setDetail(d);
    const last = d.runs.at(-1);
    if (last) {
      const [ev, out] = await Promise.all([
        getJson<{ steps: StepData[] }>(`/api/agent/runs/${last.id}/events`),
        getJson<RunOutcome>(`/api/agent/runs/${last.id}`),
      ]);
      setSteps(ev.steps);
      setRun(out);
      setPending(out.pendingConfirmation);
      if (out.pendingConfirmation) setDialogOpen(true);
    } else {
      setSteps([]);
      setRun(null);
      setPending(null);
    }
    scrollToEnd();
  }, []);

  const refreshList = useCallback(async () => {
    const r = await getJson<{ conversations: ConversationItem[] }>('/api/agent/conversations');
    setConversations(r.conversations);
  }, []);

  // Un run ancora "in corso" dopo un ricaricamento della pagina: si ricontrolla finché non cambia stato.
  useEffect(() => {
    if (!run || run.status !== 'running' || busy || !convId) return;
    const t = setTimeout(() => loadConversation(convId).catch(() => undefined), 2000);
    return () => clearTimeout(t);
  }, [run, busy, convId, loadConversation]);

  const onEvent = (e: AgentEvent) => {
    if (e.event === 'run_started') {
      setSteps([]);
      setLive({ model: e.data.model, inTok: 0, outTok: 0, cost: 0 });
      // L'URL NON cambia durante il run: lo si aggiorna con una navigazione normale a lavoro finito.
      if (!convId) setConvId(e.data.conversationId);
    } else if (e.event === 'step') {
      setSteps((prev) => mergeSteps(prev, [e.data.step]));
      if (e.data.step.type === 'model_response') {
        const p = e.data.step.payload as { usage?: { inputTokens?: number; outputTokens?: number }; cost_usd?: number };
        setLive((l) =>
          l
            ? {
                ...l,
                inTok: l.inTok + (p.usage?.inputTokens ?? 0),
                outTok: l.outTok + (p.usage?.outputTokens ?? 0),
                cost: l.cost + Number(p.cost_usd ?? 0),
              }
            : l,
        );
      }
      scrollToEnd();
    } else if (e.event === 'confirmation_required') {
      setPending({
        confirmationId: e.data.confirmationId,
        toolName: e.data.toolName,
        preview: e.data.preview,
        expiresAt: e.data.expiresAt,
      });
      setDialogOpen(true);
    }
  };

  const finish = async (id: string | null) => {
    setLive(null);
    if (id && id !== initial?.detail.id) {
      // Conversazione nuova: si naviga al suo indirizzo e la pagina la ricarica dal server (stato pulito).
      router.replace(`/assistente?conversazione=${id}`);
      return;
    }
    setOptimistic(null);
    if (id) await loadConversation(id);
    await refreshList();
    router.refresh(); // aggiorna il contatore delle conferme nella barra laterale
  };

  const send = async () => {
    const value = text.trim();
    if (!value || busy) return;
    const [provider, ...rest] = model.split('/');
    const prefs = readPrefs();
    setBusy(true);
    setError(null);
    setOptimistic(value);
    setText('');
    scrollToEnd();
    let id = convId;
    try {
      const out = (await postStream(
        '/api/agent/runs',
        {
          text: value,
          clientRequestId: crypto.randomUUID(),
          conversationId: convId,
          ...(provider && rest.length ? { provider, modelId: rest.join('/') } : {}),
          ...(prefs.maxIterations ? { maxIterations: prefs.maxIterations } : {}),
        },
        onEvent,
      )) as RunOutcome | null;
      if (out) {
        id = out.conversationId;
        setConvId(id);
      }
    } catch (e) {
      setError(
        e instanceof AgentApiError
          ? e.message
          : 'Connessione interrotta: il lavoro continua sul server. Ricarica la conversazione.',
      );
      if (!id) setText(value);
    } finally {
      setBusy(false);
      await finish(id).catch(() => undefined);
    }
  };

  const decide = async (decision: 'approve' | 'reject') => {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      await postStream(`/api/confirmations/${pending.confirmationId}`, { decision }, onEvent);
      setDialogOpen(false);
      setPending(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Errore durante la decisione.');
    } finally {
      setBusy(false);
      await finish(convId).catch(() => undefined);
    }
  };

  const cancel = async () => {
    if (!run) return;
    setBusy(true);
    try {
      await postJson(`/api/agent/runs/${run.runId}/cancel`);
      setDialogOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossibile interrompere.');
    } finally {
      setBusy(false);
      await finish(convId).catch(() => undefined);
    }
  };

  const recover = async () => {
    if (!run) return;
    setBusy(true);
    setError(null);
    try {
      await postStream(`/api/agent/runs/${run.runId}/recover`, {}, onEvent);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ripresa non riuscita.');
    } finally {
      setBusy(false);
      await finish(convId).catch(() => undefined);
    }
  };

  const newConversation = () => router.push('/assistente');
  const open = (id: string) => router.push(`/assistente?conversazione=${id}`);

  const results = new Map((detail?.transcript ?? []).flatMap((t) => t.toolResults.map((r) => [r.callId, r] as const)));
  const awaiting = run?.status === 'awaiting_confirmation' && pending;
  const locked = busy || Boolean(awaiting) || !aiEnabled || usable.length === 0;

  return (
    <div className="grid h-[calc(100dvh-3rem)] grid-rows-[auto_1fr] md:h-[calc(100dvh-3.5rem)] lg:grid-cols-[232px_1fr_340px] lg:grid-rows-1">
      {/* Conversazioni */}
      <aside aria-label="Conversazioni" className="flex min-h-0 flex-col border-b lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
          <h1 className="text-[16px] font-semibold">Assistente AI</h1>
          <Button variant="outline" size="sm" onClick={newConversation} disabled={busy}>
            <Plus className="size-3.5" /> Nuova
          </Button>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 lg:flex-col lg:overflow-y-auto lg:pb-4">
          {conversations.length === 0 && (
            <li className="px-2 py-1 text-[13px] text-muted-foreground">Nessuna conversazione ancora.</li>
          )}
          {conversations.map((c) => (
            <li key={c.id} className="shrink-0 lg:shrink">
              <button
                type="button"
                onClick={() => open(c.id)}
                disabled={busy}
                aria-current={c.id === convId ? 'true' : undefined}
                className={cn(
                  'w-full max-w-[220px] rounded-md px-2.5 py-1.5 text-left transition-colors lg:max-w-none',
                  c.id === convId ? 'bg-secondary' : 'hover:bg-muted',
                )}
              >
                <span className="block truncate text-[13px]">{c.title}</span>
                <span className="block text-[12px] text-muted-foreground">{formatDateTime(c.updatedAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* Chat */}
      <section aria-label="Conversazione" className="flex min-h-0 flex-col">
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-8">
          {!detail?.transcript.length && !optimistic ? (
            <div className="mx-auto flex min-h-full max-w-[620px] flex-col justify-center gap-4 py-6">
              <h2 className="text-[22px] leading-7 font-semibold tracking-[-0.01em]">Cosa vuoi sapere o fare?</h2>
              <p className="text-muted-foreground">
                L&apos;assistente consulta catalogo, magazzino, clienti e ordini di questa sessione tramite gli
                strumenti MCP. Per creare o annullare ordini e modificare giacenze ti chiederà sempre la conferma.
              </p>
              <ul className="flex flex-col gap-1.5">
                {EXAMPLES.map((ex) => (
                  <li key={ex}>
                    <button
                      type="button"
                      onClick={() => setText(ex)}
                      className="w-full rounded-md border px-3 py-2 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {ex}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ol className="mx-auto flex max-w-[720px] flex-col gap-5">
              {detail?.transcript
                .filter((t) => t.role !== 'tool')
                .map((t) => (
                  <li key={t.seq}>
                    {t.role === 'user' ? (
                      <UserBubble text={t.text} />
                    ) : (
                      <div className="flex flex-col gap-2">
                        {t.toolCalls.map((c) => {
                          const r = results.get(c.id);
                          return (
                            <p key={c.id} className="text-[12px] text-muted-foreground">
                              <span className="font-mono">{c.name}</span>{' '}
                              {r ? (r.ok ? '· ok' : `· errore ${r.errorCode ?? ''}`) : '· in attesa'}
                            </p>
                          );
                        })}
                        {t.text && <AssistantText text={t.text} />}
                      </div>
                    )}
                  </li>
                ))}
              {optimistic && (
                <li>
                  <UserBubble text={optimistic} />
                </li>
              )}
              {busy && (
                <li className="text-[13px] text-muted-foreground" aria-live="polite">
                  L&apos;assistente sta lavorando… i passi compaiono nella timeline.
                </li>
              )}
            </ol>
          )}
        </div>

        {/* Stato del run e azioni */}
        <div className="mx-auto w-full max-w-[784px] px-4 md:px-8">
          {error && (
            <p role="alert" className="mb-2 rounded-md bg-pill-negative px-3 py-2 text-[13px] text-pill-negative-ink">
              {error}
            </p>
          )}
          {awaiting && !busy && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-pill-warning px-3 py-2 text-[13px] text-pill-warning-ink">
              <span>Un&apos;operazione attende la tua conferma: la chat è bloccata finché non decidi.</span>
              <span className="flex gap-2">
                <Button size="sm" variant="outline" onClick={cancel}>
                  <Square className="size-3" /> Interrompi
                </Button>
                <Button size="sm" onClick={() => setDialogOpen(true)}>
                  Rivedi e decidi
                </Button>
              </span>
            </div>
          )}
          {run?.status === 'interrupted' && !busy && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-md bg-pill-warning px-3 py-2 text-[13px] text-pill-warning-ink">
              <span>L&apos;ultima richiesta si è interrotta prima di finire.</span>
              <Button size="sm" onClick={recover}>
                <RotateCcw className="size-3" /> Riprendi
              </Button>
            </div>
          )}
        </div>

        {/* Su schermi stretti la timeline sta qui, apribile */}
        {(steps.length > 0 || busy) && (
          <details className="mx-auto mb-2 w-full max-w-[784px] px-4 md:px-8 lg:hidden">
            <summary className="cursor-pointer text-[13px] text-muted-foreground">
              Passi dell&apos;agente ({steps.length})
            </summary>
            <RunSummary run={run} live={live} busy={busy} />
            <RunTimeline steps={steps} running={busy} />
          </details>
        )}

        {/* Composizione */}
        <form
          className="mx-auto w-full max-w-[784px] px-4 pb-4 md:px-8"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <div className="rounded-lg border bg-background focus-within:ring-2 focus-within:ring-ring">
            <label htmlFor="messaggio" className="sr-only">
              Messaggio per l&apos;assistente
            </label>
            <textarea
              id="messaggio"
              value={text}
              maxLength={MAX_CHARS}
              rows={2}
              disabled={locked}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={
                !aiEnabled
                  ? "L'assistente è disattivato dall'amministratore."
                  : usable.length === 0
                    ? 'Nessun modello configurato su questo server.'
                    : 'Scrivi una richiesta… (Invio per mandare, Maiusc+Invio per andare a capo)'
              }
              className="block w-full resize-none bg-transparent px-3 pt-2.5 outline-none placeholder:text-muted-foreground disabled:opacity-60"
            />
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <div className="flex items-center gap-2">
                <label htmlFor="modello" className="sr-only">
                  Modello
                </label>
                <select
                  id="modello"
                  value={model}
                  disabled={busy}
                  onChange={(e) => {
                    setPicked(e.target.value);
                    const [provider, ...rest] = e.target.value.split('/');
                    writePrefs({ ...readPrefs(), provider, modelId: rest.join('/') });
                  }}
                  className="h-7 max-w-[200px] rounded-md border border-input bg-background px-1.5 text-[12px]"
                >
                  {models.map((m) => (
                    <option
                      key={`${m.provider}/${m.modelId}`}
                      value={`${m.provider}/${m.modelId}`}
                      disabled={!m.enabled || !m.configured}
                    >
                      {m.displayName}
                      {!m.configured ? ' (non configurato)' : !m.enabled ? ' (disattivato)' : ''}
                    </option>
                  ))}
                </select>
                <span className="num text-[12px] text-muted-foreground">
                  {formatInt(text.length)}/{formatInt(MAX_CHARS)}
                </span>
              </div>
              <Button type="submit" size="icon" disabled={locked || !text.trim()} aria-label="Invia">
                <ArrowUp className="size-4" />
              </Button>
            </div>
          </div>
        </form>
      </section>

      {/* Timeline e riepilogo */}
      <aside
        aria-label="Timeline dell'agente"
        className="hidden min-h-0 flex-col overflow-y-auto border-l px-4 pt-4 pb-4 lg:flex"
      >
        <h2 className="text-[16px] font-semibold">Timeline</h2>
        <RunSummary run={run} live={live} busy={busy} />
        <RunTimeline steps={steps} running={busy} />
      </aside>

      {pending && (
        <ConfirmationDialog
          pending={pending}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          onDecide={decide}
          busy={busy}
        />
      )}
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return <div className="ml-auto max-w-[85%] rounded-lg bg-secondary px-3 py-2 whitespace-pre-wrap">{text}</div>;
}

/** Testo dell'assistente: markdown semplice, senza HTML grezzo (react-markdown non esegue HTML). */
function AssistantText({ text }: { text: string }) {
  return (
    <div className="prose-sm max-w-none leading-6 [&_li]:ml-5 [&_ol]:list-decimal [&_p+p]:mt-2 [&_strong]:font-semibold [&_table]:my-2 [&_td]:border-b [&_td]:border-rule [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:text-[12px] [&_th]:font-normal [&_th]:text-muted-foreground [&_ul]:list-disc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
              {children}
            </a>
          ),
          img: () => null,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function RunSummary({
  run,
  live,
  busy,
}: {
  run: RunOutcome | null;
  live: { model: string; inTok: number; outTok: number; cost: number } | null;
  busy: boolean;
}) {
  if (busy && live)
    return (
      <dl className="num my-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-md bg-raised px-3 py-2 text-[12px]">
        <dt className="text-muted-foreground">Modello</dt>
        <dd className="truncate text-right">{live.model}</dd>
        <dt className="text-muted-foreground">Token</dt>
        <dd className="text-right">
          {formatInt(live.inTok)} in · {formatInt(live.outTok)} out
        </dd>
        <dt className="text-muted-foreground">Costo stimato</dt>
        <dd className="text-right">{formatUsd(live.cost)}</dd>
      </dl>
    );
  if (!run) return <div className="my-3" />;
  const st = RUN_STATUS[run.status];
  return (
    <div className="my-3 flex flex-col gap-2">
      <p className="flex flex-wrap items-center gap-2">
        <Pill tone={st?.tone ?? 'neutral'}>{st?.label ?? run.status}</Pill>
        {run.stopReason && run.stopReason !== 'completed' && (
          <span className="text-[12px] text-muted-foreground">{STOP_REASON[run.stopReason] ?? run.stopReason}</span>
        )}
      </p>
      <dl className="num grid grid-cols-2 gap-x-4 gap-y-1 rounded-md bg-raised px-3 py-2 text-[12px]">
        <dt className="text-muted-foreground">Iterazioni</dt>
        <dd className="text-right">{formatInt(run.iterations)}</dd>
        <dt className="text-muted-foreground">Token</dt>
        <dd className="text-right">
          {formatInt(run.inputTokens)} in · {formatInt(run.outputTokens)} out
        </dd>
        <dt className="text-muted-foreground">Costo stimato</dt>
        <dd className="text-right">{formatUsd(run.costUsd)}</dd>
        <dt className="text-muted-foreground">Durata</dt>
        <dd className="text-right">{formatMs(run.durationMs)}</dd>
      </dl>
      <a
        href={`/log-agente/${run.runId}`}
        className="text-[12px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        Dettaglio completo nel log
      </a>
    </div>
  );
}
