import type { Metadata } from 'next';
import { Markdown } from '@/components/app/markdown';
import { EmptyState, Page, PageHeader, Panel } from '@/components/app/primitives';
import { readDoc } from '@/server/ui/docs';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Test Center' };

/**
 * TEST CENTER (requisito U15). In FASE 09 mostra gli scenari pianificati, letti da docs/01-architettura/scenari-test.md.
 * L'esecuzione interattiva degli scenari con i modelli reali, gli esiti e le evidenze arrivano nella FASE 11:
 * qui nessun risultato viene mostrato prima di essere stato davvero eseguito (correzione C09).
 */
export default async function TestCenterPage() {
  await pageSession();
  const doc = await readDoc('01-architettura/scenari-test.md');
  return (
    <Page>
      <PageHeader
        title="Test Center"
        finding="Gli scenari di prova dell'agente. Esecuzione, esiti ed evidenze arriveranno con la FASE 11: finché uno scenario non è stato eseguito davvero, qui non compare alcun risultato."
      />
      <Panel title="Scenari pianificati" description="docs/01-architettura/scenari-test.md">
        {doc ? (
          <Markdown text={doc.text} currentPath={doc.entry.path} />
        ) : (
          <EmptyState>Documento degli scenari non trovato.</EmptyState>
        )}
      </Panel>
    </Page>
  );
}
