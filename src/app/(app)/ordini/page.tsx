import type { Metadata } from 'next';
import Link from 'next/link';
import { FilterCards, hrefWith, Pager } from '@/components/app/list-controls';
import { Code, EmptyState, Page, PageHeader, Pill } from '@/components/app/primitives';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDate, formatEur, formatInt, ORDER_STATUS } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { OrderService } from '@/server/services/order-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Ordini' };

const FILTERS = [
  { key: 'tutti', label: 'Tutti', status: undefined },
  { key: 'da-confermare', label: 'Da confermare', status: 'pending' },
  { key: 'confermati', label: 'Confermati', status: 'confirmed' },
  { key: 'spediti', label: 'Spediti', status: 'shipped' },
  { key: 'consegnati', label: 'Consegnati', status: 'delivered' },
  { key: 'annullati', label: 'Annullati', status: 'cancelled' },
] as const;

const LIMIT = 25;
const CUSTOMER_RE = /^CUS-\d{5}$/;

/** ORDINI — domanda: «Quali ordini devo seguire?». I contatori per stato sono i filtri. */
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ stato?: string; cliente?: string; da?: string }>;
}) {
  const ctx = await pageSession();
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.stato) ?? FILTERS[0];
  const customer = sp.cliente && CUSTOMER_RE.test(sp.cliente) ? sp.cliente : undefined;
  const offset = Math.min(Math.max(Number(sp.da) || 0, 0), 1000);
  const service = new OrderService(getDb());
  const [counts, page] = await Promise.all([
    service.statusCounts(ctx),
    service.list(ctx, {
      ...(filter.status ? { status: filter.status } : {}),
      ...(customer ? { customer_code: customer } : {}),
      limit: LIMIT,
      offset,
    }),
  ]);
  const total = Object.values(counts).reduce((a, n) => a + n, 0);
  const current = { stato: filter.key === 'tutti' ? undefined : filter.key, cliente: customer };

  return (
    <Page>
      <PageHeader
        title="Ordini"
        finding={
          customer ? (
            <>
              Ordini del cliente <Code>{customer}</Code>.{' '}
              <Link
                href={hrefWith('/ordini', current, { cliente: undefined })}
                className="underline underline-offset-4"
              >
                Mostra tutti i clienti
              </Link>
            </>
          ) : (
            `${formatInt(counts.pending ?? 0)} da confermare e ${formatInt(counts.confirmed ?? 0)} confermati da spedire.`
          )
        }
        actions={
          <Button asChild>
            <Link href="/ordini/nuovo">Nuovo ordine</Link>
          </Button>
        }
      />
      <FilterCards
        label="Filtra per stato"
        items={FILTERS.map((f) => ({
          key: f.key,
          label: f.label,
          count: f.status ? (counts[f.status] ?? 0) : total,
          href: hrefWith('/ordini', current, { stato: f.key === 'tutti' ? undefined : f.key, da: undefined }),
          active: f.key === filter.key,
        }))}
      />
      {page.orders.length ? (
        <div className="flex flex-col gap-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Numero</TableHead>
                <TableHead className="hidden sm:table-cell">Cliente</TableHead>
                <TableHead className="hidden md:table-cell">Data</TableHead>
                <TableHead className="hidden text-right md:table-cell">Righe</TableHead>
                <TableHead>Stato</TableHead>
                <TableHead className="text-right">Totale</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.orders.map((o) => (
                <TableRow key={o.order_number} className="relative">
                  <TableCell>
                    <Link
                      href={`/ordini/${o.order_number}`}
                      className="after:absolute after:inset-0 focus-visible:underline focus-visible:outline-none"
                    >
                      <Code>{o.order_number}</Code>
                    </Link>
                    <span className="block max-w-[170px] truncate text-[13px] text-muted-foreground sm:hidden">
                      {o.customer_name}
                    </span>
                  </TableCell>
                  <TableCell className="hidden max-w-[280px] truncate sm:table-cell">{o.customer_name}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {formatDate(o.created_at)}
                  </TableCell>
                  <TableCell className="num hidden text-right md:table-cell">{formatInt(o.items_count)}</TableCell>
                  <TableCell>
                    <Pill tone={ORDER_STATUS[o.status]!.tone}>{ORDER_STATUS[o.status]!.label}</Pill>
                  </TableCell>
                  <TableCell className="num text-right">{formatEur(o.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pager
            total={page.total}
            offset={offset}
            limit={LIMIT}
            noun="ordine"
            hrefFor={(o) => hrefWith('/ordini', current, { da: o ? String(o) : undefined })}
          />
        </div>
      ) : (
        <EmptyState>Nessun ordine in questo stato.</EmptyState>
      )}
    </Page>
  );
}
