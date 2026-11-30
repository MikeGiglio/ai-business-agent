'use client';

import { Page, PageHeader } from '@/components/app/primitives';
import { Button } from '@/components/ui/button';

/** Errore imprevisto in una pagina del gestionale: messaggio chiaro, nessun dettaglio interno, possibilità di riprovare. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Page>
      <PageHeader
        title="Qualcosa non ha funzionato"
        finding="La pagina non è stata caricata. I dati non sono stati modificati. Riprova; se il problema resta, ricarica la pagina."
        actions={<Button onClick={reset}>Riprova</Button>}
      />
      {error.digest && (
        <p className="font-mono text-[12px] text-muted-foreground">Codice dell&apos;errore: {error.digest}</p>
      )}
    </Page>
  );
}
