import type { Metadata } from 'next';
import Link from 'next/link';
import { Markdown } from '@/components/app/markdown';
import { EmptyState } from '@/components/app/primitives';
import { cn } from '@/lib/utils';
import { listDocs, readDoc } from '@/server/ui/docs';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Documentazione' };

/** DOCUMENTAZIONE (requisito U17): i file di docs/ letti dal repository, sempre allineati al codice. */
export default async function DocsPage({ searchParams }: { searchParams: Promise<{ file?: string }> }) {
  await pageSession();
  const sp = await searchParams;
  const docs = await listDocs();
  const current = await readDoc(sp.file ?? 'README.md');
  const groups = [...new Set(docs.map((d) => d.group))];

  return (
    <div className="grid min-h-full lg:grid-cols-[280px_1fr]">
      <nav aria-label="Documenti" className="border-b px-4 py-4 lg:border-r lg:border-b-0">
        <h1 className="mb-3 text-[16px] font-semibold">Documentazione</h1>
        <div className="flex max-h-64 flex-col gap-4 overflow-y-auto lg:max-h-none">
          {groups.map((g) => (
            <div key={g}>
              <p className="px-2 pb-1 text-[12px] text-muted-foreground">{g}</p>
              <ul className="flex flex-col">
                {docs
                  .filter((d) => d.group === g)
                  .map((d) => (
                    <li key={d.path}>
                      <Link
                        href={`/documentazione?file=${encodeURIComponent(d.path)}`}
                        aria-current={current?.entry.path === d.path ? 'page' : undefined}
                        className={cn(
                          'block rounded-md px-2 py-1 text-[13px] leading-5',
                          current?.entry.path === d.path
                            ? 'bg-secondary'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                        )}
                      >
                        {d.title}
                      </Link>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>
      <article className="min-w-0 px-4 py-6 md:px-10">
        {current ? (
          <>
            <p className="mb-4 font-mono text-[12px] text-muted-foreground">docs/{current.entry.path}</p>
            <Markdown text={current.text} currentPath={current.entry.path} />
          </>
        ) : (
          <EmptyState>Documento non trovato. Scegline uno dall&apos;elenco.</EmptyState>
        )}
      </article>
    </div>
  );
}
