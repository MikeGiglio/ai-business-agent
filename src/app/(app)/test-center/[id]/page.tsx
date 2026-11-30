import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmptyState, Page, PageHeader, Panel, Pill } from '@/components/app/primitives';
import { formatDateTime, formatInt, formatMs, formatUsd } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { scenarioById } from '@/server/testing/scenarios';
import { TestCenterService } from '@/server/testing/test-center-service';
import { pageSession } from '@/server/ui/page-session';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: `Scenario ${(await params).id}` };
}

const POLICY: Record<string, string> = {
  none: 'nessuna conferma prevista',
  approve: 'il Test Center approva',
  reject: 'il Test Center rifiuta',
  no_decision: 'nessuna decisione (resta in attesa)',
  approve_after_expiry: 'approva dopo la scadenza',
};

/** DETTAGLIO DI UNO SCENARIO — domanda: «Cosa si aspetta, e cosa è successo davvero ogni volta?». */
export default async function ScenarioPage({ params }: { params: Promise<{ id: string }> }) {
  await pageSession();
  const { id } = await params;
  const s = scenarioById(id);
  if (!s) notFound();
  const executions = await new TestCenterService(getDb()).executionsOf(s.id);
  const currentRuns = executions.filter((e) => e.current);
  const passed = currentRuns.filter((e) => e.status === 'passed').length;

  return (
    <Page>
      <nav aria-label="Percorso" className="text-[13px] text-muted-foreground">
        <Link href="/test-center" className="hover:text-foreground">
          Test Center
        </Link>{' '}
        / <span className="font-mono">{s.id}</span>
      </nav>
      <PageHeader
        title={`${s.id} · ${s.title}`}
        finding={
          currentRuns.length
            ? `Revisione ${s.revision ?? 1}: ${formatInt(passed)} esecuzioni superate su ${formatInt(currentRuns.length)} (tutti i modelli).${executions.length > currentRuns.length ? ` Altre ${formatInt(executions.length - currentRuns.length)} esecuzioni di revisioni precedenti restano consultabili sotto.` : ''}`
            : executions.length
              ? 'Nessuna esecuzione della revisione attuale: sotto quelle delle revisioni precedenti.'
              : 'Non ancora eseguito.'
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel title="Specifica" className="self-start">
          <dl className="flex flex-col gap-3">
            <div>
              <dt className="text-[12px] text-muted-foreground">Richiesta</dt>
              <dd>«{s.prompt}»</dd>
            </div>
            <div>
              <dt className="text-[12px] text-muted-foreground">Condizioni iniziali</dt>
              <dd>{s.initialConditions}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-muted-foreground">Esito atteso</dt>
              <dd>{s.expectedOutcome}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-muted-foreground">Conferme</dt>
              <dd>{POLICY[s.confirmationPolicy]}</dd>
            </div>
            {s.limitsOverride && (
              <div>
                <dt className="text-[12px] text-muted-foreground">Limiti modificati</dt>
                <dd className="font-mono text-[13px]">{JSON.stringify(s.limitsOverride)}</dd>
              </div>
            )}
            {s.faultInjection && (
              <div>
                <dt className="text-[12px] text-muted-foreground">Guasto simulato (solo sandbox)</dt>
                <dd className="font-mono text-[13px]">{s.faultInjection.tools.join(', ')}</dd>
              </div>
            )}
            <div>
              <dt className="text-[12px] text-muted-foreground">Asserzioni</dt>
              <dd>
                <ul className="mt-1 list-disc pl-5">
                  {s.assertions.map((a) => (
                    <li key={a.id}>{a.description}</li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
        </Panel>

        <section aria-labelledby="esecuzioni" className="flex min-w-0 flex-col gap-3">
          <h2 id="esecuzioni" className="text-[16px] font-semibold">
            Esecuzioni
          </h2>
          {executions.length === 0 && <EmptyState>Nessuna esecuzione: avviala dal Test Center.</EmptyState>}
          {executions.map((e) => (
            <details key={e.id} className="rounded-lg border bg-card px-4 py-3 open:pb-4">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Pill tone={e.status === 'passed' ? 'positive' : 'negative'}>
                    {e.status === 'passed' ? 'Superato' : e.status === 'failed' ? 'Fallito' : 'Errore'}
                  </Pill>
                  <span className="font-mono text-[13px]">{e.modelId}</span>
                  {!e.current && (
                    <span className="text-[12px] text-muted-foreground">
                      {e.untracked
                        ? 'prima tornata, definizione non tracciata: esclusa dalle statistiche'
                        : `revisione precedente (rev. ${e.revision}): esclusa dalle statistiche`}
                    </span>
                  )}
                </span>
                <span className="num text-[13px] text-muted-foreground">
                  {formatDateTime(e.startedAt)} · {formatMs(e.durationMs)} ·{' '}
                  {formatInt((e.inputTokens ?? 0) + (e.outputTokens ?? 0))} token · {formatUsd(e.costUsd)}
                </span>
              </summary>
              <div className="mt-3 flex flex-col gap-3">
                <ul className="flex flex-col gap-1">
                  {e.assertionResults.map((a) => (
                    <li key={a.id} className="text-[13px]">
                      <span className={a.passed ? 'text-muted-foreground' : 'font-medium text-negative'}>
                        {a.passed ? 'Superata' : 'Non superata'}
                      </span>{' '}
                      — {a.description}
                      {a.detail && <span className="block pl-4 text-muted-foreground">{a.detail}</span>}
                    </li>
                  ))}
                </ul>
                <div>
                  <p className="text-[12px] text-muted-foreground">
                    Strumenti invocati ({formatInt(e.iterations)} iterazioni)
                  </p>
                  <p className="font-mono text-[12px]">{e.toolsInvoked.join(' → ') || 'nessuno'}</p>
                </div>
                <div>
                  <p className="text-[12px] text-muted-foreground">Risposta finale dell&apos;agente</p>
                  <p className="text-[13px] whitespace-pre-wrap">{e.finalAnswer || '—'}</p>
                </div>
                <a
                  href={`/api/test-center/executions/${e.id}/log`}
                  download
                  className="self-start text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Scarica esito e log (JSON)
                </a>
              </div>
            </details>
          ))}
        </section>
      </div>
    </Page>
  );
}
