import type { Metadata } from 'next';
import { LineChart } from '@/components/charts/line-chart';
import { EmptyState, KpiStrip, Panel, Pill } from '@/components/app/primitives';
import { ReconciliationForm } from '@/components/app/reconciliation-form';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatInt, formatMs, formatUsd } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { LogService } from '@/server/logs/log-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Consumi AI' };

type Usage = Awaited<ReturnType<LogService['usageSummary']>>;

function UsageBlock({ usage, title, description }: { usage: Usage; title: string; description: string }) {
  const t = usage.totals;
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-[16px] font-semibold">{title}</h2>
        <p className="text-[13px] text-muted-foreground">{description}</p>
      </div>
      <KpiStrip
        items={[
          {
            label: 'Chiamate al modello',
            value: formatInt(t.calls),
            note: `${formatInt(t.errors)} non riuscite`,
            muted: t.calls === 0,
          },
          { label: 'Token in ingresso', value: formatInt(t.inputTokens), muted: t.inputTokens === 0 },
          { label: 'Token in uscita', value: formatInt(t.outputTokens), muted: t.outputTokens === 0 },
          {
            label: 'Costo stimato',
            value: formatUsd(t.costUsd),
            note: t.missingUsage
              ? `${formatInt(t.missingUsage)} chiamate senza conteggio dei token`
              : 'Dai token e dal listino',
            muted: t.costUsd === 0,
          },
        ]}
      />
      {usage.byModel.length ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Modello</TableHead>
                <TableHead className="text-right">Chiamate</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Token in</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Token out</TableHead>
                <TableHead className="text-right">Costo</TableHead>
                <TableHead className="hidden text-right md:table-cell">Latenza media</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usage.byModel.map((m) => (
                <TableRow key={`${m.provider}/${m.modelId}`}>
                  <TableCell>
                    <span className="font-mono text-[13px]">{m.modelId}</span>
                    <span className="block text-[12px] text-muted-foreground">{m.provider}</span>
                  </TableCell>
                  <TableCell className="num text-right">
                    {formatInt(m.calls)}
                    {m.errors > 0 && (
                      <span className="block text-[12px] text-negative">{formatInt(m.errors)} errori</span>
                    )}
                  </TableCell>
                  <TableCell className="num hidden text-right sm:table-cell">{formatInt(m.inputTokens)}</TableCell>
                  <TableCell className="num hidden text-right sm:table-cell">{formatInt(m.outputTokens)}</TableCell>
                  <TableCell className="num text-right">{formatUsd(m.costUsd)}</TableCell>
                  <TableCell className="num hidden text-right md:table-cell">{formatMs(m.avgLatencyMs)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Panel title="Token al giorno" description="Ingresso + uscita, fuso orario di Roma">
            {usage.byDay.length >= 2 ? (
              <LineChart
                points={usage.byDay.map((d) => ({
                  label: d.day.slice(8, 10) + '/' + d.day.slice(5, 7),
                  value: d.tokens,
                }))}
                format={(v) => new Intl.NumberFormat('it-IT').format(v)}
                height={160}
                summary={`Token consumati al giorno, ${usage.byDay.length} giorni con attività.`}
              />
            ) : (
              <p className="num text-muted-foreground">
                {usage.byDay[0]
                  ? `Un solo giorno di attività (${usage.byDay[0].day}): ${formatInt(usage.byDay[0].tokens)} token.`
                  : '—'}
              </p>
            )}
          </Panel>
        </div>
      ) : (
        <EmptyState>Nessuna chiamata al modello in questo periodo.</EmptyState>
      )}
    </section>
  );
}

/**
 * CONSUMI AI (requisiti R27 e U14) — domanda: «Quanto sta consumando l'agente, e quanto costa davvero?».
 * I numeri vengono dal ledger, che non si cancella con le sessioni (C01). I costi sono STIMATI; quelli REALI
 * li registra l'amministratore leggendo le console dei fornitori.
 */
export default async function UsagePage() {
  const ctx = await pageSession();
  const logs = new LogService(getDb());
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const isAdmin = ctx.role === 'admin';
  const [session, global, reconciliations] = await Promise.all([
    logs.usageSummary(ctx, { scope: 'session', since: new Date(0) }),
    isAdmin ? logs.usageSummary(ctx, { scope: 'global', since: monthStart }) : Promise.resolve(null),
    isAdmin ? logs.reconciliations() : Promise.resolve([]),
  ]);
  const period = monthStart.toISOString().slice(0, 7);

  return (
    <div className="flex flex-col gap-10">
      <UsageBlock
        usage={session}
        title="Questa sessione"
        description="Tutte le chiamate al modello fatte dall'assistente in questa sessione demo."
      />
      {global && (
        <UsageBlock
          usage={global}
          title={`Intera applicazione, ${period}`}
          description="Tutte le sessioni del mese, anche quelle già cancellate: il ledger resta (correzione C01)."
        />
      )}
      {isAdmin && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-[16px] font-semibold">Costi reali e stimati</h2>
            <p className="max-w-[72ch] text-[13px] text-muted-foreground">
              L&apos;app stima i costi dai token restituiti dai fornitori e dal listino in{' '}
              <code className="font-mono text-[13px]">ai_models</code>. A fine mese il costo vero si legge sulla console
              del fornitore e si registra qui: la differenza è un dato per l&apos;elaborato.
            </p>
          </div>
          {reconciliations.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mese</TableHead>
                  <TableHead>Fornitore</TableHead>
                  <TableHead className="text-right">Stimato</TableHead>
                  <TableHead className="text-right">Reale</TableHead>
                  <TableHead className="text-right">Differenza</TableHead>
                  <TableHead className="hidden md:table-cell">Fonte</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reconciliations.map((r) => {
                  const diff = r.realCostUsd - r.estimatedCostUsd;
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="num">{r.period}</TableCell>
                      <TableCell>{r.provider}</TableCell>
                      <TableCell className="num text-right">{formatUsd(r.estimatedCostUsd)}</TableCell>
                      <TableCell className="num text-right">{formatUsd(r.realCostUsd)}</TableCell>
                      <TableCell className="num text-right">
                        {diff === 0 ? (
                          <span className="text-muted-foreground">0</span>
                        ) : (
                          <Pill tone={Math.abs(diff) > 0.1 * Math.max(r.realCostUsd, 0.0001) ? 'warning' : 'neutral'}>
                            {diff > 0 ? '+' : '−'}
                            {formatUsd(Math.abs(diff))}
                          </Pill>
                        )}
                      </TableCell>
                      <TableCell className="hidden max-w-[260px] truncate text-muted-foreground md:table-cell">
                        {r.source}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <EmptyState>Nessun costo reale registrato finora.</EmptyState>
          )}
          <Panel title="Registra un costo reale">
            <ReconciliationForm defaultPeriod={period} />
          </Panel>
        </section>
      )}
    </div>
  );
}
