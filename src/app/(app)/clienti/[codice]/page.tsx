import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Code, EmptyState, KpiStrip, Page, PageHeader, Panel, Pill } from '@/components/app/primitives';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DASH, formatDate, formatEur, formatInt, ORDER_STATUS } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { CustomerService } from '@/server/services/customer-service';
import { isDomainError } from '@/server/services/errors';
import { OrderService } from '@/server/services/order-service';
import { pageSession } from '@/server/ui/page-session';

export async function generateMetadata({ params }: { params: Promise<{ codice: string }> }): Promise<Metadata> {
  return { title: `Cliente ${(await params).codice}` };
}

/** DETTAGLIO CLIENTE — domanda: «Quanto e cosa compra questo cliente, e ha ordini aperti?». */
export default async function CustomerDetailPage({ params }: { params: Promise<{ codice: string }> }) {
  const ctx = await pageSession();
  const { codice } = await params;
  const db = getDb();
  let found;
  try {
    found = await new CustomerService(db).find(ctx, { customer_code: codice });
  } catch (e) {
    if (isDomainError(e)) notFound();
    throw e;
  }
  if (!('customer' in found)) notFound();
  const { customer: c, stats } = found as {
    customer: Record<string, unknown> & { customer_code: string; display_name: string };
    stats: { orders_count: number; total_spent: number; last_order_at: string | null; open_orders: number };
  };
  const orders = await new OrderService(db).list(ctx, { customer_code: c.customer_code, limit: 10 });

  return (
    <Page>
      <nav aria-label="Percorso" className="text-[13px] text-muted-foreground">
        <Link href="/clienti" className="hover:text-foreground">
          Clienti
        </Link>{' '}
        / <Code>{c.customer_code}</Code>
      </nav>
      <PageHeader
        title={c.display_name}
        finding={
          <>
            <Code>{c.customer_code}</Code> · {c.customer_type === 'business' ? 'Azienda' : 'Privato'} ·{' '}
            {String(c.city ?? DASH)} · {String(c.email)}
            {!c.is_active && (
              <>
                {' '}
                <Pill tone="warning">Disattivato</Pill>
              </>
            )}
          </>
        }
        actions={
          <Button asChild variant="outline">
            <Link
              href={`/assistente?domanda=${encodeURIComponent(`Riassumi la situazione del cliente ${c.customer_code}`)}`}
            >
              Chiedi all&apos;assistente
            </Link>
          </Button>
        }
      />
      <KpiStrip
        items={[
          { label: 'Ordini', value: formatInt(stats.orders_count), muted: stats.orders_count === 0 },
          {
            label: 'Totale acquistato',
            value: formatEur(stats.total_spent),
            note: 'IVA inclusa, ordini annullati esclusi',
            muted: stats.total_spent === 0,
          },
          { label: 'Ordini aperti', value: formatInt(stats.open_orders), muted: stats.open_orders === 0 },
          { label: 'Ultimo ordine', value: formatDate(stats.last_order_at), muted: !stats.last_order_at },
        ]}
      />
      <Panel
        title="Ordini"
        description={`I più recenti · ${formatInt(orders.total)} in totale`}
        bodyClassName="px-0 pb-0"
        actions={
          orders.total > 10 ? (
            <Link
              href={`/ordini?cliente=${c.customer_code}`}
              className="text-[13px] text-muted-foreground hover:text-foreground"
            >
              Vedi tutti
            </Link>
          ) : undefined
        }
      >
        {orders.orders.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Numero</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Stato</TableHead>
                <TableHead className="pr-4 text-right">Totale</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.orders.map((o) => (
                <TableRow key={o.order_number} className="relative">
                  <TableCell className="pl-4">
                    <Link href={`/ordini/${o.order_number}`} className="after:absolute after:inset-0">
                      <Code>{o.order_number}</Code>
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatDate(o.created_at)}</TableCell>
                  <TableCell>
                    <Pill tone={ORDER_STATUS[o.status]!.tone}>{ORDER_STATUS[o.status]!.label}</Pill>
                  </TableCell>
                  <TableCell className="num pr-4 text-right">{formatEur(o.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="px-4 pb-4">
            <EmptyState>Questo cliente non ha ancora ordini in questa sessione.</EmptyState>
          </div>
        )}
      </Panel>
    </Page>
  );
}
