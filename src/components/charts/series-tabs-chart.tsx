'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { LineChart, type LinePoint } from './line-chart';

export interface Series {
  key: string;
  label: string;
  total: string;
  note: string;
  points: LinePoint[];
  unit: 'eur' | 'count';
  summary: string;
}

const eur0 = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const int = new Intl.NumberFormat('it-IT');

/**
 * Pattern "KPI come schede del grafico" (scheda dello stile): gli indicatori sopra il grafico sono le sue schede.
 * La scheda scelta ha una riga da 2 px e l'etichetta in inchiostro; scegliendone un'altra cambia la serie.
 */
export function SeriesTabsChart({ series }: { series: Series[] }) {
  const [sel, setSel] = useState(series[0]!.key);
  const current = series.find((s) => s.key === sel) ?? series[0]!;
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Serie del grafico" className="flex flex-wrap gap-x-8 gap-y-2">
        {series.map((s) => {
          const on = s.key === sel;
          return (
            <button
              key={s.key}
              role="tab"
              type="button"
              aria-selected={on}
              aria-controls="grafico-serie"
              onClick={() => setSel(s.key)}
              className={cn(
                '-mb-px border-b-2 pb-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                on ? 'border-foreground' : 'border-transparent hover:border-border',
              )}
            >
              <span className={cn('block text-[12px]', on ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                {s.label}
              </span>
              <span className={cn('num block text-[28px] leading-9', on ? 'font-normal' : 'font-light')}>
                {s.total}
              </span>
              <span className="block text-[12px] text-muted-foreground">{s.note}</span>
            </button>
          );
        })}
      </div>
      <div id="grafico-serie" role="tabpanel">
        <LineChart
          points={current.points}
          summary={current.summary}
          format={(v) => (current.unit === 'eur' ? eur0.format(v) : int.format(v))}
        />
      </div>
    </div>
  );
}
