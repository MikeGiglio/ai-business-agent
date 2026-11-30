'use client';

import { useId, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

export interface LinePoint {
  label: string;
  value: number;
}

/** Tacche "tonde" sull'asse Y: 4-6 valori puliti, il massimo sopra il valore più alto. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1]! < max) ticks.push(ticks[ticks.length - 1]! + step);
  return ticks;
}

/**
 * Grafico a linea secondo le regole delle schermate di lavoro: una serie, nessuna legenda, 3-5 linee guida
 * sottili, linea da 2 px a segmenti dritti senza riempimento, nell'unica tinta dei dati. Al passaggio del mouse
 * (o con le frecce della tastiera) compaiono il punto, una guida tratteggiata e il valore.
 * Un riassunto testuale accessibile accompagna sempre il disegno.
 */
export function LineChart({
  points,
  format,
  height = 180,
  summary,
}: {
  points: LinePoint[];
  format: (v: number) => string;
  height?: number;
  summary: string;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = height;
  const pad = { top: 12, right: 12, bottom: 26, left: 56 };
  const max = Math.max(...points.map((p) => p.value), 0);
  const ticks = useMemo(() => niceTicks(max), [max]);
  const top = ticks[ticks.length - 1]!;
  const x = (i: number) => pad.left + (points.length <= 1 ? 0 : (i * (W - pad.left - pad.right)) / (points.length - 1));
  const y = (v: number) => pad.top + (1 - v / top) * (H - pad.top - pad.bottom);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const active = hover ?? points.length - 1;
  const cur = points[active];

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="sr-only">{summary}</figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-ring"
        role="img"
        aria-labelledby={`${id}-desc`}
        tabIndex={0}
        onMouseLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') setHover(Math.max(0, active - 1));
          if (e.key === 'ArrowRight') setHover(Math.min(points.length - 1, active + 1));
        }}
      >
        <desc id={`${id}-desc`}>{cur ? `${cur.label}: ${format(cur.value)}. ${summary}` : summary}</desc>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke="var(--rule)" strokeWidth={1} />
            <text
              x={pad.left - 8}
              y={y(t) + 4}
              textAnchor="end"
              fontSize={12}
              fill="var(--muted-foreground)"
              className="num"
            >
              {format(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => (
          <text key={p.label} x={x(i)} y={H - 6} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">
            {p.label}
          </text>
        ))}
        <path d={path} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" />
        {cur && (
          <g>
            <line
              x1={x(active)}
              x2={x(active)}
              y1={pad.top}
              y2={H - pad.bottom}
              stroke="var(--muted-foreground)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <circle
              cx={x(active)}
              cy={y(cur.value)}
              r={4}
              fill="var(--background)"
              stroke="var(--chart-1)"
              strokeWidth={2}
            />
          </g>
        )}
        {/* Fasce invisibili per il passaggio del mouse, una per punto. */}
        {points.map((p, i) => (
          <rect
            key={`h-${p.label}`}
            x={x(i) - (W - pad.left - pad.right) / Math.max(points.length - 1, 1) / 2}
            y={0}
            width={(W - pad.left - pad.right) / Math.max(points.length - 1, 1)}
            height={H}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>
      {/* Il valore compare solo durante l'esplorazione (mouse o frecce): a riposo lo dice già la scheda sopra. */}
      <p className={cn('num h-4 text-[12px] text-muted-foreground', hover === null && 'invisible')} aria-live="polite">
        {cur && hover !== null ? (
          <>
            {cur.label}: <span className="text-foreground">{format(cur.value)}</span>
          </>
        ) : null}
      </p>
    </figure>
  );
}
