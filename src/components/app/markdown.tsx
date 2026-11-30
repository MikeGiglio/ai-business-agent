import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Risolve un link relativo tra documenti (es. "../adr/README.md") rispetto al documento corrente. */
export function resolveDocLink(current: string, href: string): string | null {
  if (/^[a-z]+:/i.test(href) || href.startsWith('#')) return null;
  const [file] = href.split('#');
  if (!file?.endsWith('.md')) return null;
  const parts = current.split('/').slice(0, -1);
  for (const seg of file.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg) parts.push(seg);
  }
  const rel = parts.join('/');
  return rel.startsWith('docs/') ? rel.slice(5) : rel;
}

/**
 * Documento markdown della cartella docs/, con lo stile del gestionale. Nessun HTML grezzo viene eseguito.
 * I link tra documenti restano dentro la pagina Documentazione.
 */
export function Markdown({ text, currentPath }: { text: string; currentPath: string }) {
  return (
    <div className="doc max-w-[78ch] text-[15px] leading-7 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-raised [&_code]:px-1 [&_code]:font-mono [&_code]:text-[13px] [&_h1]:mb-4 [&_h1]:text-[22px] [&_h1]:leading-8 [&_h1]:font-semibold [&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-[18px] [&_h2]:font-semibold [&_h3]:mt-6 [&_h3]:mb-1 [&_h3]:text-[16px] [&_h3]:font-semibold [&_hr]:my-6 [&_li]:ml-5 [&_ol]:my-2 [&_ol]:list-decimal [&_p]:my-2 [&_pre]:my-3 [&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-raised [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_table]:my-3 [&_table]:block [&_table]:overflow-x-auto [&_td]:border-b [&_td]:border-rule [&_td]:px-3 [&_td]:py-1.5 [&_td]:align-top [&_th]:border-b [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:text-[13px] [&_th]:font-normal [&_th]:text-muted-foreground [&_ul]:my-2 [&_ul]:list-disc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href = '', children }) => {
            const doc = resolveDocLink(currentPath, href);
            if (doc)
              return (
                <Link href={`/documentazione?file=${encodeURIComponent(doc)}`} className="underline underline-offset-4">
                  {children}
                </Link>
              );
            if (href.startsWith('#'))
              return (
                <a href={href} className="underline underline-offset-4">
                  {children}
                </a>
              );
            return (
              <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                {children}
              </a>
            );
          },
          // Il titolo del documento diventa h2: l'unico h1 della pagina è quello della sezione.
          h1: ({ children }) => <h2 className="mb-4 text-[22px] leading-8 font-semibold">{children}</h2>,
          img: () => null,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
