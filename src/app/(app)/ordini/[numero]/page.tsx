import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CancelOrderButton } from '@/components/app/manual-write-buttons';
import { Code, Page, PageHeader, Panel, Pill } from '@/components/app/primitives';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatEur, formatInt, ORDER_STATUS } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { isDomainError } from '@/server/services/errors';
import { OrderService } from '@/server/services/order-service';
import { pageSession } from '@/server/ui/page-session';

const CHANNEL: Record<string, string> = {
  seed: 'Storico (dati iniziali)',
  web_ui: 'Gestionale web',
  agent: 'Assistente AI',
};

export async function generateMetadata({ params }: { params: Promise<{ numero: string }> }): Promise<Metadata> {
  return { title: `Ordine ${(await params).numero}` };
}

/** DETTAGLIO ORDINE — domanda: «A che punto è questo ordine e posso annullarlo?». */
export default async function OrderDetailPage({ params }: { params: Promise<{ numero: string }> }) {
  const ctx = await pageSession();
  const { numero } = await params;
  let order;
  try {
    order = await new OrderService(getDb()).getByNumber(ctx, { order_number: numero });
  } catch (e) {
    // Ordine inesistente, di un'altra sessione o numero malformato: per l'utente è semplicemente "non trovato".
    if (isDomainError(e)) notFound();
    throw e;
  }
  const status = ORDER_STATUS[order.status]!;
  return (
    <Page>
      <nav aria-label="Percorso" className="text-[13px] text-muted-foreground">
        <Link href="/ordini" className="hover:text-foreground">
          Ordini
        </Link>{' '}
        / <Code>{order.order_number}</Code>
      </nav>
      <PageHeader
        title={`Ordine ${order.order_number}`}
        finding={
          <>
            <Pill tone={status.tone}>{status.label}</Pill>{' '}
            <span className="ml-1">
              {formatDateTime(order.created_at)} · {CHANNEL[order.channel] ?? order.channel}
            </span>
          </>
        }
        actions={order.cancellable.value ? <CancelOrderButton orderNumber={order.order_number} /> : undefined}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Righe" className="lg:col-span-2" bodyClassName="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Prodotto</TableHead>
                <TableHead className="text-right">Quantità</TableHead>
                <TableHead className="text-right">Prezzo</TableHead>
                <TableHead className="text-right">IVA</TableHead>
                <TableHead className="pr-4 text-right">Totale riga</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {order.items.map((i) => (
                <TableRow key={i.sku}>
                  <TableCell className="max-w-[320px] pl-4">
                    <Code>{i.sku}</Code>
                    <p className="truncate text-[13px] text-muted-foreground">{i.name}</p>
                  </TableCell>
                  <TableCell className="num text-right">{formatInt(i.quantity)}</TableCell>
                  <TableCell className="num text-right">{formatEur(i.unit_price)}</TableCell>
                  <TableCell className="num text-right text-muted-foreground">{i.vat_rate}%</TableCell>
                  <TableCell className="num pr-4 text-right">{formatEur(i.line_total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter className="bg-transparent">
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={4} className="pl-4 text-muted-foreground">
                  Imponibile
                </TableCell>
                <TableCell className="num pr-4 text-right">{formatEur(order.totals.subtotal)}</TableCell>
              </TableRow>
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={4} className="pl-4 text-muted-foreground">
                  IVA
                </TableCell>
                <TableCell className="num pr-4 text-right">{formatEur(order.totals.vat)}</TableCell>
              </TableRow>
              <TableRow className="border-0 hover:bg-transparent">
                <TableCell colSpan={4} className="pl-4 font-semibold">
                  Totale
                </TableCell>
                <TableCell className="num pr-4 text-right font-semibold">{formatEur(order.totals.total)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </Panel>
        <div className="flex flex-col gap-6">
          <Panel title="Cliente">
            <p>{order.customer.name}</p>
            <p className="text-muted-foreground">
              <Link href={`/clienti/${order.customer.customer_code}`} className="hover:text-foreground">
                <Code>{order.customer.customer_code}</Code>
              </Link>
            </p>
            <p className="mt-1 truncate text-[13px] text-muted-foreground">{order.customer.email}</p>
          </Panel>
          <Panel title="Annullamento">
            {order.cancelled_at ? (
              <p>
                Annullato il {formatDateTime(order.cancelled_at)}.
                {order.cancellation_reason && (
                  <span className="mt-1 block text-muted-foreground">Motivo: {order.cancellation_reason}</span>
                )}
              </p>
            ) : (
              <p className="text-muted-foreground">{order.cancellable.reason}.</p>
            )}
          </Panel>
          {order.notes && (
            <Panel title="Note">
              <p className="text-muted-foreground">{order.notes}</p>
            </Panel>
          )}
        </div>
      </div>
    </Page>
  );
}
