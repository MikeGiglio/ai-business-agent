'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { PreviewReceipt, toReceipt } from '@/components/access/preview-receipt';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

type Result = { ok: true; data: unknown } | { ok: false; code: string; message: string };

/**
 * Finestra di scrittura manuale in due passi, come per l'agente: (1) i dati → anteprima calcolata dal server,
 * (2) conferma esplicita → scrittura. Se l'anteprima fallisce (es. ordine già spedito) si vede il motivo e nulla cambia.
 */
export function WriteDialog({
  trigger,
  title,
  description,
  toolName,
  confirmLabel,
  destructive,
  renderFields,
  buildInput,
  preview,
  commit,
  onDone,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  toolName: 'create_order' | 'cancel_order' | 'update_stock';
  confirmLabel: string;
  destructive?: boolean;
  renderFields: () => React.ReactNode;
  buildInput: (form: FormData) => unknown;
  preview: (input: unknown) => Promise<Result>;
  commit: (input: unknown) => Promise<Result>;
  onDone?: (data: unknown) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState<unknown>(null);
  const [previewData, setPreviewData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setInput(null);
    setPreviewData(null);
    setError(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {previewData ? 'Controlla l’anteprima calcolata dal server.' : description}
          </DialogDescription>
        </DialogHeader>
        {previewData ? (
          <PreviewReceipt data={toReceipt(toolName, previewData)} />
        ) : (
          <form
            id="write-form"
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const built = buildInput(new FormData(e.currentTarget));
              setError(null);
              start(async () => {
                const r = await preview(built);
                if (r.ok) {
                  setInput(built);
                  setPreviewData(r.data as Record<string, unknown>);
                } else setError(r.message);
              });
            }}
          >
            {renderFields()}
          </form>
        )}
        {error && (
          <p role="alert" className="rounded-md bg-pill-negative px-3 py-2 text-[13px] text-pill-negative-ink">
            {error}
          </p>
        )}
        <DialogFooter>
          {previewData ? (
            <>
              <Button variant="outline" onClick={reset} disabled={pending}>
                Modifica
              </Button>
              <Button
                variant={destructive ? 'destructive' : 'default'}
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await commit(input);
                    if (r.ok) {
                      setOpen(false);
                      reset();
                      onDone?.(r.data);
                      router.refresh();
                    } else {
                      // Dati cambiati nel frattempo o regola violata: si torna al modulo con il motivo.
                      setPreviewData(null);
                      setError(r.message);
                    }
                  })
                }
              >
                {pending ? 'Salvo…' : confirmLabel}
              </Button>
            </>
          ) : (
            <Button type="submit" form="write-form" disabled={pending}>
              {pending ? 'Calcolo l’anteprima…' : 'Vedi anteprima'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
