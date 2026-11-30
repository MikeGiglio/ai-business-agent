import type { Metadata } from 'next';
import Link from 'next/link';
import { KpiStrip, Page, PageHeader, Pill } from '@/components/app/primitives';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatInt, formatMs, formatUsd, RUN_STATUS, STOP_REASON } from '@/lib/format';
import { agentApi } from '@/server/agent-api/runtime';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: "Log dell'agente" };

/**
 * LOG DELL'AGENTE (requisito H4, U14) — domanda: «Cosa ha fatto l'agente, con quale modello, quanto è costato?».
 * Vista essenziale della FASE 09: un run per riga. Filtri, dettaglio dei passi ed esportazione arrivano nella FASE 10.
 */
export default async function AgentLogPage() {
  const ctx = await pageSession();
  const runs = await agentApi().recentRuns(ctx, 100);
  const tokens = runs.reduce((a, r) => a + r.inputTokens + r.outputTokens, 0);
  const cost = runs.reduce((a, r) => a + r.costUsd, 0);
  const stopped = runs.filter((r) => r.stopReason && r.stopReason !== 'completed').length;

  return (
    <Page>
      <PageHeader
        title="Log dell'agente"
        finding="Ogni richiesta all'assistente in questa sessione. I passi dettagliati di un run sono nella timeline della sua conversazione."
      />
      <KpiStrip
        items={[
          { label: 'Richieste', value: formatInt(runs.length), muted: runs.length === 0 },
          {
            label: 'Token totali',
            value: formatInt(tokens),
            note: 'Ingresso + uscita, come riportati dai fornitori',
            muted: tokens === 0,
          },
          {
            label: 'Costo stimato',
            value: formatUsd(cost),
            note: 'Dal listino in ai_models; modelli locali a 0',
            muted: cost === 0,
          },
          {
            label: 'Fermate da una regola',
            value: formatInt(stopped),
            note: 'Iterazioni, budget, errori, conferme scadute…',
            muted: stopped === 0,
          },
        ]}
      />
      {/* La tabella resta anche vuota (la "cornice" della sezione), con una riga che spiega cosa manca. */}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Inizio</TableHead>
            <TableHead>Richiesta</TableHead>
            <TableHead>Modello</TableHead>
            <TableHead>Esito</TableHead>
            <TableHead className="text-right">Iterazioni</TableHead>
            <TableHead className="text-right">Token in</TableHead>
            <TableHead className="text-right">Token out</TableHead>
            <TableHead className="text-right">Costo</TableHead>
            <TableHead className="text-right">Durata</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={9} className="h-16 text-center text-muted-foreground">
                Nessuna richiesta all&apos;assistente in questa sessione.{' '}
                <Link href="/assistente" className="text-foreground underline underline-offset-4">
                  Apri l&apos;assistente
                </Link>
                .
              </TableCell>
            </TableRow>
          )}
          {runs.map((r) => (
            <TableRow key={r.id} className="relative">
              <TableCell className="text-muted-foreground">{formatDateTime(r.startedAt)}</TableCell>
              <TableCell className="max-w-[280px] truncate">
                <Link href={`/assistente?conversazione=${r.conversationId}`} className="after:absolute after:inset-0">
                  {r.title}
                </Link>
              </TableCell>
              <TableCell className="text-muted-foreground">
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
              <TableCell className="num text-right">{formatInt(r.iterations)}</TableCell>
              <TableCell className="num text-right">{formatInt(r.inputTokens)}</TableCell>
              <TableCell className="num text-right">{formatInt(r.outputTokens)}</TableCell>
              <TableCell className="num text-right">{formatUsd(r.costUsd)}</TableCell>
              <TableCell className="num text-right">{formatMs(r.durationMs)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Page>
  );
}
