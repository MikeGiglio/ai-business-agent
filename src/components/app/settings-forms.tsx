'use client';

import { useActionState, useState, useSyncExternalStore } from 'react';
import { resetDemoAction } from '@/app/(app)/actions';
import { saveGlobalSettingsAction } from '@/app/(app)/impostazioni/actions';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { PREFS_KEY, readPrefs, writePrefs } from '@/lib/agent-client';

export interface ModelChoice {
  key: string;
  label: string;
  usable: boolean;
  isDefault: boolean;
}

const subscribe = (cb: () => void) => {
  window.addEventListener('storage', cb);
  return () => window.removeEventListener('storage', cb);
};

/** Preferenze dell'operatore: salvate SOLO nel browser (nessun segreto). Il server applica comunque i suoi limiti. */
export function AgentPrefsForm({
  models,
  maxIterationsGlobal,
}: {
  models: ModelChoice[];
  maxIterationsGlobal: number;
}) {
  const raw = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(PREFS_KEY) ?? '',
    () => '',
  );
  const prefs = raw ? (JSON.parse(raw) as { provider?: string; modelId?: string; maxIterations?: number }) : {};
  const usable = models.filter((m) => m.usable);
  const defaultKey = (usable.find((m) => m.isDefault) ?? usable[0])?.key ?? '';
  const savedKey = prefs.provider ? `${prefs.provider}/${prefs.modelId}` : '';
  const [saved, setSaved] = useState(false);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const [provider, ...rest] = String(f.get('model') ?? '').split('/');
        const max = Number(f.get('maxIterations'));
        writePrefs({
          ...readPrefs(),
          provider,
          modelId: rest.join('/'),
          maxIterations: Number.isInteger(max) && max >= 1 ? Math.min(max, maxIterationsGlobal) : undefined,
        });
        window.dispatchEvent(new StorageEvent('storage'));
        setSaved(true);
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="pref-modello">Modello predefinito nell&apos;assistente</Label>
        <select
          id="pref-modello"
          name="model"
          key={savedKey || defaultKey}
          defaultValue={usable.some((m) => m.key === savedKey) ? savedKey : defaultKey}
          className="h-10 rounded-[10px] border border-input bg-background px-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {models.map((m) => (
            <option key={m.key} value={m.key} disabled={!m.usable}>
              {m.label}
              {!m.usable ? ' (non disponibile su questo server)' : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="pref-iterazioni">Iterazioni massime per richiesta</Label>
        <Input
          id="pref-iterazioni"
          name="maxIterations"
          type="number"
          min={1}
          max={maxIterationsGlobal}
          key={String(prefs.maxIterations ?? maxIterationsGlobal)}
          defaultValue={prefs.maxIterations ?? maxIterationsGlobal}
          aria-describedby="pref-iterazioni-aiuto"
          className="num h-10 w-28 rounded-[10px]"
        />
        <p id="pref-iterazioni-aiuto" className="text-[13px] text-muted-foreground">
          Da 1 a {maxIterationsGlobal} (limite globale). Puoi solo abbassarlo.
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit">Salva preferenze</Button>
        {saved && (
          <p role="status" className="text-[13px] text-muted-foreground">
            Salvate in questo browser.
          </p>
        )}
      </div>
    </form>
  );
}

export function ResetDemoButton() {
  const [pending, setPending] = useState(false);
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline">Ripristina i dati della demo…</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ripristinare i dati della demo?</AlertDialogTitle>
          <AlertDialogDescription>
            Ordini e giacenze di questa sessione tornano allo stato iniziale e le conferme aperte vengono annullate.
            Conversazioni, log e storico dei consumi restano. Le altre sessioni non vengono toccate.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annulla</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={async () => {
              setPending(true);
              await resetDemoAction();
              setPending(false);
            }}
          >
            Ripristina
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface GlobalValues {
  aiEnabled: boolean;
  providers: string[];
  globalMonthlyUsd: number;
  accessCodeMonthlyUsd: number;
  sessionUsd: number;
  runUsd: number;
  maxIterationsDefault: number;
  budgetCap: number;
}

const PROVIDER_LABEL: Record<string, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  ollama: 'Ollama (solo in locale)',
};

/** Impostazioni globali (solo amministratore): il salvataggio è verificato di nuovo sul server. */
export function GlobalSettingsForm({ values }: { values: GlobalValues }) {
  const [state, action, pending] = useActionState(saveGlobalSettingsAction, null);
  const field = (name: keyof GlobalValues, label: string, step: string, help?: string) => (
    <div className="grid gap-2">
      <Label htmlFor={`g-${name}`}>{label}</Label>
      <Input
        id={`g-${name}`}
        name={name}
        type="number"
        step={step}
        min={0}
        defaultValue={String(values[name])}
        className="num h-10 w-36 rounded-[10px]"
        aria-describedby={help ? `g-${name}-aiuto` : undefined}
      />
      {help && (
        <p id={`g-${name}-aiuto`} className="text-[13px] text-muted-foreground">
          {help}
        </p>
      )}
    </div>
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Label htmlFor="g-aiEnabled">Assistente AI attivo</Label>
          <p className="text-[13px] text-muted-foreground">
            Spento, il gestionale resta usabile; l&apos;assistente no.
          </p>
        </div>
        <Switch id="g-aiEnabled" name="aiEnabled" defaultChecked={values.aiEnabled} />
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-[14px] font-medium">Fornitori abilitati</legend>
        {Object.entries(PROVIDER_LABEL).map(([p, label]) => (
          <label key={p} className="flex items-center gap-2">
            <input
              type="checkbox"
              name="providers"
              value={p}
              defaultChecked={values.providers.includes(p)}
              className="size-4"
            />
            {label}
          </label>
        ))}
      </fieldset>
      {field(
        'globalMonthlyUsd',
        'Budget globale mensile (USD)',
        '0.5',
        `Tetto massimo fissato dal server: ${values.budgetCap} $.`,
      )}
      {field('accessCodeMonthlyUsd', 'Budget mensile per codice demo (USD)', '0.5')}
      {field('sessionUsd', 'Budget per sessione (USD)', '0.1')}
      {field('runUsd', 'Budget per singola richiesta (USD)', '0.01', 'Tra 0,001 e 1 $.')}
      {field('maxIterationsDefault', 'Iterazioni massime per richiesta', '1', 'Da 1 a 15.')}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvo…' : 'Salva impostazioni globali'}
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
