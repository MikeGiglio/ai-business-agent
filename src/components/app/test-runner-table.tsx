'use client';

import { Play } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Pill } from '@/components/app/primitives';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { postJson } from '@/lib/agent-client';
import { formatInt, formatMs } from '@/lib/format';

export interface ScenarioRow {
  id: string;
  title: string;
  category: 'read' | 'write' | 'anomaly' | 'security';
  confirmationPolicy: string;
  executions: number;
  passed: number;
  avgDurationMs: number | null;
  last: { id: string; status: string; startedAt: string; modelId: string } | null;
}

const CATEGORY: Record<ScenarioRow['category'], string> = {
  read: 'Lettura',
  write: 'Scrittura',
  anomaly: 'Anomalia',
  security: 'Sicurezza',
};
const POLICY: Record<string, string> = {
  none: '—',
  approve: 'approva',
  reject: 'rifiuta',
  no_decision: 'nessuna decisione',
  approve_after_expiry: 'approva dopo la scadenza',
};
const STATUS: Record<string, { label: string; tone: 'neutral' | 'warning' | 'positive' | 'negative' }> = {
  passed: { label: 'Superato', tone: 'positive' },
  failed: { label: 'Fallito', tone: 'negative' },
  error: { label: 'Errore', tone: 'negative' },
};

/**
 * Tabella degli scenari con esecuzione reale: ogni clic avvia UNA richiesta (POST /api/test-center/run) che crea una
 * sandbox nuova, fa lavorare l'agente con il modello scelto e valuta le asserzioni. «Esegui tutti» li lancia uno alla volta.
 */
export function TestRunnerTable({
  rows,
  model,
  canRun,
  cannotRunReason,
}: {
  rows: ScenarioRow[];
  model: { provider: string; modelId: string } | null;
  canRun: boolean;
  cannotRunReason: string | null;
}) {
  const router = useRouter();
  const [running, setRunning] = useState<string | null>(null);
  const [queue, setQueue] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopRequested, setStopRequested] = useState(false);
  const stopRef = useRef(false);

  const runOne = async (id: string) => {
    if (!model) return false;
    setRunning(id);
    setError(null);
    try {
      await postJson('/api/test-center/run', { scenarioId: id, provider: model.provider, modelId: model.modelId });
      router.refresh();
      return true;
    } catch (e) {
      setError(`${id}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      setRunning(null);
    }
  };

  const runAll = async () => {
    stopRef.current = false;
    setStopRequested(false);
    setQueue({ done: 0, total: rows.length });
    for (let i = 0; i < rows.length; i++) {
      // Il pulsante "Ferma" vale tra uno scenario e l'altro: quello in corso arriva comunque alla fine.
      if (stopRef.current) break;
      const ok = await runOne(rows[i]!.id);
      setQueue({ done: i + 1, total: rows.length });
      if (!ok) break;
    }
    setQueue(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground" aria-live="polite">
          {queue
            ? `Esecuzione in corso: ${queue.done} di ${queue.total} scenari${running ? ` (ora ${running})` : ''}…`
            : running
              ? `Eseguo ${running}…`
              : canRun
                ? 'Ogni esecuzione usa una sandbox nuova con i dati iniziali: non tocca i tuoi dati.'
                : cannotRunReason}
        </p>
        <div className="flex gap-2">
          {queue && (
            <Button
              variant="outline"
              onClick={() => {
                stopRef.current = true;
                setStopRequested(true);
              }}
              disabled={stopRequested}
            >
              {stopRequested ? 'Mi fermo dopo questo…' : 'Ferma'}
            </Button>
          )}
          <Button onClick={runAll} disabled={!canRun || Boolean(running) || Boolean(queue)}>
            <Play className="size-3.5" /> Esegui tutti
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-pill-negative px-3 py-2 text-[13px] text-pill-negative-ink">
          {error}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Scenario</TableHead>
            <TableHead className="hidden md:table-cell">Tipo</TableHead>
            <TableHead className="hidden lg:table-cell">Conferma</TableHead>
            <TableHead>Ultimo esito</TableHead>
            <TableHead className="hidden text-right sm:table-cell">Superati</TableHead>
            <TableHead className="hidden text-right lg:table-cell">Tempo medio</TableHead>
            <TableHead>
              <span className="sr-only">Azioni</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const st = r.last ? STATUS[r.last.status] : null;
            return (
              <TableRow key={r.id}>
                <TableCell className="max-w-[360px]">
                  <Link href={`/test-center/${r.id}`} className="hover:underline">
                    <span className="font-mono text-[13px]">{r.id}</span> <span className="truncate">{r.title}</span>
                  </Link>
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">{CATEGORY[r.category]}</TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">
                  {POLICY[r.confirmationPolicy] ?? r.confirmationPolicy}
                </TableCell>
                <TableCell>
                  {running === r.id ? (
                    <Pill>In esecuzione…</Pill>
                  ) : st ? (
                    <Pill tone={st.tone}>{st.label}</Pill>
                  ) : (
                    <span className="text-muted-foreground">Mai eseguito</span>
                  )}
                </TableCell>
                <TableCell className="num hidden text-right sm:table-cell">
                  {r.executions ? (
                    `${formatInt(r.passed)}/${formatInt(r.executions)}`
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="num hidden text-right lg:table-cell">{formatMs(r.avgDurationMs)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!canRun || Boolean(running) || Boolean(queue)}
                    onClick={() => void runOne(r.id)}
                    aria-label={`Esegui ${r.id}`}
                  >
                    Esegui
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
