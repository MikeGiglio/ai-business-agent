'use client';

import { useActionState } from 'react';
import { recordRealCostAction } from '@/app/(app)/log-agente/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** Modulo dell'amministratore per registrare il costo REALE di un mese, letto dalla console del fornitore. */
export function ReconciliationForm({ defaultPeriod }: { defaultPeriod: string }) {
  const [state, action, pending] = useActionState(recordRealCostAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <Label htmlFor="rc-provider">Fornitore</Label>
        <select
          id="rc-provider"
          name="provider"
          required
          className="h-9 rounded-md border border-input bg-background px-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <option value="anthropic">Anthropic</option>
          <option value="openai">OpenAI</option>
          <option value="gemini">Google Gemini</option>
          <option value="ollama">Ollama</option>
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rc-period">Mese (AAAA-MM)</Label>
        <Input
          id="rc-period"
          name="period"
          required
          defaultValue={defaultPeriod}
          pattern="20\d{2}-(0[1-9]|1[0-2])"
          className="num h-9"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rc-cost">Costo reale (USD)</Label>
        <Input id="rc-cost" name="realCostUsd" type="number" min={0} step="0.000001" required className="num h-9" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rc-source">Fonte</Label>
        <Input
          id="rc-source"
          name="source"
          required
          minLength={3}
          maxLength={200}
          placeholder="es. Anthropic Console, Usage"
          className="h-9"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rc-evidence">Evidenza (facoltativa)</Label>
        <Input
          id="rc-evidence"
          name="evidencePath"
          maxLength={200}
          placeholder="docs/evidence/costi/2026-12.png"
          className="h-9 font-mono text-[13px]"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rc-note">Nota (facoltativa)</Label>
        <Input id="rc-note" name="note" maxLength={500} className="h-9" />
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvo…' : 'Registra il costo reale'}
        </Button>
        {state && (
          <p role="status" className={state.ok ? 'text-[13px] text-muted-foreground' : 'text-[13px] text-negative'}>
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
