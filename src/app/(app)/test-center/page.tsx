import type { Metadata } from 'next';
import { hrefWith } from '@/components/app/list-controls';
import { NavSelect } from '@/components/app/nav-select';
import { KpiStrip, Page, PageHeader, Panel } from '@/components/app/primitives';
import { TestRunnerTable } from '@/components/app/test-runner-table';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatInt, formatMs, formatUsd } from '@/lib/format';
import { agentApi } from '@/server/agent-api/runtime';
import { getDb } from '@/server/db/client';
import { TestCenterService } from '@/server/testing/test-center-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Test Center' };

/**
 * TEST CENTER (requisiti R23–R28, U15) — domanda: «Con questo modello, quali scenari funzionano davvero?».
 * Gli esiti esistono solo se uno scenario è stato eseguito davvero (C09); un fallimento resta un fallimento.
 */
export default async function TestCenterPage({ searchParams }: { searchParams: Promise<{ modello?: string }> }) {
  await pageSession();
  const sp = await searchParams;
  const tc = new TestCenterService(getDb());
  const [models, available] = await Promise.all([tc.models(), agentApi().listModels()]);
  const usable = available.models.filter((m) => m.provider !== 'mock' && m.enabled && m.configured);

  // Modelli tra cui scegliere: quelli utilizzabili ora + quelli con esecuzioni passate (solo da consultare).
  const options = new Map<string, { label: string; usable: boolean }>();
  for (const m of usable) options.set(`${m.provider}/${m.modelId}`, { label: m.displayName, usable: true });
  for (const m of models) {
    const k = `${m.provider}/${m.modelId}`;
    if (!options.has(k)) options.set(k, { label: `${m.modelId} (solo risultati)`, usable: false });
  }
  const first = usable[0]
    ? `${usable[0].provider}/${usable[0].modelId}`
    : models[0]
      ? `${models[0].provider}/${models[0].modelId}`
      : '';
  const selected = sp.modello && options.has(sp.modello) ? sp.modello : first;
  const [provider, ...rest] = selected.split('/');
  const model = selected ? { provider: provider!, modelId: rest.join('/') } : null;
  const stats = await tc.scenarioStats(model ?? undefined);
  const forModel = models.find((m) => `${m.provider}/${m.modelId}` === selected);
  const ranLast = stats.filter((s) => s.last);
  const passedLast = ranLast.filter((s) => s.last!.status === 'passed').length;
  const canRun = Boolean(model && options.get(selected)?.usable && available.aiEnabled);

  return (
    <Page>
      <PageHeader
        title="Test Center"
        finding={
          ranLast.length
            ? `Con ${model?.modelId}: all'ultima esecuzione ${passedLast} scenari superati su ${ranLast.length} eseguiti (18 in totale).`
            : `18 scenari pronti${model ? ` per ${model.modelId}` : ''}: nessuno è ancora stato eseguito con questo modello.`
        }
        actions={
          options.size > 0 ? (
            <NavSelect
              id="modello-test"
              label="Modello"
              value={selected}
              options={[...options.entries()].map(([k, v]) => ({
                value: k,
                label: v.label,
                href: hrefWith('/test-center', {}, { modello: k }),
              }))}
            />
          ) : undefined
        }
      />
      <KpiStrip
        items={[
          {
            label: 'Esecuzioni con questo modello',
            value: formatInt(forModel?.executions ?? 0),
            muted: !forModel,
          },
          {
            label: 'Superate',
            value: forModel ? `${Math.round((forModel.passed / forModel.executions) * 100)}%` : '—',
            note: forModel ? `${formatInt(forModel.passed)} su ${formatInt(forModel.executions)}` : undefined,
            muted: !forModel,
          },
          { label: 'Tempo medio', value: formatMs(forModel?.avgDurationMs), muted: !forModel },
          {
            label: 'Costo stimato totale',
            value: formatUsd(forModel?.costUsd ?? 0),
            note: forModel ? `${formatInt(forModel.tokens)} token` : undefined,
            muted: !forModel,
          },
        ]}
      />
      <TestRunnerTable
        rows={stats}
        model={model}
        canRun={canRun}
        cannotRunReason={
          !available.aiEnabled
            ? "L'assistente è disattivato dall'amministratore."
            : !model
              ? 'Nessun modello configurato su questo server.'
              : 'Questo modello non è utilizzabile ora su questo server: puoi consultarne i risultati.'
        }
      />
      {models.length > 0 && (
        <Panel title="Confronto tra modelli" description="Tutte le esecuzioni registrate, per modello">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Modello</TableHead>
                <TableHead className="text-right">Esecuzioni</TableHead>
                <TableHead className="text-right">Superate</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Tempo medio</TableHead>
                <TableHead className="hidden text-right md:table-cell">Token</TableHead>
                <TableHead className="hidden text-right md:table-cell">Costo</TableHead>
                <TableHead className="hidden lg:table-cell">Ultima</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {models.map((m) => (
                <TableRow key={`${m.provider}/${m.modelId}`}>
                  <TableCell>
                    <span className="font-mono text-[13px]">{m.modelId}</span>
                    <span className="block text-[12px] text-muted-foreground">{m.provider}</span>
                  </TableCell>
                  <TableCell className="num text-right">{formatInt(m.executions)}</TableCell>
                  <TableCell className="num text-right">
                    {formatInt(m.passed)} ({Math.round((m.passed / m.executions) * 100)}%)
                  </TableCell>
                  <TableCell className="num hidden text-right sm:table-cell">{formatMs(m.avgDurationMs)}</TableCell>
                  <TableCell className="num hidden text-right md:table-cell">{formatInt(m.tokens)}</TableCell>
                  <TableCell className="num hidden text-right md:table-cell">{formatUsd(m.costUsd)}</TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{formatDateTime(m.last)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
    </Page>
  );
}
