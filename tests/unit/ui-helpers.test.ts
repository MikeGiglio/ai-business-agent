/**
 * Funzioni pure dell'interfaccia (FASE 09): unione dei passi della timeline, conversione delle anteprime del server
 * in "scontrino", link tra documenti, URL dei filtri e formattazione italiana.
 */
import { describe, expect, it } from 'vitest';
import { toReceipt } from '@/components/access/preview-receipt';
import { mergeSteps } from '@/components/agent/run-timeline';
import { hrefWith } from '@/components/app/list-controls';
import { resolveDocLink } from '@/components/app/markdown';
import type { StepData } from '@/lib/agent-client';
import { DASH, formatEur, formatInt, formatMs, ORDER_STATUS, plural, STOCK_STATUS } from '@/lib/format';

const step = (over: Partial<StepData>): StepData => ({
  seq: 1,
  stepKey: 'it1:model',
  iteration: 1,
  type: 'model_request',
  status: 'started',
  payload: {},
  durationMs: null,
  at: '2026-11-30T10:00:00.000Z',
  ...over,
});

describe('timeline: mergeSteps', () => {
  it("l'evento 'completato' aggiorna il passo 'avviato' con la stessa chiave, senza perdere i dati della richiesta", () => {
    const started = step({ payload: { model: 'qwen3.5:4b', messages: 3 } });
    const done = step({ seq: 1, status: 'completed', payload: {}, durationMs: 850 });
    const merged = mergeSteps([started], [done]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      status: 'completed',
      durationMs: 850,
      payload: { model: 'qwen3.5:4b', messages: 3 },
    });
  });

  it('ordina per numero di sequenza anche se gli eventi arrivano in disordine', () => {
    const merged = mergeSteps(
      [],
      [step({ seq: 3, stepKey: 'c' }), step({ seq: 1, stepKey: 'a' }), step({ seq: 2, stepKey: 'b' })],
    );
    expect(merged.map((s) => s.stepKey)).toEqual(['a', 'b', 'c']);
  });
});

describe('scontrino: toReceipt', () => {
  it('nuovo ordine: righe, totali e giacenza prima/dopo', () => {
    const r = toReceipt('create_order', {
      title: 'Nuovo ordine',
      customer: { customer_code: 'CUS-00017', name: 'Ferri & Bianchi Studio Associato' },
      lines: [
        {
          sku: 'MON-0001',
          name: 'Monitor',
          quantity: 2,
          unit_price: 289,
          line_total: 578,
          stock_before: 40,
          stock_after: 38,
        },
      ],
      totals: { subtotal: 578, vat: 127.16, total: 705.16 },
      warnings: [],
    });
    expect(r.lines[0]).toMatchObject({ stock_before: 40, stock_after: 38 });
    expect(r.totals?.total).toBe(705.16);
  });

  it('annullamento: le righe sono i prodotti rimessi a magazzino, con il motivo nel riepilogo', () => {
    const r = toReceipt('cancel_order', {
      title: 'Annullamento ordine',
      order_number: 'ORD-2026-00238',
      customer: { customer_code: 'CUS-00031', name: 'Mario Rossi' },
      total: 120,
      reason: 'Il cliente ha cambiato idea',
      restock: [{ sku: 'KBD-0001', name: 'Tastiera', quantity: 1, stock_before: 10, stock_after: 11 }],
      warnings: [],
    });
    expect(r.order_number).toBe('ORD-2026-00238');
    expect(r.lines[0]).toMatchObject({ sku: 'KBD-0001', stock_before: 10, stock_after: 11 });
    expect(r.summary?.map((s) => s.label)).toEqual(["Totale dell'ordine", 'Motivo']);
  });

  it('rettifica di magazzino: una riga con la variazione', () => {
    const r = toReceipt('update_stock', {
      title: 'Aggiornamento di magazzino',
      sku: 'ACC-0001',
      name: 'Supporto',
      quantity_change: 5,
      previous_qty: 60,
      new_qty: 65,
      reason: 'Riassortimento',
      warnings: [],
    });
    expect(r.lines).toEqual([{ sku: 'ACC-0001', name: 'Supporto', quantity: 5, stock_before: 60, stock_after: 65 }]);
  });
});

describe('documentazione: resolveDocLink', () => {
  it('risolve i link relativi tra documenti e ignora quelli esterni', () => {
    expect(resolveDocLink('01-architettura/harness-e-hitl.md', 'sicurezza.md')).toBe('01-architettura/sicurezza.md');
    expect(resolveDocLink('report/FASE-08.md', '../adr/README.md#adr-020')).toBe('adr/README.md');
    expect(resolveDocLink('README.md', 'https://example.com/x.md')).toBeNull();
    expect(resolveDocLink('README.md', '#sezione')).toBeNull();
    expect(resolveDocLink('README.md', '../src/app/page.tsx')).toBeNull();
  });
});

describe('filtri e formattazione', () => {
  it('hrefWith mantiene i filtri e toglie quelli vuoti', () => {
    expect(hrefWith('/ordini', { stato: 'spediti', cliente: undefined }, { da: '25' })).toBe(
      '/ordini?stato=spediti&da=25',
    );
    expect(hrefWith('/ordini', { stato: 'spediti' }, { stato: undefined })).toBe('/ordini');
  });

  it('valori mancanti come trattino, mai come zero; formati italiani', () => {
    expect(formatEur(null)).toBe(DASH);
    expect(formatInt(undefined)).toBe(DASH);
    expect(formatEur(705.16)).toMatch(/705,16/);
    expect(formatInt(12000)).toBe('12.000');
    expect(formatMs(850)).toBe('850 ms');
    expect(formatMs(13_600)).toBe('13,6 s');
    expect(plural(1, 'chiamata', 'chiamate')).toBe('1 chiamata');
    expect(plural(3, 'chiamata', 'chiamate')).toBe('3 chiamate');
    expect(plural(0, 'chiamata', 'chiamate')).toBe('0 chiamate');
  });

  it('il colore va solo sugli stati che chiedono un intervento', () => {
    expect(ORDER_STATUS.pending!.tone).toBe('warning');
    expect(ORDER_STATUS.delivered!.tone).toBe('neutral');
    expect(STOCK_STATUS.disponibile!.tone).toBe('neutral');
    expect(STOCK_STATUS.esaurito!.tone).toBe('negative');
  });
});

describe('Test Center: confronto degli importi nelle risposte', () => {
  it('accetta il formato italiano con e senza separatore delle migliaia (bug trovato con TS-03)', async () => {
    const { mentionsAmount } = await import('@/server/testing/scenarios');
    expect(mentionsAmount('Totale: €1.960,42', 1960.42)).toBe(true);
    expect(mentionsAmount('Totale 1960,42 €', 1960.42)).toBe(true);
    expect(mentionsAmount('total 1,960.42', 1960.42)).toBe(true);
    expect(mentionsAmount('Totale: 1.960,43 €', 1960.42)).toBe(false);
    // Importi interi (decimali 00) anche senza decimali (seconda correzione, TS-05), ma non numeri più lunghi o diversi.
    expect(mentionsAmount('Fatturato netto: €47.694', 47694)).toBe(true);
    expect(mentionsAmount('Totale 47694 euro', 47694)).toBe(true);
    expect(mentionsAmount('Totale €47.694,50', 47694)).toBe(false);
    expect(mentionsAmount('Totale €147.694', 47694)).toBe(false);
    expect(mentionsAmount('Totale 1.960', 1960.42)).toBe(false);
  });
});

describe('larghezza naturale dei diagrammi Mermaid (FASE 13)', () => {
  it("legge la larghezza dallo stile dell'SVG e la arrotonda per eccesso", async () => {
    const { naturalWidth } = await import('@/components/app/mermaid-diagram');
    expect(naturalWidth('<svg width="100%" style="max-width: 2345.2px;" viewBox="0 0 2345 800">')).toBe(2346);
    expect(naturalWidth('<svg width="100%">')).toBeNull();
  });
});
