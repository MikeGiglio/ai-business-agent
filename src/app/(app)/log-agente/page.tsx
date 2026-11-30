import type { Metadata } from 'next';
import Link from 'next/link';
import { FilterCards, hrefWith, Pager, SearchForm } from '@/components/app/list-controls';
import { NavSelect } from '@/components/app/nav-select';
import { Pill } from '@/components/app/primitives';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatInt, formatMs, formatUsd, RUN_STATUS, STOP_REASON } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { LogService, type RunFilter } from '@/server/logs/log-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: "Log dell'agente" };

const FILTERS: Array<{ key: RunFilter; label: string }> = [
  { key: 'tutti', label: 'Tutte' },
  { key: 'completati', label: 'Completate' },
  { key: 'in-attesa', label: 'In attesa o in corso' },
  { key: 'fermati', label: 'Fermate da una regola' },
  { key: 'errori', label: 'Errori' },
];
const LIMIT = 25;

/**
 * ESECUZIONI — domanda: «Cosa ha fatto l'agente, con quale modello, e perché si è fermato?».
 * Ogni riga porta al dettaglio con i passi, le chiamate MCP, i consumi e le conferme.
 */
export default async function AgentRunsLogPage({
  searchParams,
}: {
  searchParams: Promise<{ esito?: string; modello?: string; q?: string; da?: string }>;
}) {
  const ctx = await pageSession();
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.esito)?.key ?? 'tutti';
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const offset = Math.min(Math.max(Number(sp.da) || 0, 0), 5000);
  const logs = new LogService(getDb());
  const [counts, page] = await Promise.all([
    logs.runCounts(ctx),
    logs.listRuns(ctx, { filter, model: sp.modello?.slice(0, 120), q, limit: LIMIT, offset }),
  ]);
  const model = page.models.includes(sp.modello ?? '') ? sp.modello : undefined;
  const current = { esito: filter === 'tutti' ? undefined : filter, modello: model, q };
  const tokens = page.runs.reduce((a, r) => a + r.inputTokens + r.outputTokens, 0);

  return (
    <>
      <p className="max-w-[72ch] text-muted-foreground">
        Ogni richiesta all&apos;assistente di questa sessione, con l&apos;esito e la regola che l&apos;ha chiusa. I dati
        vengono da <code className="font-mono text-[13px]">agent_runs</code> e{' '}
        <code className="font-mono text-[13px]">agent_steps</code>, scritti dall&apos;harness passo per passo.
      </p>
      <FilterCards
        label="Filtra per esito"
        items={FILTERS.map((f) => ({
          key: f.key,
          label: f.label,
          count: counts[f.key],
          href: hrefWith('/log-agente', current, { esito: f.key === 'tutti' ? undefined : f.key, da: undefined }),
          active: f.key === filter,
        }))}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchForm
          action="/log-agente"
          value={q}
          placeholder="Cerca nel testo della richiesta"
          hidden={{ esito: current.esito, modello: model }}
        />
        <NavSelect
          id="modello-log"
          label="Modello"
          value={model ?? ''}
          options={[
            {
              value: '',
              label: 'Tutti',
              href: hrefWith('/log-agente', current, { modello: undefined, da: undefined }),
            },
            ...page.models.map((m) => ({
              value: m,
              label: m,
              href: hrefWith('/log-agente', current, { modello: m, da: undefined }),
            })),
          ]}
        />
      </div>
      <div className="flex flex-col gap-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Inizio</TableHead>
              <TableHead>Richiesta</TableHead>
              <TableHead className="hidden md:table-cell">Modello</TableHead>
              <TableHead>Esito</TableHead>
              <TableHead className="hidden text-right lg:table-cell">Iterazioni</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Token</TableHead>
              <TableHead className="hidden text-right lg:table-cell">Costo</TableHead>
              <TableHead className="hidden text-right md:table-cell">Durata</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.runs.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="h-16 text-center text-muted-foreground">
                  {counts.tutti === 0 ? (
                    <>
                      Nessuna richiesta all&apos;assistente in questa sessione.{' '}
                      <Link href="/assistente" className="text-foreground underline underline-offset-4">
                        Apri l&apos;assistente
                      </Link>
                      .
                    </>
                  ) : (
                    'Nessuna esecuzione corrisponde ai filtri.'
                  )}
                </TableCell>
              </TableRow>
            )}
            {page.runs.map((r) => (
              <TableRow key={r.id} className="relative">
                <TableCell className="text-muted-foreground">{formatDateTime(r.startedAt)}</TableCell>
                <TableCell className="max-w-[300px]">
                  <Link href={`/log-agente/${r.id}`} className="block truncate after:absolute after:inset-0">
                    {r.title}
                  </Link>
                  <span className="block font-mono text-[12px] text-muted-foreground md:hidden">{r.modelId}</span>
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">
                  <span className="font-mono text-[12px]">{r.modelId}</span>
                  <span className="block text-[12px]">prompt {r.promptVersion}</span>
                </TableCell>
                <TableCell>
                  <Pill tone={RUN_STATUS[r.status]?.tone ?? 'neutral'}>{RUN_STATUS[r.status]?.label ?? r.status}</Pill>
                  {r.stopReason && r.stopReason !== 'completed' && (
                    <span className="block text-[12px] text-muted-foreground">
                      {STOP_REASON[r.stopReason] ?? r.stopReason}
                    </span>
                  )}
                </TableCell>
                <TableCell className="num hidden text-right lg:table-cell">{formatInt(r.iterations)}</TableCell>
                <TableCell className="num hidden text-right sm:table-cell">
                  {formatInt(r.inputTokens + r.outputTokens)}
                </TableCell>
                <TableCell className="num hidden text-right lg:table-cell">{formatUsd(r.costUsd)}</TableCell>
                <TableCell className="num hidden text-right md:table-cell">{formatMs(r.durationMs)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="num text-[13px] text-muted-foreground">In questa pagina: {formatInt(tokens)} token</p>
          <div className="min-w-[260px] flex-1">
            <Pager
              total={page.total}
              offset={offset}
              limit={LIMIT}
              noun="esecuzione"
              hrefFor={(o) => hrefWith('/log-agente', current, { da: o ? String(o) : undefined })}
            />
          </div>
        </div>
      </div>
    </>
  );
}
