import type { Metadata } from 'next';
import Link from 'next/link';
import { Code, EmptyState, KpiStrip, Page, PageHeader, Panel, Pill } from '@/components/app/primitives';
import { SeriesTabsChart } from '@/components/charts/series-tabs-chart';
import { Button } from '@/components/ui/button';
import {
  formatDate,
  formatEur,
  formatEur0,
  formatInt,
  formatMonth,
  formatUsd,
  ORDER_STATUS,
  RUN_STATUS,
  STOCK_STATUS,
} from '@/lib/format';
import { agentApi } from '@/server/agent-api/runtime';
import { getDb } from '@/server/db/client';
import { InventoryService } from '@/server/services/inventory-service';
import { OrderService } from '@/server/services/order-service';
import { ProductService } from '@/server/services/product-service';
import { SalesService } from '@/server/services/sales-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Panoramica' };

/**
 * PANORAMICA — domanda della schermata: «Cosa richiede attenzione oggi?».
 * La risposta (ordini da evadere, scorte da riordinare, conferme in attesa) è letta per prima; i ricavi sono contesto.
 */
export default async function OverviewPage() {
  const ctx = await pageSession();
  const db = getDb();
  const [dash, stock, pending, confirmed, out, low, runs, open] = await Promise.all([
    new SalesService(db).dashboard(ctx),
    new InventoryService(db).statusCounts(ctx),
    new OrderService(db).list(ctx, { status: 'pending', sort: 'oldest', limit: 5 }),
    new OrderService(db).list(ctx, { status: 'confirmed', sort: 'oldest', limit: 5 }),
    new ProductService(db).list(ctx, { status: 'esaurito', limit: 10 }),
    new ProductService(db).list(ctx, { status: 'limitato', limit: 10 }),
    agentApi().recentRuns(ctx, 5),
    agentApi().listOpenConfirmations(ctx),
  ]);

  const toShip = [...pending.orders, ...confirmed.orders].slice(0, 5);
  const toShipTotal = pending.total + confirmed.total;
  const reorder = [...out, ...low];
  const monthly = dash.monthly;
  const revenue12 = monthly.reduce((a, m) => a + m.revenue_net, 0);
  const orders12 = monthly.reduce((a, m) => a + m.orders, 0);
  const lastMonth = monthly.at(-1);
  const firstMonth = monthly[0];
  const period =
    firstMonth && lastMonth
      ? `${formatMonth(firstMonth.month)} – ${formatMonth(lastMonth.month)} ${lastMonth.month.slice(0, 4)}`
      : '';

  const finding = [
    open.length > 0 &&
      `${open.length} ${open.length === 1 ? 'operazione attende' : 'operazioni attendono'} la tua conferma`,
    stock.out > 0 && `${stock.out} prodotti esauriti`,
    stock.low > 0 && `${stock.low} sotto il punto di riordino`,
    toShipTotal > 0 && `${toShipTotal} ordini da evadere`,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Page>
      <PageHeader
        title="Panoramica"
        finding={finding ? `Oggi: ${finding}.` : 'Oggi non ci sono ordini da evadere né scorte da riordinare.'}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/assistente">Chiedi all&apos;assistente</Link>
            </Button>
            <Button asChild>
              <Link href="/ordini/nuovo">Nuovo ordine</Link>
            </Button>
          </>
        }
      />

      <KpiStrip
        items={[
          {
            label: 'Ordini da evadere',
            value: formatInt(toShipTotal),
            note: `${formatInt(pending.total)} da confermare, ${formatInt(confirmed.total)} confermati`,
            muted: toShipTotal === 0,
          },
          {
            label: 'Scorte da riordinare',
            value: formatInt(stock.out + stock.low),
            note: `${formatInt(stock.out)} esauriti, ${formatInt(stock.low)} sotto soglia`,
            muted: stock.out + stock.low === 0,
          },
          {
            label: 'Conferme in attesa',
            value: formatInt(open.length),
            note: open.length ? 'Apri l’assistente per decidere' : 'Nessuna scrittura in sospeso',
            muted: open.length === 0,
          },
          {
            label: 'Ricavi ultimi 30 giorni',
            value: formatEur0(dash.revenue_30d),
            note: 'Imponibile, ordini non annullati',
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel
          title="Ricavi e ordini per mese"
          description={`${period}, imponibile senza IVA, ordini annullati esclusi`}
          className="lg:col-span-2"
        >
          {monthly.length ? (
            <SeriesTabsChart
              series={[
                {
                  key: 'revenue',
                  label: 'Ricavi nel periodo',
                  total: formatEur0(revenue12),
                  note: lastMonth ? `${formatMonth(lastMonth.month)}: ${formatEur0(lastMonth.revenue_net)}` : '—',
                  unit: 'eur',
                  points: monthly.map((m) => ({ label: formatMonth(m.month), value: m.revenue_net })),
                  summary: `Ricavi mensili ${period}, totale ${formatEur0(revenue12)}.`,
                },
                {
                  key: 'orders',
                  label: 'Ordini nel periodo',
                  total: formatInt(orders12),
                  note: lastMonth ? `${formatMonth(lastMonth.month)}: ${formatInt(lastMonth.orders)} ordini` : '—',
                  unit: 'count',
                  points: monthly.map((m) => ({ label: formatMonth(m.month), value: m.orders })),
                  summary: `Ordini al mese ${period}, totale ${formatInt(orders12)}.`,
                },
              ]}
            />
          ) : (
            <EmptyState>Nessun ordine nell&apos;ultimo anno.</EmptyState>
          )}
        </Panel>

        <Panel
          title="Scorte da riordinare"
          description="Esauriti per primi, poi sotto la soglia di riordino"
          actions={
            <Link href="/magazzino?stato=riordino" className="text-[13px] text-muted-foreground hover:text-foreground">
              Vedi tutto
            </Link>
          }
        >
          {reorder.length ? (
            <ul className="divide-y divide-rule">
              {reorder.slice(0, 6).map((p) => (
                <li key={p.sku} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Code>{p.sku}</Code>
                    <p className="truncate text-[13px] text-muted-foreground">{p.name}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="num">
                      {formatInt(p.available_qty)}
                      <span className="text-[12px] text-muted-foreground"> / soglia {formatInt(p.reorder_level)}</span>
                    </p>
                    <Pill tone={STOCK_STATUS[p.stock_status]!.tone}>{STOCK_STATUS[p.stock_status]!.label}</Pill>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>Tutte le giacenze sono sopra la soglia di riordino.</EmptyState>
          )}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Ordini da evadere"
          description={`I più vecchi per primi · ${formatInt(toShipTotal)} in totale`}
          actions={
            <Link
              href="/ordini?stato=da-confermare"
              className="text-[13px] text-muted-foreground hover:text-foreground"
            >
              Vedi tutti
            </Link>
          }
        >
          {toShip.length ? (
            <ul className="divide-y divide-rule">
              {toShip.map((o) => (
                <li key={o.order_number}>
                  <Link
                    href={`/ordini/${o.order_number}`}
                    className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2.5 hover:bg-muted/60"
                  >
                    <div className="min-w-0">
                      <Code>{o.order_number}</Code>
                      <p className="truncate text-[13px] text-muted-foreground">
                        {o.customer_name} · {formatDate(o.created_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Pill tone={ORDER_STATUS[o.status]!.tone}>{ORDER_STATUS[o.status]!.label}</Pill>
                      <span className="num w-24 text-right">{formatEur(o.total)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>Nessun ordine da evadere.</EmptyState>
          )}
        </Panel>

        <Panel
          title="Attività dell'agente"
          description="Ultime richieste in questa sessione"
          actions={
            <Link href="/log-agente" className="text-[13px] text-muted-foreground hover:text-foreground">
              Apri il log
            </Link>
          }
        >
          {runs.length ? (
            <ul className="divide-y divide-rule">
              {runs.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/assistente?conversazione=${r.conversationId}`}
                    className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2.5 hover:bg-muted/60"
                  >
                    <div className="min-w-0">
                      <p className="truncate">{r.title}</p>
                      <p className="num truncate text-[13px] text-muted-foreground">
                        {r.modelId} · {formatInt(r.inputTokens + r.outputTokens)} token · {formatUsd(r.costUsd)}
                      </p>
                    </div>
                    <Pill tone={RUN_STATUS[r.status]?.tone ?? 'neutral'}>
                      {RUN_STATUS[r.status]?.label ?? r.status}
                    </Pill>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>
              Nessuna richiesta all&apos;assistente in questa sessione.{' '}
              <Link href="/assistente" className="text-foreground underline underline-offset-4">
                Fai la prima domanda
              </Link>
              .
            </EmptyState>
          )}
        </Panel>
      </div>
    </Page>
  );
}
