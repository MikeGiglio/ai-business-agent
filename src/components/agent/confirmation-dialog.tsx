'use client';

import { useEffect, useState } from 'react';
import { PreviewReceipt, toReceipt } from '@/components/access/preview-receipt';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface PendingConfirmation {
  confirmationId: string;
  toolName: string;
  preview: Record<string, unknown>;
  expiresAt: string;
}

const TOOL_LABEL: Record<string, string> = {
  create_order: 'creare un ordine',
  cancel_order: 'annullare un ordine',
  update_stock: 'modificare una giacenza',
};

function useCountdown(expiresAt: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000));
  return { left, label: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` };
}

/**
 * HUMAN-IN-THE-LOOP nella UI (requisito H3). Mostra l'anteprima calcolata dal SERVER (non il testo del modello),
 * il tempo rimasto prima della scadenza e i due pulsanti. Approvare invia POST /api/confirmations/:id con il cookie
 * dell'utente: il modello non può farlo da solo. Chiudere la finestra non decide nulla: la conferma resta in attesa.
 */
export function ConfirmationDialog({
  pending,
  open,
  onOpenChange,
  onDecide,
  busy,
}: {
  pending: PendingConfirmation;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onDecide: (d: 'approve' | 'reject') => void;
  busy: boolean;
}) {
  const { left, label } = useCountdown(pending.expiresAt);
  const expired = left === 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>L&apos;assistente vuole {TOOL_LABEL[pending.toolName] ?? pending.toolName}</DialogTitle>
          <DialogDescription>
            Questa è l&apos;anteprima calcolata dal server sui dati attuali. Niente viene scritto finché non approvi.
          </DialogDescription>
        </DialogHeader>
        <PreviewReceipt data={toReceipt(pending.toolName, pending.preview)} />
        <p className="num text-[13px] text-muted-foreground" aria-live="off">
          {expired ? (
            <span className="text-negative">La richiesta è scaduta: nessun dato è stato modificato.</span>
          ) : (
            <>Scade tra {label}. Se nel frattempo i dati cambiano, l&apos;anteprima non sarà più valida.</>
          )}
        </p>
        <DialogFooter>
          <Button variant="outline" disabled={busy || expired} onClick={() => onDecide('reject')}>
            Rifiuta
          </Button>
          <Button disabled={busy || expired} onClick={() => onDecide('approve')}>
            {busy ? 'Invio la decisione…' : 'Approva'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
