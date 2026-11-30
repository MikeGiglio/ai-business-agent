import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Metadata } from 'next';
import { Panel, Pill } from '@/components/app/primitives';
import { RefreshAvailabilityButton } from '@/components/app/refresh-availability-button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatInt, formatMs } from '@/lib/format';
import { agentApi, dbSelfCheck, mcpSelfCheck } from '@/server/agent-api/runtime';
import { getDb } from '@/server/db/client';
import { agentRuns, pendingConfirmations } from '@/server/db/schema';
import { providerBreaker } from '@/server/providers/circuit-breaker';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Stato del sistema' };
export const dynamic = 'force-dynamic';

/**
 * STATO DEL SISTEMA (monitoraggio, correzione C07) — domanda: «Funziona tutto, e se no, cosa?».
 * Ogni componente è controllato DAVVERO al caricamento della pagina, e separatamente: un fornitore AI non
 * configurato non rende "giù" il gestionale.
 */
export default async function SystemStatusPage() {
  const ctx = await pageSession();
  const db = getDb();

  const [dbCheck, mcp, models, runs, openConfirmations] = await Promise.all([
    dbSelfCheck(),
    mcpSelfCheck(ctx),
    agentApi().listModels(),
    db
      .select({ status: agentRuns.status, n: sql<number>`count(*)::int` })
      .from(agentRuns)
      .where(
        and(
          eq(agentRuns.sessionId, ctx.sessionId),
          inArray(agentRuns.status, ['running', 'awaiting_confirmation', 'interrupted']),
        ),
      )
      .groupBy(agentRuns.status),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(pendingConfirmations)
      .where(and(eq(pendingConfirmations.sessionId, ctx.sessionId), eq(pendingConfirmations.status, 'pending'))),
  ]);
  const suspended = providerBreaker.degradedKeys();
  const runBy = Object.fromEntries(runs.map((r) => [r.status, r.n])) as Record<string, number>;
  const usable = models.models.filter((m) => m.provider !== 'mock' && m.enabled && m.configured).length;
  const visible = models.models.filter((m) => m.provider !== 'mock');

  const components = [
    {
      name: 'Database PostgreSQL',
      ok: dbCheck.ok,
      detail: dbCheck.ok ? `Risponde in ${formatMs(dbCheck.ms)}` : 'Non raggiungibile',
    },
    {
      name: 'Server MCP',
      ok: mcp.ok,
      detail: mcp.ok
        ? `${formatInt(mcp.tools)} strumenti (${formatInt(mcp.writes)} di scrittura) via HTTP in ${formatMs(mcp.ms)}`
        : 'tools/list non riuscito',
    },
    {
      name: 'Assistente AI',
      ok: models.aiEnabled && usable > 0,
      detail: !models.aiEnabled
        ? "Disattivato dall'amministratore"
        : usable > 0
          ? `${formatInt(usable)} ${usable === 1 ? 'modello utilizzabile' : 'modelli utilizzabili'} su questo server`
          : 'Nessun modello configurato: il gestionale funziona, l’assistente no',
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <p className="max-w-[72ch] text-muted-foreground">
        Controlli eseguiti adesso, a ogni apertura della pagina. Il server MCP viene chiamato come lo chiama
        l&apos;agente: in HTTP, con un token legato a questa sessione.
      </p>

      <section aria-labelledby="componenti" className="flex flex-col gap-3">
        <h2 id="componenti" className="text-[16px] font-semibold">
          Componenti
        </h2>
        <ul className="grid gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-3">
          {components.map((c) => (
            <li key={c.name} className="flex flex-col gap-1 bg-card px-4 py-3">
              <p className="flex items-center justify-between gap-2">
                <span className="font-medium">{c.name}</span>
                <Pill tone={c.ok ? 'neutral' : 'negative'}>{c.ok ? 'Funziona' : 'Problema'}</Pill>
              </p>
              <p className="num text-[13px] text-muted-foreground">{c.detail}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="modelli" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="modelli" className="text-[16px] font-semibold">
              Modelli
            </h2>
            <p className="text-[13px] text-muted-foreground">
              Disponibilità verificata con le API &quot;models&quot; dei fornitori; un modello con errori ripetuti viene
              sospeso per 2 minuti.
            </p>
          </div>
          {ctx.role === 'admin' && <RefreshAvailabilityButton />}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Modello</TableHead>
              <TableHead>Configurazione</TableHead>
              <TableHead>Disponibilità</TableHead>
              <TableHead className="hidden md:table-cell">Ultima verifica</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((m) => {
              const key = `${m.provider}/${m.modelId}`;
              const wait = suspended[key];
              return (
                <TableRow key={key}>
                  <TableCell>
                    {m.displayName}
                    <span className="block font-mono text-[12px] text-muted-foreground">{m.modelId}</span>
                  </TableCell>
                  <TableCell>
                    {!m.enabled ? (
                      <Pill>Disattivato</Pill>
                    ) : !m.configured ? (
                      <Pill tone="warning">Chiave mancante</Pill>
                    ) : wait ? (
                      <Pill tone="negative">Sospeso per {wait} s</Pill>
                    ) : (
                      <Pill>Configurato</Pill>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {m.availability === 'available'
                      ? 'Disponibile'
                      : m.availability === 'unavailable'
                        ? 'Non disponibile'
                        : 'Non verificata'}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {formatDateTime(m.availabilityCheckedAt)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>

      <Panel
        title="Esecuzioni aperte in questa sessione"
        description="Il cron di manutenzione chiude quelle bloccate e le conferme scadute"
      >
        <dl className="num grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
          <div>
            <dt className="text-[12px] text-muted-foreground">In corso</dt>
            <dd className={runBy.running ? '' : 'text-muted-foreground'}>{formatInt(runBy.running ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted-foreground">In attesa di conferma</dt>
            <dd className={runBy.awaiting_confirmation ? '' : 'text-muted-foreground'}>
              {formatInt(runBy.awaiting_confirmation ?? 0)}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted-foreground">Interrotte (riprendibili)</dt>
            <dd className={runBy.interrupted ? '' : 'text-muted-foreground'}>{formatInt(runBy.interrupted ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted-foreground">Conferme aperte</dt>
            <dd className={openConfirmations[0]?.n ? '' : 'text-muted-foreground'}>
              {formatInt(openConfirmations[0]?.n ?? 0)}
            </dd>
          </div>
        </dl>
      </Panel>
    </div>
  );
}
