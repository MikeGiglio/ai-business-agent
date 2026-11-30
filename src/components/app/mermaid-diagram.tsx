'use client';

import { useTheme } from 'next-themes';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';

// Mermaid non regge più disegni contemporanei sulla stessa pagina: si mettono in coda, uno alla volta.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

/**
 * Larghezza "naturale" del disegno: Mermaid la scrive nello stile dell'SVG (`max-width: 1234.5px`).
 * Serve a mostrare i diagrammi molto larghi (classi, ER) a grandezza piena, con scorrimento orizzontale.
 */
export function naturalWidth(svg: string): number | null {
  const m = /max-width:\s*([\d.]+)px/.exec(svg);
  return m ? Math.ceil(Number(m[1])) : null;
}

/**
 * Diagramma Mermaid disegnato nel browser dal sorgente in docs/diagrams (requisito U16).
 * La libreria viene caricata solo su questa pagina; `securityLevel: 'strict'` impedisce script e HTML nei testi.
 */
export function MermaidDiagram({ source, title }: { source: string; title: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { resolvedTheme } = useTheme();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const out = await enqueue(async () => {
          const mermaid = (await import('mermaid')).default;
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: resolvedTheme === 'dark' ? 'dark' : 'neutral',
            fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
          });
          const r = await mermaid.render(`mmd${id}-${resolvedTheme ?? 'light'}`, source);
          return r;
        });
        if (!cancelled) {
          setSvg(out.svg);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source, resolvedTheme, id]);

  if (error)
    return (
      <p role="alert" className="text-[13px] text-negative">
        Il diagramma «{title}» non si può disegnare: {error}
      </p>
    );
  if (!svg) return <p className="py-10 text-center text-[13px] text-muted-foreground">Disegno il diagramma…</p>;
  const width = naturalWidth(svg);
  return (
    <div>
      {width && width > 1100 && (
        <div className="mb-2 flex justify-end">
          <Button variant="outline" size="sm" aria-pressed={full} onClick={() => setFull((f) => !f)}>
            {full ? 'Adatta alla pagina' : `Ingrandisci (${width} px)`}
          </Button>
        </div>
      )}
      <div
        role="img"
        aria-label={title}
        className={
          full
            ? 'overflow-x-auto [&_svg]:h-auto [&_svg]:!max-w-none'
            : 'overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full'
        }
        // L'SVG è prodotto da Mermaid in modalità "strict" a partire da file del repository (non da input dell'utente).
        dangerouslySetInnerHTML={{ __html: full && width ? svg.replace('width="100%"', `width="${width}"`) : svg }}
      />
    </div>
  );
}
