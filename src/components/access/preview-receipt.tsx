import { Code, Pill } from '@/components/app/primitives';
import { formatEur, formatInt } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface ReceiptLine {
  sku: string;
  name: string;
  quantity: number;
  unit_price?: number;
  line_total?: number;
  stock_before?: number;
  stock_after?: number;
}

export interface ReceiptData {
  title: string;
  customer?: { customer_code: string; name: string };
  order_number?: string;
  lines: ReceiptLine[];
  totals?: { subtotal: number; vat: number; total: number };
  /** Righe di riepilogo (es. motivo, totale dell'ordine annullato). */
  summary?: Array<{ label: string; value: string }>;
  warnings?: string[];
}

/** Converte l'anteprima del server (diversa per ogni tool di scrittura) nel formato dello scontrino. */
export function toReceipt(toolName: string, preview: Record<string, unknown>): ReceiptData {
  const p = preview as Record<string, never>;
  if (toolName === 'cancel_order') {
    const restock = (p.restock ?? []) as Array<{
      sku: string;
      name: string;
      quantity: number;
      stock_before: number;
      stock_after: number;
    }>;
    return {
      title: String(p.title ?? 'Annullamento ordine'),
      order_number: p.order_number,
      customer: p.customer,
      lines: restock.map((r) => ({ ...r })),
      summary: [
        { label: "Totale dell'ordine", value: formatEur(Number(p.total)) },
        ...(p.reason ? [{ label: 'Motivo', value: String(p.reason) }] : []),
      ],
      warnings: p.warnings,
    };
  }
  if (toolName === 'update_stock') {
    return {
      title: String(p.title ?? 'Aggiornamento di magazzino'),
      lines: [
        {
          sku: String(p.sku),
          name: String(p.name),
          quantity: Number(p.quantity_change),
          stock_before: Number(p.previous_qty),
          stock_after: Number(p.new_qty),
        },
      ],
      summary: [
        { label: 'Motivo', value: String(p.reason ?? '—') },
        ...(p.note ? [{ label: 'Nota', value: String(p.note) }] : []),
      ],
      warnings: p.warnings,
    };
  }
  return {
    title: String(p.title ?? 'Nuovo ordine'),
    customer: p.customer,
    lines: (p.lines ?? []) as ReceiptLine[],
    totals: p.totals,
    warnings: p.warnings,
  };
}

/**
 * ELEMENTO DISTINTIVO del prodotto: l'anteprima calcolata dal SERVER per un'operazione di scrittura, come uno
 * scontrino. Per ogni riga mostra la giacenza prima e dopo con una barra: chi approva vede subito l'effetto sul magazzino.
 * È la stessa anteprima che il server salva in `pending_confirmations` (mai il testo del modello).
 */
export function PreviewReceipt({ data, className }: { data: ReceiptData; className?: string }) {
  return (
    <div data-ui className={cn('rounded-lg border bg-card text-[14px]', className)}>
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="font-semibold">{data.title}</p>
          {data.customer && (
            <p className="truncate text-muted-foreground">
              <Code>{data.customer.customer_code}</Code> · {data.customer.name}
            </p>
          )}
          {data.order_number && (
            <p className="text-muted-foreground">
              Ordine <Code>{data.order_number}</Code>
            </p>
          )}
        </div>
        <Pill tone="warning">Da confermare</Pill>
      </div>
      <ul className="divide-y divide-rule">
        {data.lines.map((l) => (
          <li key={l.sku} className="px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 truncate">
                <Code>{l.sku}</Code> <span className="text-muted-foreground">{l.name}</span>
              </p>
              {l.line_total != null && <p className="num shrink-0">{formatEur(l.line_total)}</p>}
            </div>
            <p className="num text-[12px] text-muted-foreground">
              {l.unit_price != null
                ? `${formatInt(l.quantity)} × ${formatEur(l.unit_price)}`
                : `Quantità ${l.quantity > 0 ? '+' : ''}${formatInt(l.quantity)}`}
            </p>
            {l.stock_before != null && l.stock_after != null && (
              <StockShift before={l.stock_before} after={l.stock_after} />
            )}
          </li>
        ))}
      </ul>
      {data.totals && (
        <dl className="num grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 border-t px-4 py-3">
          <dt className="text-muted-foreground">Imponibile</dt>
          <dd className="text-right">{formatEur(data.totals.subtotal)}</dd>
          <dt className="text-muted-foreground">IVA</dt>
          <dd className="text-right">{formatEur(data.totals.vat)}</dd>
          <dt className="font-semibold">Totale</dt>
          <dd className="text-right font-semibold">{formatEur(data.totals.total)}</dd>
        </dl>
      )}
      {data.summary && data.summary.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 border-t px-4 py-3">
          {data.summary.map((r) => (
            <div key={r.label} className="contents">
              <dt className="text-muted-foreground">{r.label}</dt>
              <dd className="num text-right">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {data.warnings && data.warnings.length > 0 && (
        <ul className="border-t px-4 py-2 text-[13px] text-warning">
          {data.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Giacenza prima → dopo: la parte che resta in inchiostro, quella che esce in tinta d'accento. */
function StockShift({ before, after }: { before: number; after: number }) {
  const max = Math.max(before, after, 1);
  const kept = Math.min(before, after);
  const moved = Math.abs(before - after);
  return (
    <div className="mt-2">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="bg-foreground/70" style={{ width: `${(kept / max) * 100}%` }} />
        <div className="bg-chart-1" style={{ width: `${(moved / max) * 100}%` }} />
      </div>
      <p className="num mt-1 text-[12px] text-muted-foreground">
        Giacenza {formatInt(before)} → <span className="text-foreground">{formatInt(after)}</span>
      </p>
    </div>
  );
}
