import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { currentSession } from '@/server/security/session';

/**
 * Sessione per le PAGINE del gestionale: senza sessione valida si torna alla pagina di accesso.
 * `cache` evita di rileggere la sessione più volte nella stessa richiesta (layout + pagina).
 * Ogni pagina la chiede da sé: i layout non vengono rieseguiti a ogni navigazione, quindi non bastano da soli.
 */
export const pageSession = cache(async () => {
  const ctx = await currentSession();
  if (!ctx) redirect('/?sessione=scaduta');
  return ctx;
});
