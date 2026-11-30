import { cn } from '@/lib/utils';

/**
 * Mattoni comuni delle schermate (regole "app screens"):
 * titolo sostantivo a 22 px, nessuna intestazione "hero"; pannelli piatti con bordo da 1 px e nessuna ombra;
 * bollini pallidi con testo scuro dello stesso tono; codici in IBM Plex Mono (il "volto" del prodotto).
 */

export function PageHeader({
  title,
  finding,
  actions,
  className,
}: {
  title: string;
  /** La "scoperta" della schermata: il fatto che più merita attenzione, letto subito sotto il titolo. */
  finding?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-x-6 gap-y-3', className)}>
      <div className="min-w-0">
        <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.01em]">{title}</h1>
        {finding && <p className="mt-1 max-w-[72ch] text-[14px] text-muted-foreground">{finding}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-6 p-4 md:p-6', className)}>{children}</div>;
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={id && title ? `${id}-titolo` : undefined}
      className={cn('min-w-0 rounded-lg border bg-card', className)}
    >
      {(title || actions) && (
        <header className="flex items-start justify-between gap-4 px-4 pt-3.5 pb-2">
          <div className="min-w-0">
            {title && (
              <h2 id={id ? `${id}-titolo` : undefined} className="text-[16px] leading-6 font-semibold">
                {title}
              </h2>
            )}
            {description && <p className="text-[12px] leading-4 text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn('px-4 pb-4', !title && !actions && 'pt-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export type Tone = 'neutral' | 'warning' | 'positive' | 'negative';

const TONE: Record<Tone, string> = {
  neutral: 'bg-pill-neutral text-pill-neutral-ink',
  warning: 'bg-pill-warning text-pill-warning-ink',
  positive: 'bg-pill-positive text-pill-positive-ink',
  negative: 'bg-pill-negative text-pill-negative-ink',
};

export function Pill({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center rounded-full px-2 text-[12px] leading-none font-medium whitespace-nowrap',
        TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Codice di un oggetto del dominio (SKU, numero d'ordine, codice cliente) in IBM Plex Mono. */
export function Code({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[13px] tracking-[-0.01em]', className)}>{children}</span>;
}

/** Riga di indicatori in un unico contenitore diviso da linee sottili (niente riquadri con icone). */
export function KpiStrip({
  items,
  className,
}: {
  items: Array<{ label: string; value: React.ReactNode; note?: React.ReactNode; muted?: boolean }>;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        // Linee sottili tra le celle con il "gap da 1 px" sul colore del bordo: funziona con qualsiasi numero di colonne.
        'grid gap-px overflow-hidden rounded-lg border bg-border',
        items.length === 4 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3',
        className,
      )}
    >
      {items.map((k) => (
        <div key={k.label} className="bg-card px-4 py-3">
          <dt className="text-[12px] text-muted-foreground">{k.label}</dt>
          <dd
            className={cn(
              'num mt-0.5 text-[24px] leading-8 font-normal sm:text-[28px] sm:leading-9',
              k.muted && 'text-muted-foreground',
            )}
          >
            {k.value}
          </dd>
          {k.note && <dd className="text-[12px] leading-4 text-muted-foreground">{k.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** Stato vuoto: la cornice resta, una frase dice cosa manca e cosa fare. */
export function EmptyState({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'rounded-md border border-dashed px-4 py-8 text-center text-[14px] text-muted-foreground',
        className,
      )}
    >
      {children}
    </div>
  );
}
