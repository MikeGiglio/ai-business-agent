'use client';

import {
  adjustStockAction,
  cancelOrderAction,
  previewAdjustStockAction,
  previewCancelOrderAction,
} from '@/app/(app)/ordini/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { WriteDialog } from './write-dialog';

/** Annullamento manuale di un ordine: motivo → anteprima del server (giacenze rimesse a magazzino) → conferma. */
export function CancelOrderButton({ orderNumber }: { orderNumber: string }) {
  return (
    <WriteDialog
      trigger={<Button variant="outline">Annulla ordine</Button>}
      title={`Annullare l'ordine ${orderNumber}?`}
      description="Le quantità tornano a magazzino. Indica il motivo: resta nello storico dell'ordine."
      toolName="cancel_order"
      confirmLabel="Conferma annullamento"
      destructive
      renderFields={() => (
        <div className="grid gap-1.5">
          <Label htmlFor="motivo">Motivo dell&apos;annullamento</Label>
          <Textarea id="motivo" name="reason" required minLength={5} maxLength={300} rows={3} />
          <p className="text-[12px] text-muted-foreground">Da 5 a 300 caratteri.</p>
        </div>
      )}
      buildInput={(f) => ({ order_number: orderNumber, reason: String(f.get('reason') ?? '') })}
      preview={previewCancelOrderAction}
      commit={cancelOrderAction}
    />
  );
}

const REASONS = [
  { value: 'restock', label: 'Riassortimento' },
  { value: 'return', label: 'Reso' },
  { value: 'damage', label: 'Merce danneggiata' },
  { value: 'inventory_count', label: 'Rettifica da inventario' },
  { value: 'correction', label: 'Correzione' },
];

/** Rettifica manuale di una giacenza: variazione e causale → anteprima (prima/dopo) → conferma. */
export function AdjustStockButton({ sku, name }: { sku: string; name: string }) {
  return (
    <WriteDialog
      trigger={
        <Button variant="ghost" size="sm" aria-label={`Rettifica la giacenza di ${sku}`}>
          Rettifica
        </Button>
      }
      title={`Rettifica giacenza · ${sku}`}
      description={name}
      toolName="update_stock"
      confirmLabel="Conferma rettifica"
      renderFields={() => (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor="variazione">Variazione</Label>
            <Input
              id="variazione"
              name="quantity_change"
              type="number"
              required
              min={-10000}
              max={10000}
              step={1}
              aria-describedby="variazione-aiuto"
            />
            <p id="variazione-aiuto" className="text-[12px] text-muted-foreground">
              Positiva per un carico (es. 10), negativa per uno scarico (es. -2). Non può essere zero.
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="causale">Causale</Label>
            <select
              id="causale"
              name="reason"
              required
              defaultValue="restock"
              className="h-8 rounded-md border border-input bg-background px-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="nota">Nota (facoltativa)</Label>
            <Input id="nota" name="note" maxLength={200} />
          </div>
        </>
      )}
      buildInput={(f) => {
        const note = String(f.get('note') ?? '').trim();
        return {
          sku,
          quantity_change: Number(f.get('quantity_change')),
          reason: String(f.get('reason')),
          ...(note ? { note } : {}),
        };
      }}
      preview={previewAdjustStockAction}
      commit={adjustStockAction}
    />
  );
}
