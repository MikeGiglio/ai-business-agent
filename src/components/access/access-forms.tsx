'use client';

import { ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

async function postJson(url: string, body: unknown): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    return { ok: false, message: data?.error?.message ?? `Errore ${res.status}` };
  } catch {
    return { ok: false, message: 'Server non raggiungibile: riprova tra poco.' };
  }
}

/** Accesso libero (DEMO_OPEN_ACCESS): un pulsante, nessun codice. Crea una sessione isolata con i dati iniziali. */
export function OpenDemoButton() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        disabled={busy}
        className="h-10 self-start px-4"
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await postJson('/api/demo/session', {});
          if (r.ok) router.push('/panoramica');
          else {
            setError(r.message ?? 'Accesso non riuscito: riprova.');
            setBusy(false);
          }
        }}
      >
        {busy ? 'Preparo la tua sessione…' : 'Entra nella demo'}
        {!busy && <ArrowRight className="size-4" />}
      </Button>
      {error ? (
        <p role="alert" className="text-[13px] text-negative">
          {error}
        </p>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          Non serve registrarsi. Ogni accesso apre una sessione separata con i suoi dati: puoi provare ordini e
          annullamenti senza toccare quelli degli altri.
        </p>
      )}
    </div>
  );
}

/** Accesso con il codice demo (quello consegnato al docente): crea una sessione isolata con i dati iniziali. */
export function DemoCodeForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const code = String(new FormData(e.currentTarget).get('code') ?? '');
        const r = await postJson('/api/demo/session', { code });
        if (r.ok) router.push('/panoramica');
        else {
          setError(r.message ?? 'Codice non valido.');
          setBusy(false);
        }
      }}
    >
      <Label htmlFor="codice-demo">Codice demo</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="codice-demo"
          name="code"
          required
          minLength={4}
          maxLength={64}
          autoComplete="off"
          spellCheck={false}
          placeholder="Il codice che hai ricevuto"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'codice-errore' : 'codice-aiuto'}
          className="h-10 font-mono sm:max-w-xs"
        />
        <Button type="submit" disabled={busy} className="h-10 px-4">
          {busy ? 'Preparo la tua sessione…' : 'Entra nella demo'}
          {!busy && <ArrowRight className="size-4" />}
        </Button>
      </div>
      {error ? (
        <p id="codice-errore" role="alert" className="text-[13px] text-negative">
          {error}
        </p>
      ) : (
        <p id="codice-aiuto" className="text-[13px] text-muted-foreground">
          Ogni accesso apre una sessione separata con i suoi dati: puoi provare ordini e annullamenti senza toccare
          quelli degli altri.
        </p>
      )}
    </form>
  );
}

/** Accesso dell'amministratore (impostazioni globali, budget, fornitori). */
export function AdminLoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="grid gap-3 sm:max-w-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const f = new FormData(e.currentTarget);
        const r = await postJson('/api/admin/login', { email: f.get('email'), password: f.get('password') });
        if (r.ok) router.push('/impostazioni');
        else {
          setError(r.message ?? 'Credenziali non valide.');
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="admin-email">Email</Label>
        <Input id="admin-email" name="email" type="email" required autoComplete="username" className="h-10" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="admin-password">Password</Label>
        <Input
          id="admin-password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          className="h-10"
          aria-describedby={error ? 'admin-errore' : undefined}
        />
      </div>
      {error && (
        <p id="admin-errore" role="alert" className="text-[13px] text-negative">
          {error}
        </p>
      )}
      <Button type="submit" variant="outline" disabled={busy} className="h-10 justify-self-start px-4">
        {busy ? 'Verifico…' : 'Accedi come amministratore'}
      </Button>
    </form>
  );
}
