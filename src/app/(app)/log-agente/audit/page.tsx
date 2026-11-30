import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/app/primitives';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { LogService } from '@/server/logs/log-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Audit' };

const ACTOR: Record<string, string> = {
  system: 'Sistema',
  user: 'Operatore',
  admin: 'Amministratore',
  agent: 'Agente',
  test_runner: 'Test automatico',
};

/**
 * AUDIT (solo amministratore) — domanda: «Chi ha fatto cosa, e quando?».
 * Tabella in sola aggiunta (trigger nel database), conservazione di 90 giorni con il job del cron.
 */
export default async function AuditPage({ searchParams }: { searchParams: Promise<{ prima?: string }> }) {
  const ctx = await pageSession();
  if (ctx.role !== 'admin') {
    return (
      <EmptyState>
        Il registro di audit è riservato all&apos;amministratore. Le tue attività sono comunque registrate.
      </EmptyState>
    );
  }
  const sp = await searchParams;
  const before = Number(sp.prima) > 0 ? Number(sp.prima) : undefined;
  const rows = await new LogService(getDb()).listAudit({ limit: 100, before });
  const last = rows.at(-1);
  return (
    <>
      <p className="max-w-[72ch] text-muted-foreground">
        Registro in sola aggiunta: il database rifiuta modifiche e cancellazioni, tranne la pulizia automatica delle
        righe più vecchie di 90 giorni. I metadati non contengono segreti.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Quando</TableHead>
            <TableHead>Chi</TableHead>
            <TableHead>Azione</TableHead>
            <TableHead className="hidden md:table-cell">Oggetto</TableHead>
            <TableHead className="hidden lg:table-cell">Dettagli</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={5} className="h-16 text-center text-muted-foreground">
                Nessuna voce di audit.
              </TableCell>
            </TableRow>
          )}
          {rows.map((a) => (
            <TableRow key={a.id}>
              <TableCell className="text-muted-foreground">{formatDateTime(a.at)}</TableCell>
              <TableCell>{ACTOR[a.actorType] ?? a.actorType}</TableCell>
              <TableCell className="font-mono text-[13px]">{a.action}</TableCell>
              <TableCell className="hidden text-muted-foreground md:table-cell">
                {a.entityType ? `${a.entityType} ${a.entityId ?? ''}` : '—'}
              </TableCell>
              <TableCell className="hidden max-w-[360px] truncate font-mono text-[12px] text-muted-foreground lg:table-cell">
                {JSON.stringify(a.metadata)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length === 100 && last && (
        <Link
          href={`/log-agente/audit?prima=${last.id}`}
          className="self-start text-[13px] text-muted-foreground hover:text-foreground"
        >
          Voci precedenti
        </Link>
      )}
    </>
  );
}
