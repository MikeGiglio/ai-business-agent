// Pagina provvisoria (FASE 02). La pagina di presentazione definitiva arriva in FASE 09.
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 p-8">
      <p className="text-sm font-medium text-neutral-500">Project Work 26 · L-31</p>
      <h1 className="text-3xl font-semibold tracking-tight">AI Business Agent</h1>
      <p className="text-neutral-600">
        Gestionale della NovaDesk S.r.l. con server MCP e harness agentico. Applicazione in costruzione.
      </p>
      <p className="text-xs text-neutral-500">
        NovaDesk S.r.l. è un&apos;impresa interamente fittizia, creata per un Project Work universitario. Dati, persone
        e ordini sono sintetici. Ogni riferimento a imprese reali è casuale.
      </p>
    </main>
  );
}
