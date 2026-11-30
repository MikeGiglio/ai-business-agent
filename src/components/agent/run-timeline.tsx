'use client';

import { AlertTriangle, Cpu, Hand, Plug, RotateCcw, ShieldCheck, Square, Wrench } from 'lucide-react';
import type { StepData } from '@/lib/agent-client';
import { formatInt, formatMs, formatTime, formatUsd, plural, STOP_REASON } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Unisce i passi per chiave: l'evento "completato" arriva con la stessa chiave dell'"avviato" (FASE 06). */
export function mergeSteps(prev: StepData[], incoming: StepData[]): StepData[] {
  const map = new Map(prev.map((s) => [s.stepKey, s]));
  for (const s of incoming) {
    const old = map.get(s.stepKey);
    map.set(
      s.stepKey,
      old
        ? {
            ...old,
            status: s.status,
            durationMs: s.durationMs ?? old.durationMs,
            payload: { ...old.payload, ...s.payload },
          }
        : s,
    );
  }
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}

const READ_WRITE: Record<string, string> = { read: 'lettura', write: 'scrittura' };

interface Described {
  icon: typeof Cpu;
  title: React.ReactNode;
  meta?: React.ReactNode;
  tone?: 'default' | 'negative' | 'warning' | 'accent';
  hidden?: boolean;
}

function describe(s: StepData): Described {
  const p = s.payload as Record<string, unknown>;
  switch (s.type) {
    case 'run_started': {
      const tools = (p.tools as Array<{ access: string }> | undefined) ?? [];
      const writes = tools.filter((t) => t.access === 'write').length;
      return {
        icon: Plug,
        title: 'Strumenti scoperti via MCP',
        meta: `${tools.length} strumenti: ${tools.length - writes} di lettura, ${writes} di scrittura`,
      };
    }
    case 'model_request':
      if (s.stepKey.endsWith(':response')) return { icon: Cpu, title: '', hidden: true };
      return {
        icon: Cpu,
        title: `Chiamata al modello ${String(p.model ?? '')}`,
        meta:
          s.status === 'failed'
            ? `Errore del fornitore: ${String((p.error as { kind?: string })?.kind ?? 'sconosciuto')}`
            : `${plural(Number(p.messages ?? 0), 'messaggio', 'messaggi')} · circa ${formatInt(Number(p.estimated_prompt_tokens ?? 0))} token stimati`,
        tone: s.status === 'failed' ? 'negative' : 'default',
      };
    case 'model_response': {
      const u = (p.usage ?? {}) as { inputTokens?: number | null; outputTokens?: number | null };
      const calls = (p.tool_calls as Array<{ name: string }> | undefined) ?? [];
      const stop = String(p.stop_reason ?? '');
      return {
        icon: Cpu,
        title: calls.length ? `Il modello propone ${calls.map((c) => c.name).join(', ')}` : 'Il modello risponde',
        meta: `${u.inputTokens != null ? formatInt(u.inputTokens) : '—'} token in · ${u.outputTokens != null ? formatInt(u.outputTokens) : '—'} out · ${formatUsd(Number(p.cost_usd ?? 0))}${stop === 'max_tokens' ? ' · risposta troncata' : ''}`,
        tone: 'default',
      };
    }
    case 'tool_validation':
      return {
        icon: AlertTriangle,
        title: `Parametri non validi per ${String(p.tool ?? 'lo strumento')}`,
        meta: 'L’errore torna al modello, che può correggersi',
        tone: 'warning',
      };
    case 'tool_call': {
      const access = String(p.access ?? 'read');
      const preview = p.mode === 'preview';
      return {
        icon: Wrench,
        title: (
          <>
            MCP → <span className="font-mono text-[12px]">{String(p.tool)}</span>
          </>
        ),
        meta: `${READ_WRITE[access] ?? access}${preview ? ', anteprima' : access === 'write' ? ', esecuzione confermata' : ''} · ${JSON.stringify(p.arguments ?? {}).slice(0, 120)}`,
        tone: access === 'write' ? 'accent' : 'default',
      };
    }
    case 'tool_result': {
      const err = p.error as { code?: string } | undefined;
      return {
        icon: Wrench,
        title: (
          <>
            MCP ← <span className="font-mono text-[12px]">{String(p.tool)}</span>
            {s.status === 'failed' ? ` · errore ${err?.code ?? ''}` : ' · ok'}
          </>
        ),
        tone: s.status === 'failed' ? 'negative' : 'default',
      };
    }
    case 'confirmation_requested':
      return {
        icon: Hand,
        title: 'In attesa della tua conferma',
        meta: `Anteprima di ${String(p.tool)} calcolata dal server`,
        tone: 'warning',
      };
    case 'confirmation_decided': {
      const d = String(p.decision ?? '');
      const label: Record<string, string> = {
        approved: 'Approvata',
        rejected: 'Rifiutata',
        expired: 'Scaduta',
        invalidated: 'Non più valida (dati cambiati)',
      };
      return {
        icon: ShieldCheck,
        title: `Conferma: ${label[d] ?? d}`,
        tone: d === 'approved' ? 'accent' : 'warning',
      };
    }
    case 'retry':
      return {
        icon: RotateCcw,
        title: 'Nuovo tentativo dopo un errore temporaneo',
        meta: `attesa ${formatMs(Number(p.wait_ms ?? 0))}`,
        tone: 'warning',
      };
    case 'recovery':
      return { icon: RotateCcw, title: 'Ripresa dopo un’interruzione', tone: 'warning' };
    case 'error':
      return { icon: AlertTriangle, title: 'Errore', meta: String(p.where ?? ''), tone: 'negative' };
    case 'stop': {
      const reason = String(p.stop_reason ?? '');
      return {
        icon: Square,
        title: reason === 'completed' ? 'Fine: risposta all’utente' : `Arresto: ${STOP_REASON[reason] ?? reason}`,
        tone: reason === 'completed' ? 'default' : 'warning',
      };
    }
    default:
      return { icon: Cpu, title: s.type };
  }
}

const TONE = {
  default: 'text-muted-foreground',
  accent: 'text-chart-1',
  warning: 'text-warning',
  negative: 'text-negative',
};

/**
 * TIMELINE DEL RUN: ogni passo del ciclo agentico come lo registra l'harness (agent_steps), in tempo reale.
 * Le scritture sono segnate nell'unica tinta dei dati; errori e attese nei toni di stato.
 */
export function RunTimeline({ steps, running }: { steps: StepData[]; running: boolean }) {
  const items = steps.map((s) => ({ s, d: describe(s) })).filter((x) => !x.d.hidden);
  if (!items.length)
    return (
      <p className="rounded-md border border-dashed px-3 py-6 text-center text-[13px] text-muted-foreground">
        {running ? 'Avvio…' : 'I passi dell’agente compariranno qui mentre lavora.'}
      </p>
    );
  return (
    <ol aria-label="Passi dell'agente" className="flex flex-col">
      {items.map(({ s, d }) => {
        const Icon = d.icon;
        return (
          <li
            key={s.stepKey}
            className="grid grid-cols-[16px_1fr_auto] gap-x-2.5 border-b border-rule py-2 last:border-0"
          >
            <Icon className={cn('mt-0.5 size-4', TONE[d.tone ?? 'default'])} strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <p className={cn('text-[13px] leading-5', d.tone === 'negative' && 'text-negative')}>
                {d.title}
                {s.status === 'started' && running && <span className="text-muted-foreground"> …</span>}
              </p>
              {d.meta && <p className="text-[12px] leading-4 break-words text-muted-foreground">{d.meta}</p>}
            </div>
            <p className="num text-right text-[12px] leading-5 text-muted-foreground">
              {s.durationMs != null ? formatMs(s.durationMs) : formatTime(s.at)}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
