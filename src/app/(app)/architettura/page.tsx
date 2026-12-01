import type { Metadata } from 'next';
import Link from 'next/link';
import { MermaidDiagram } from '@/components/app/mermaid-diagram';
import { EmptyState, Page, PageHeader, Panel } from '@/components/app/primitives';
import { listDiagrams } from '@/server/ui/docs';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Architettura' };

const INFO: Record<string, { title: string; text: string }> = {
  'architettura.mmd': {
    title: 'Architettura dei componenti',
    text: "Monolite modulare: interfaccia web e server MCP sono due ingressi sugli stessi Business Services. L'harness raggiunge i dati solo tramite MCP su HTTP.",
  },
  'classi-mcp.mmd': {
    title: 'Classi del server MCP',
    text: 'I tool come classi (lettura e scrittura), il registro, il server senza stato e i servizi che chiamano. Ricavato dal codice.',
  },
  'classi-harness.mmd': {
    title: "Classi dell'harness e dei fornitori AI",
    text: "Il ciclo agentico, il budget, il salvataggio dei passi, l'astrazione ModelProvider con i suoi adattatori e il client MCP. Ricavato dal codice.",
  },
  'sequenza-ciclo.mmd': {
    title: 'Sequenza del ciclo agentico (scenario ordine con conferma)',
    text: 'Dalla domanda alla scrittura confermata, con i nomi dei metodi reali. Confrontata con un’esecuzione vera di TS-06.',
  },
  'stato-run.mmd': {
    title: "Stati di un'esecuzione dell'agente",
    text: 'In corso, in attesa di conferma, interrotta, completata, fermata, fallita: le transizioni ammesse.',
  },
  'er.mmd': {
    title: 'Schema entità-relazioni',
    text: 'Generato dallo schema del database (npm run docs:er). Notazione a zampa di gallina.',
  },
  'use-case.puml': {
    title: "Casi d'uso",
    text: "Disegnato con PlantUML (Mermaid non ha un diagramma dei casi d'uso stabile) ed esportato in SVG con npm run docs:plantuml.",
  },
};

/** ARCHITETTURA (requisito U16): i diagrammi del progetto disegnati dai sorgenti in docs/diagrams. */
export default async function ArchitecturePage() {
  await pageSession();
  const diagrams = await listDiagrams();
  const order = [
    'architettura.mmd',
    'use-case.puml',
    'classi-mcp.mmd',
    'classi-harness.mmd',
    'sequenza-ciclo.mmd',
    'stato-run.mmd',
    'er.mmd',
  ];
  diagrams.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return (
    <Page>
      <PageHeader
        title="Architettura"
        finding={
          <>
            Diagrammi disegnati dai sorgenti in <code className="font-mono text-[13px]">docs/diagrams</code>. Le scelte
            e le loro motivazioni sono nelle{' '}
            <Link href="/documentazione?file=adr%2FREADME.md" className="underline underline-offset-4">
              decisioni architetturali (ADR)
            </Link>
            .
          </>
        }
      />
      {diagrams.length === 0 && <EmptyState>Nessun diagramma trovato.</EmptyState>}
      {diagrams.map((d) => {
        const info = INFO[d.name] ?? { title: d.name, text: '' };
        return (
          <Panel key={d.name} id={`diagramma-${d.name.replace(/\W/g, '-')}`} title={info.title} description={info.text}>
            {d.kind === 'mermaid' ? (
              <MermaidDiagram source={d.source} title={info.title} />
            ) : d.svgDataUrl ? (
              <div className="overflow-x-auto">
                {/* eslint-disable-next-line @next/next/no-img-element -- SVG locale in data URL, non serve l'ottimizzazione */}
                <img src={d.svgDataUrl} alt={info.title} className="mx-auto h-auto max-w-full" />
              </div>
            ) : (
              <pre className="max-h-96 overflow-auto rounded-md bg-raised p-3 font-mono text-[12px] leading-5">
                {d.source}
              </pre>
            )}
            {(d.kind === 'mermaid' || d.svgDataUrl) && (
              <details className="mt-3">
                <summary className="cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">
                  Sorgente ({d.name})
                </summary>
                <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-raised p-3 font-mono text-[12px] leading-5">
                  {d.source}
                </pre>
              </details>
            )}
          </Panel>
        );
      })}
    </Page>
  );
}
