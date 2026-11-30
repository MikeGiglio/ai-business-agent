import type { Metadata } from 'next';
import Link from 'next/link';
import { FilterCards, hrefWith, Pager, SearchForm } from '@/components/app/list-controls';
import { Code, EmptyState, Page, PageHeader, Pill } from '@/components/app/primitives';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatInt } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { CustomerService } from '@/server/services/customer-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Clienti' };

const FILTERS = [
  { key: 'tutti', label: 'Tutti', type: undefined },
  { key: 'aziende', label: 'Aziende', type: 'business' },
  { key: 'privati', label: 'Privati', type: 'consumer' },
] as const;
const LIMIT = 50;

/** CLIENTI — domanda: «Chi è questo cliente e come lo trovo?». Anagrafica sintetica, email su domini di esempio. */
export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tipo?: string; da?: string }>;
}) {
  const ctx = await pageSession();
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.tipo) ?? FILTERS[0];
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const offset = Math.min(Math.max(Number(sp.da) || 0, 0), 1000);
  const service = new CustomerService(getDb());
  const [counts, rows] = await Promise.all([
    service.typeCounts(),
    service.list(ctx, { query: q, ...(filter.type ? { type: filter.type } : {}), limit: LIMIT, offset }),
  ]);
  const totalForFilter = filter.type ? counts[filter.type] : counts.business + counts.consumer;
  const current = { tipo: filter.key === 'tutti' ? undefined : filter.key, q };

  return (
    <Page>
      <PageHeader
        title="Clienti"
        finding={`${formatInt(counts.business)} aziende e ${formatInt(counts.consumer)} privati. Clienti con lo stesso cognome (es. Rossi) vanno distinti dal codice.`}
      />
      <FilterCards
        label="Filtra per tipo di cliente"
        items={FILTERS.map((f) => ({
          key: f.key,
          label: f.label,
          count: f.type ? counts[f.type] : counts.business + counts.consumer,
          href: hrefWith('/clienti', current, { tipo: f.key === 'tutti' ? undefined : f.key, da: undefined }),
          active: f.key === filter.key,
        }))}
      />
      <SearchForm
        action="/clienti"
        value={q}
        placeholder="Cerca per nome, ragione sociale o codice"
        hidden={{ tipo: current.tipo }}
      />
      {rows.length ? (
        <div className="flex flex-col gap-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Codice</TableHead>
                <TableHead className="hidden sm:table-cell">Cliente</TableHead>
                <TableHead className="hidden md:table-cell">Tipo</TableHead>
                <TableHead className="hidden lg:table-cell">Città</TableHead>
                <TableHead className="hidden lg:table-cell">Email</TableHead>
                <TableHead>Stato</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.customer_code} className="relative">
                  <TableCell>
                    <Link
                      href={`/clienti/${c.customer_code}`}
                      className="after:absolute after:inset-0 focus-visible:underline focus-visible:outline-none"
                    >
                      <Code>{c.customer_code}</Code>
                    </Link>
                    <span className="block max-w-[170px] truncate text-[13px] text-muted-foreground sm:hidden">
                      {String(c.display_name)}
                    </span>
                  </TableCell>
                  <TableCell className="hidden max-w-[280px] truncate sm:table-cell">
                    {String(c.display_name)}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {c.customer_type === 'business' ? 'Azienda' : 'Privato'}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">
                    {String(c.city ?? '—')} {c.province ? `(${String(c.province)})` : ''}
                  </TableCell>
                  <TableCell className="hidden max-w-[240px] truncate text-muted-foreground lg:table-cell">
                    {String(c.email)}
                  </TableCell>
                  <TableCell>{c.is_active ? <Pill>Attivo</Pill> : <Pill tone="warning">Disattivato</Pill>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!q && (
            <Pager
              total={totalForFilter}
              offset={offset}
              limit={LIMIT}
              noun="cliente"
              hrefFor={(o) => hrefWith('/clienti', current, { da: o ? String(o) : undefined })}
            />
          )}
        </div>
      ) : (
        <EmptyState>Nessun cliente corrisponde alla ricerca.</EmptyState>
      )}
    </Page>
  );
}
