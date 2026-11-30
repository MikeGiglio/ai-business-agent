import type { Metadata } from 'next';
import { hrefWith, SearchForm } from '@/components/app/list-controls';
import { NavSelect } from '@/components/app/nav-select';
import { Code, EmptyState, Page, PageHeader, Pill } from '@/components/app/primitives';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatEur, formatInt, STOCK_STATUS } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { ProductService } from '@/server/services/product-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Prodotti' };

/** PRODOTTI — domanda: «Che cosa vendiamo, a che prezzo, e c'è disponibilità?». Il catalogo è comune; le giacenze sono della sessione. */
export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; categoria?: string }>;
}) {
  const ctx = await pageSession();
  const sp = await searchParams;
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const service = new ProductService(getDb());
  const cats = await service.listCategories();
  const category = cats.find((c) => c.slug === sp.categoria)?.slug;
  const rows = await service.list(ctx, { query: q, category, limit: 100 });
  const current = { q, categoria: category };

  return (
    <Page>
      <PageHeader
        title="Prodotti"
        finding={`${formatInt(rows.length)} prodotti attivi${category ? ` in ${cats.find((c) => c.slug === category)!.name}` : ''}${q ? ` per «${q}»` : ''}. Prezzi IVA esclusa.`}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchForm
          action="/prodotti"
          value={q}
          placeholder="Cerca per nome, marca o SKU"
          hidden={{ categoria: category }}
        />
        <NavSelect
          id="categoria"
          label="Categoria"
          value={category ?? ''}
          options={[
            { value: '', label: 'Tutte', href: hrefWith('/prodotti', current, { categoria: undefined }) },
            ...cats.map((c) => ({
              value: c.slug,
              label: c.name,
              href: hrefWith('/prodotti', current, { categoria: c.slug }),
            })),
          ]}
        />
      </div>
      {rows.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>SKU</TableHead>
              <TableHead className="hidden sm:table-cell">Prodotto</TableHead>
              <TableHead className="hidden lg:table-cell">Categoria</TableHead>
              <TableHead className="text-right">Prezzo</TableHead>
              <TableHead className="hidden text-right md:table-cell">IVA</TableHead>
              <TableHead className="text-right">Disponibili</TableHead>
              <TableHead>Stato</TableHead>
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
                <TableCell className="hidden max-w-[340px] sm:table-cell">
                  <p className="truncate">{p.name}</p>
                  <p className="truncate text-[13px] text-muted-foreground">{p.brand}</p>
                </TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">{p.category}</TableCell>
                <TableCell className="num text-right">{formatEur(p.unit_price)}</TableCell>
                <TableCell className="num hidden text-right text-muted-foreground md:table-cell">
                  {p.vat_rate}%
                </TableCell>
                <TableCell className={`num text-right ${p.available_qty === 0 ? 'text-muted-foreground' : ''}`}>
                  {formatInt(p.available_qty)}
                </TableCell>
                <TableCell>
                  <Pill tone={STOCK_STATUS[p.stock_status]!.tone}>{STOCK_STATUS[p.stock_status]!.label}</Pill>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <EmptyState>Nessun prodotto corrisponde alla ricerca.</EmptyState>
      )}
    </Page>
  );
}
