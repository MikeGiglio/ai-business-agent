'use client';

import { useState, useTransition } from 'react';
import { refreshAvailabilityAction } from '@/app/(app)/log-agente/actions';
import { Button } from '@/components/ui/button';

/** Verifica la disponibilità dei modelli presso i fornitori (solo amministratore; non consuma token). */
export function RefreshAvailabilityButton() {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await refreshAvailabilityAction();
            setMessage(r.message);
          })
        }
      >
        {pending ? 'Verifico…' : 'Verifica la disponibilità dei modelli'}
      </Button>
      {message && (
        <p role="status" className="text-[13px] text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
