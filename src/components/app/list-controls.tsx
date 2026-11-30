import { Search } from 'lucide-react';
import Link from 'next/link';
import { formatInt } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Costruisce l'URL della pagina mantenendo gli altri filtri e cambiando solo quelli indicati. */
export function hrefWith(
  base: string,
  current: Record<string, string | undefined>,
  change: Record<string, string | undefined>,
) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...current, ...change })) if (v) params.set(k, v);
  const q = params.toString();
  return q ? `${base}?${q}` : base;
}

/**
 * Pattern "contatori che filtrano" (scheda dello stile): 3-6 schede uguali, etichetta grigia sopra il valore.
 * La scheda scelta ha il bordo nell'accento e un fondo pallido; gli zeri si stampano come 0. Su telefono diventano
 * una fila che scorre in orizzontale.
 */
export function FilterCards({
  items,
  label,
}: {
  label: string;
  items: Array<{ key: string; label: string; count: number; href: string; active: boolean }>;
}) {
  return (
    <nav aria-label={label}>
      {/* Telefono: griglia a 2 o 3 colonne (niente scorrimento orizzontale); da tablet: una sola riga. */}
      <ul
        className={cn(
          'grid gap-2 md:auto-cols-fr md:grid-flow-col',
          items.length === 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3',
        )}
      >
        {items.map((i) => (
          <li key={i.key} className="min-w-0">
            <Link
              href={i.href}
              aria-current={i.active ? 'true' : undefined}
              className={cn(
                'flex h-[61px] flex-col justify-center rounded-lg border px-3 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                i.active ? 'border-[1.5px] border-chart-1 bg-chart-1/8' : 'hover:bg-muted/60',
              )}
            >
              <span className="truncate text-[13px] text-muted-foreground">{i.label}</span>
              <span className={cn('num text-[16px] font-semibold', i.count === 0 && 'text-muted-foreground')}>
                {formatInt(i.count)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Ricerca con un normale form GET: funziona anche senza JavaScript e l'URL resta condivisibile. */
export function SearchForm({
  action,
  value,
  placeholder,
  hidden,
}: {
  action: string;
  value?: string;
  placeholder: string;
  hidden?: Record<string, string | undefined>;
}) {
  return (
    <form action={action} method="get" role="search" className="w-full sm:max-w-sm">
      {Object.entries(hidden ?? {}).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label htmlFor={`cerca-${action}`} className="sr-only">
        {placeholder}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          id={`cerca-${action}`}
          name="q"
          defaultValue={value}
          placeholder={placeholder}
          maxLength={100}
          className="h-8 w-full rounded-md border border-input bg-background pr-3 pl-8 placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        />
      </div>
    </form>
  );
}

/** Paginazione semplice: totale e pulsanti precedente/successiva. */
export function Pager({
  total,
  offset,
  limit,
  hrefFor,
  noun,
}: {
  total: number;
  offset: number;
  limit: number;
  hrefFor: (offset: number) => string;
  noun: string;
}) {
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + limit, total);
  return (
    <div className="flex items-center justify-between gap-3 text-[13px] text-muted-foreground">
      <p className="num">
        {total === 0 ? `Nessun ${noun}` : `${formatInt(from)}–${formatInt(to)} di ${formatInt(total)}`}
      </p>
      <div className="flex gap-2">
        {offset > 0 && (
          <Link className="rounded-md border px-2.5 py-1 hover:bg-muted" href={hrefFor(Math.max(0, offset - limit))}>
            Precedenti
          </Link>
        )}
        {to < total && (
          <Link className="rounded-md border px-2.5 py-1 hover:bg-muted" href={hrefFor(offset + limit)}>
            Successivi
          </Link>
        )}
      </div>
    </div>
  );
}
