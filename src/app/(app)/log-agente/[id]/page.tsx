import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RunTimeline } from '@/components/agent/run-timeline';
import { Code, EmptyState, KpiStrip, Pill } from '@/components/app/primitives';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  CONFIRMATION_STATUS,
  DASH,
  formatDateTime,
  formatInt,
  formatMs,
  formatTime,
  formatUsd,
  MCP_OUTCOME,
  plural,
  RUN_STATUS,
  STOP_REASON,
} from '@/lib/format';
import { getDb } from '@/server/db/client';
import { LogService } from '@/server/logs/log-service';
import { uuidParam } from '@/server/http/params';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Dettaglio esecuzione' };

const TRIGGER: Record<string, string> = { chat: 'Chat web', cli: 'Riga di comando', test_runner: 'Test automatico' };
const json = (v: unknown) => JSON.stringify(v, null, 2);

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h3 className="text-[16px] font-semibold">{title}</h3>
        {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * DETTAGLIO DI UN'ESECUZIONE — domanda: «Cosa è successo esattamente, passo per passo?».
 * È il "log strutturato di ogni passo" richiesto dalla traccia (H4), con i collegamenti tra i tre registri:
 * passi dell'harness, chiamate MCP del server (stesso correlationId) e consumi del ledger.
 */
export default async function RunDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageSession();
  let id: string;
  try {
    id = uuidParam((await params).id, 'Esecuzione');
  } catch {
    notFound();
  }
  const d = await new LogService(getDb()).runDetail(ctx, id, { includeInternal: ctx.role === 'admin' });
  if (!d) notFound();
  const r = d.run;
  const st = RUN_STATUS[r.status];
  const limits = r.limits as { agent?: { maxIterationsDefault?: number } };
  const mcpErrors = d.toolCalls.filter(
    (t) => !['success', 'idempotent_replay', 'confirmation_required'].includes(t.outcome),
  ).length;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <nav aria-label="Percorso" className="text-[13px] text-muted-foreground">
          <Link href="/log-agente" className="hover:text-foreground">
            Esecuzioni
          </Link>{' '}
          / <Code className="text-[12px]">{r.id.slice(0, 8)}</Code>
        </nav>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 className="text-[18px] leading-7 font-semibold">{r.title}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-muted-foreground">
              <Pill tone={st?.tone ?? 'neutral'}>{st?.label ?? r.status}</Pill>
              {r.stopReason && r.stopReason !== 'completed' && <span>{STOP_REASON[r.stopReason] ?? r.stopReason}</span>}
              <span>
                {r.stopReason && r.stopReason !== 'completed' ? '· ' : ''}
                <span className="font-mono text-[13px]">{r.modelId}</span> · prompt {r.promptVersion} ·{' '}
                {TRIGGER[r.trigger] ?? r.trigger} · {formatDateTime(r.startedAt)}
              </span>
            </p>
            {r.errorCode && (
              <p className="mt-1 text-[13px] text-negative">
                Codice d&apos;errore: <span className="font-mono">{r.errorCode}</span>
                {'errorMessageInternal' in r && r.errorMessageInternal ? ` · ${String(r.errorMessageInternal)}` : ''}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href={`/assistente?conversazione=${r.conversationId}`}>Apri la conversazione</Link>
            </Button>
            <Button asChild>
              <a href={`/api/agent/runs/${r.id}/export`} download>
                Esporta JSON
              </a>
            </Button>
          </div>
        </div>
      </div>

      <KpiStrip
        items={[
          {
            label: 'Iterazioni',
            value: formatInt(r.iterations),
            note: limits.agent?.maxIterationsDefault ? `limite ${limits.agent.maxIterationsDefault}` : undefined,
          },
          {
            label: 'Token',
            value: formatInt(r.inputTokens + r.outputTokens),
            note: `${formatInt(r.inputTokens)} in · ${formatInt(r.outputTokens)} out`,
          },
          {
            label: 'Costo stimato',
            value: formatUsd(r.costUsd),
            note:
              r.usageCompleteness === 'complete' ? 'Token riportati dal fornitore' : 'Token in parte non disponibili',
          },
          {
            label: 'Durata',
            value: formatMs(r.durationMs),
            note: `${plural(d.toolCalls.length, 'chiamata MCP', 'chiamate MCP')}, ${formatInt(mcpErrors)} con errore`,
          },
        ]}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Section
          title="Passi dell'harness"
          description={`${plural(d.steps.length, 'passo registrato', 'passi registrati')} in agent_steps`}
        >
          <RunTimeline steps={d.steps} running={false} />
          <details>
            <summary className="cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">
              Dati tecnici dei passi (JSON)
            </summary>
            <pre className="mt-2 max-h-[480px] overflow-auto rounded-md bg-raised p-3 font-mono text-[13px] leading-5">
              {json(d.steps)}
            </pre>
          </details>
        </Section>

        <div className="flex flex-col gap-8">
          <Section
            title="Chiamate MCP"
            description="Registrate dal server MCP; il correlationId collega ogni riga al passo dell'harness"
          >
            {d.toolCalls.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ora</TableHead>
                    <TableHead>Strumento</TableHead>
                    <TableHead>Esito</TableHead>
                    <TableHead className="text-right">Durata</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.toolCalls.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="num text-muted-foreground">{formatTime(t.at)}</TableCell>
                      <TableCell>
                        <Code>{t.tool}</Code>
                        <span className="block text-[12px] text-muted-foreground">
                          {t.access === 'write' ? 'scrittura' : 'lettura'}
                          {t.mode === 'preview' ? ', anteprima' : t.access === 'write' ? ', esecuzione' : ''}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Pill tone={MCP_OUTCOME[t.outcome]?.tone ?? 'neutral'}>
                          {MCP_OUTCOME[t.outcome]?.label ?? t.outcome}
                        </Pill>
                        {t.errorCode && (
                          <span className="block font-mono text-[12px] text-muted-foreground">{t.errorCode}</span>
                        )}
                      </TableCell>
                      <TableCell className="num text-right">{formatMs(t.durationMs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState>Nessuna chiamata MCP in questa esecuzione.</EmptyState>
            )}
          </Section>

          <Section
            title="Chiamate al modello"
            description="Dal registro dei consumi (ai_usage_ledger), che non si cancella mai"
          >
            {d.usage.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ora</TableHead>
                    <TableHead>Esito</TableHead>
                    <TableHead className="text-right">Token in</TableHead>
                    <TableHead className="text-right">Token out</TableHead>
                    <TableHead className="text-right">Costo</TableHead>
                    <TableHead className="text-right">Latenza</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.usage.map((u, i) => (
                    <TableRow key={`${u.at}-${i}`}>
                      <TableCell className="num text-muted-foreground">{formatTime(u.at)}</TableCell>
                      <TableCell>
                        {u.callStatus === 'success' ? (
                          <Pill>Riuscita</Pill>
                        ) : (
                          <Pill tone="negative">{u.callStatus === 'lost' ? 'Persa' : 'Errore'}</Pill>
                        )}
                      </TableCell>
                      <TableCell className="num text-right">
                        {u.inputTokens != null ? formatInt(u.inputTokens) : DASH}
                      </TableCell>
                      <TableCell className="num text-right">
                        {u.outputTokens != null ? formatInt(u.outputTokens) : DASH}
                      </TableCell>
                      <TableCell className="num text-right">{formatUsd(u.estimatedCostUsd)}</TableCell>
                      <TableCell className="num text-right">{formatMs(u.latencyMs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState>Nessuna chiamata al modello registrata.</EmptyState>
            )}
          </Section>

          <Section title="Conferme" description="Operazioni di scrittura proposte dall'agente e decisione dell'utente">
            {d.confirmations.length ? (
              <ul className="divide-y divide-rule">
                {d.confirmations.map((c) => (
                  <li key={c.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <Code>{c.toolName}</Code>
                      <p className="text-[12px] text-muted-foreground">
                        Proposta {formatTime(c.createdAt)}
                        {c.decidedAt ? ` · decisa ${formatTime(c.decidedAt)}` : ''}
                        {c.consumedAt ? ` · eseguita ${formatTime(c.consumedAt)}` : ''}
                      </p>
                      {c.invalidatedReason && <p className="text-[12px] text-warning">{c.invalidatedReason}</p>}
                    </div>
                    <Pill tone={c.status === 'consumed' || c.status === 'approved' ? 'neutral' : 'warning'}>
                      {CONFIRMATION_STATUS[c.status] ?? c.status}
                    </Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState>Nessuna scrittura proposta in questa esecuzione.</EmptyState>
            )}
          </Section>

          <Section
            title="Limiti applicati"
            description="Copiati nel run al suo avvio: valgono anche se nel frattempo cambiano le impostazioni"
          >
            <pre className="max-h-72 overflow-auto rounded-md bg-raised p-3 font-mono text-[13px] leading-5">
              {json(r.limits)}
            </pre>
          </Section>
        </div>
      </div>
    </div>
  );
}
