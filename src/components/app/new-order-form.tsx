'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { createOrderAction, previewCreateOrderAction } from '@/app/(app)/ordini/actions';
import { PreviewReceipt, toReceipt } from '@/components/access/preview-receipt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatEur, formatInt } from '@/lib/format';

export interface CustomerOption {
  code: string;
  name: string;
}
export interface ProductOption {
  sku: string;
  name: string;
  price: number;
  available: number;
}

interface Line {
  id: number;
  sku: string;
  quantity: number;
}

const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

/**
 * Creazione manuale di un ordine. Stesso percorso dell'agente: anteprima calcolata dal server → conferma → scrittura.
 * La chiave di idempotenza nasce con il modulo: un doppio clic o un nuovo invio non creano un secondo ordine (C05).
 */
export function NewOrderForm({ customers, products }: { customers: CustomerOption[]; products: ProductOption[] }) {
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID());
  const [customer, setCustomer] = useState('');
  const [lines, setLines] = useState<Line[]>([{ id: 1, sku: '', quantity: 1 }]);
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const bySku = new Map(products.map((p) => [p.sku, p]));

  const input = () => ({
    customer_code: customer,
    items: lines.filter((l) => l.sku).map((l) => ({ sku: l.sku, quantity: l.quantity })),
  });
  const update = (id: number, change: Partial<Line>) => {
    setPreview(null);
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...change } : l)));
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await previewCreateOrderAction(input());
            if (r.ok) setPreview(r.data as Record<string, unknown>);
            else {
              setPreview(null);
              setError(r.message);
            }
          });
        }}
      >
        <div className="grid gap-1.5 sm:max-w-md">
          <Label htmlFor="cliente">Cliente</Label>
          <select
            id="cliente"
            required
            value={customer}
            onChange={(e) => {
              setPreview(null);
              setCustomer(e.target.value);
            }}
            className={selectClass}
          >
            <option value="">Scegli un cliente…</option>
            {customers.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-[14px] font-medium">Righe</legend>
          {lines.map((l, idx) => {
            const p = bySku.get(l.sku);
            return (
              <div key={l.id} className="grid grid-cols-[1fr_96px_auto] items-end gap-2">
                <div className="grid gap-1.5">
                  <Label htmlFor={`sku-${l.id}`} className={idx ? 'sr-only' : undefined}>
                    Prodotto
                  </Label>
                  <select
                    id={`sku-${l.id}`}
                    required
                    value={l.sku}
                    onChange={(e) => update(l.id, { sku: e.target.value })}
                    className={selectClass}
                  >
                    <option value="">Scegli un prodotto…</option>
                    {products.map((o) => (
                      <option key={o.sku} value={o.sku} disabled={o.available === 0}>
                        {o.sku} · {o.name} ({o.available === 0 ? 'esaurito' : `${formatInt(o.available)} disp.`})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={`qta-${l.id}`} className={idx ? 'sr-only' : undefined}>
                    Quantità
                  </Label>
                  <Input
                    id={`qta-${l.id}`}
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={l.quantity}
                    onChange={(e) => update(l.id, { quantity: Number(e.target.value) })}
                    className="num h-9 text-right"
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  disabled={lines.length === 1}
                  aria-label={`Rimuovi la riga ${idx + 1}`}
                  onClick={() => {
                    setPreview(null);
                    setLines((ls) => ls.filter((x) => x.id !== l.id));
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
                {p && (
                  <p className="num col-span-3 -mt-1 text-[12px] text-muted-foreground">
                    {formatEur(p.price)} + IVA · {formatInt(p.available)} disponibili
                  </p>
                )}
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={lines.length >= 20}
            onClick={() =>
              setLines((ls) => [...ls, { id: Math.max(...ls.map((x) => x.id)) + 1, sku: '', quantity: 1 }])
            }
          >
            <Plus className="size-4" /> Aggiungi riga
          </Button>
        </fieldset>

        {error && (
          <p role="alert" className="rounded-md bg-pill-negative px-3 py-2 text-[13px] text-pill-negative-ink">
            {error}
          </p>
        )}
        <div>
          <Button type="submit" variant="outline" disabled={pending}>
            {pending && !preview ? 'Calcolo l’anteprima…' : 'Vedi anteprima'}
          </Button>
        </div>
      </form>

      <section aria-labelledby="anteprima-titolo" className="flex flex-col gap-3">
        <h2 id="anteprima-titolo" className="text-[16px] font-semibold">
          Anteprima del server
        </h2>
        {preview ? (
          <>
            <PreviewReceipt data={toReceipt('create_order', preview)} />
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await createOrderAction(input(), key);
                  if (r.ok) router.push(`/ordini/${(r.data as { order_number: string }).order_number}`);
                  else {
                    setPreview(null);
                    setError(r.message);
                  }
                })
              }
            >
              {pending ? 'Creo l’ordine…' : 'Conferma e crea l’ordine'}
            </Button>
          </>
        ) : (
          <p className="rounded-md border border-dashed px-4 py-8 text-center text-muted-foreground">
            Scegli cliente e prodotti, poi «Vedi anteprima»: prezzi, IVA e giacenze vengono calcolati sui dati attuali.
          </p>
        )}
      </section>
    </div>
  );
}
