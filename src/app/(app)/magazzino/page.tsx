import type { Metadata } from 'next';
import { FilterCards, hrefWith, SearchForm } from '@/components/app/list-controls';
import { AdjustStockButton } from '@/components/app/manual-write-buttons';
import { Code, EmptyState, Page, PageHeader, Panel, Pill } from '@/components/app/primitives';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatInt, STOCK_STATUS } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { InventoryService, REASON_LABEL } from '@/server/services/inventory-service';
import { ProductService } from '@/server/services/product-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Magazzino' };

const FILTERS = [
  { key: 'tutti', label: 'Tutte le giacenze', status: undefined },
  { key: 'disponibili', label: 'Disponibili', status: 'disponibile' },
  { key: 'riordino', label: 'Sotto riordino', status: 'limitato' },
  { key: 'esauriti', label: 'Esaurite', status: 'esaurito' },
] as const;

const ACTOR: Record<string, string> = {
  system: 'Sistema',
  user: 'Operatore',
  admin: 'Amministratore',
  agent: 'Assistente AI',
  test_runner: 'Test automatico',
};
const MOVEMENT: Record<string, string> = {
  initial_load: 'Giacenza iniziale',
  sale: 'Vendita',
  cancellation_restock: 'Annullamento ordine',
  ...REASON_LABEL,
};

/** MAGAZZINO — domanda: «Cosa sta finendo, e cosa è cambiato di recente?». */
export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ stato?: string; q?: string }>;
}) {
  const ctx = await pageSession();
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.stato) ?? FILTERS[0];
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const db = getDb();
  const [counts, rows, movements] = await Promise.all([
    new InventoryService(db).statusCounts(ctx),
    new ProductService(db).list(ctx, { query: q, ...(filter.status ? { status: filter.status } : {}), limit: 100 }),
    new InventoryService(db).listMovements(ctx, { limit: 8 }),
  ]);
  const byStatus: Record<string, number> = {
    disponibile: counts.available,
    limitato: counts.low,
    esaurito: counts.out,
  };
  const all = counts.available + counts.low + counts.out;
  const current = { stato: filter.key === 'tutti' ? undefined : filter.key, q };

  return (
    <Page>
      <PageHeader
        title="Magazzino"
        finding={`${formatInt(counts.units)} unità in giacenza su ${formatInt(all)} prodotti; ${formatInt(counts.out)} esauriti e ${formatInt(counts.low)} sotto la soglia di riordino.`}
      />
      <FilterCards
        label="Filtra per stato della giacenza"
        items={FILTERS.map((f) => ({
          key: f.key,
          label: f.label,
          count: f.status ? byStatus[f.status]! : all,
          href: hrefWith('/magazzino', current, { stato: f.key === 'tutti' ? undefined : f.key }),
          active: f.key === filter.key,
        }))}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          <SearchForm
            action="/magazzino"
            value={q}
            placeholder="Cerca per nome, marca o SKU"
            hidden={{ stato: current.stato }}
          />
          {rows.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead className="hidden sm:table-cell">Prodotto</TableHead>
                  <TableHead className="text-right">Giacenza</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Soglia</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead>
                    <span className="sr-only">Azioni</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.sku}>
                    <TableCell>
                      <Code>{p.sku}</Code>
                      <span className="block max-w-[170px] truncate text-[13px] text-muted-foreground sm:hidden">
                        {p.name}
                      </span>
                    </TableCell>
                    <TableCell className="hidden max-w-[300px] truncate sm:table-cell">{p.name}</TableCell>
                    <TableCell className={`num text-right ${p.available_qty === 0 ? 'text-muted-foreground' : ''}`}>
                      {formatInt(p.available_qty)}
                    </TableCell>
                    <TableCell className="num hidden text-right text-muted-foreground md:table-cell">
                      {formatInt(p.reorder_level)}
                    </TableCell>
                    <TableCell>
                      <Pill tone={STOCK_STATUS[p.stock_status]!.tone}>{STOCK_STATUS[p.stock_status]!.label}</Pill>
                    </TableCell>
                    <TableCell className="text-right">
                      <AdjustStockButton sku={p.sku} name={p.name} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState>Nessuna giacenza in questo stato.</EmptyState>
          )}
        </div>
        <Panel
          title="Movimenti recenti"
          description="Vendite, annullamenti e rettifiche di questa sessione"
          className="self-start"
        >
          {movements.length ? (
            <ul className="divide-y divide-rule">
              {movements.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Code>{m.sku}</Code>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {MOVEMENT[m.type] ?? m.type} · {ACTOR[m.actor] ?? m.actor}
                    </p>
                    <p className="text-[12px] text-muted-foreground">{formatDateTime(m.createdAt)}</p>
                  </div>
                  <p className="num shrink-0 text-right">
                    {m.delta > 0 ? '+' : ''}
                    {formatInt(m.delta)}
                    <span className="block text-[12px] text-muted-foreground">ora {formatInt(m.after)}</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>Nessun movimento ancora.</EmptyState>
          )}
        </Panel>
      </div>
    </Page>
  );
}
