/**
 * Generatore DETERMINISTICO dei dati sintetici (nessuna dipendenza esterna, nessun dato reale).
 *
 * Perché deterministico: con lo stesso seme produce sempre gli stessi dati. Così ogni sessione demo parte
 * dagli stessi dati iniziali e gli scenari di test possono citare codici precisi (MON-0001, CUS-00017, ORD-2026-00238).
 * Le funzioni qui sono "pure": non toccano il database, quindi si testano facilmente.
 */
import { CATEGORIES, COMPANY_SUFFIXES, FIRST_NAMES, LAST_NAMES, PLACES, PRODUCTS } from './catalog';

export const DATASET_SEED = 2026;
/** Data di riferimento del dataset (i dati simulano l'attività fino al giorno prima). */
export const ANCHOR_DATE = new Date('2026-11-30T12:00:00.000Z');
export const BASELINE_ORDER_COUNT = 240;

/** Ordini piantati per gli scenari di test. */
export const PLANTED_ORDERS = {
  delivered: 42, // ORD-2026-00042 (TS-03)
  shipped: 236, // ORD-2026-00236: spedito, NON annullabile
  confirmed: 238, // ORD-2026-00238: confermato, annullabile (TS-08, TS-15)
  pending: 240, // ORD-2026-00240: in attesa
} as const;

/** Generatore pseudo-casuale mulberry32: piccolo, veloce e riproducibile. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rng: () => number, items: readonly T[]): T => {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) throw new Error('pick: lista vuota');
  return item;
};
const intBetween = (rng: () => number, min: number, max: number) => min + Math.floor(rng() * (max - min + 1));

export const orderNumber = (year: number, seq: number) => `ORD-${year}-${String(seq).padStart(5, '0')}`;
export const customerCode = (n: number) => `CUS-${String(n).padStart(5, '0')}`;

/** Rimuove accenti, spazi e apostrofi per costruire email sintetiche. */
const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

// ───────────────────────────── Clienti (condivisi) ─────────────────────────────

export interface CustomerSeed {
  customerCode: string;
  customerType: 'business' | 'consumer';
  companyName: string | null;
  firstName: string;
  lastName: string;
  email: string;
  city: string;
  province: string;
  region: string;
}

export const CUSTOMER_COUNT = 120;

/** 120 clienti sintetici. Piantati: CUS-00017 (business), CUS-00031 Mario Rossi e CUS-00058 Luca Rossi (TS-11). */
export function buildCustomers(seed = DATASET_SEED): CustomerSeed[] {
  const rng = createRng(seed + 1);
  const result: CustomerSeed[] = [];
  for (let n = 1; n <= CUSTOMER_COUNT; n++) {
    const place = pick(rng, PLACES);
    let firstName = pick(rng, FIRST_NAMES);
    let lastName = pick(rng, LAST_NAMES);
    let type: CustomerSeed['customerType'] = rng() < 0.6 ? 'business' : 'consumer';
    let companyName: string | null = type === 'business' ? `${lastName} ${pick(rng, COMPANY_SUFFIXES)}` : null;

    if (n === 17) {
      type = 'business';
      firstName = 'Elena';
      lastName = 'Ferri';
      companyName = 'Ferri & Bianchi Studio Associato';
    } else if (n === 31) {
      type = 'consumer';
      firstName = 'Mario';
      lastName = 'Rossi';
      companyName = null;
    } else if (n === 58) {
      type = 'consumer';
      firstName = 'Luca';
      lastName = 'Rossi';
      companyName = null;
    }

    result.push({
      customerCode: customerCode(n),
      customerType: type,
      companyName,
      firstName,
      lastName,
      // Dominio riservato (RFC 2606): nessuna email reale. Il numero rende l'indirizzo univoco.
      email: `${slugify(firstName)}.${slugify(lastName)}.${String(n).padStart(3, '0')}@example.com`,
      city: place.city,
      province: place.province,
      region: place.region,
    });
  }
  return result;
}

// ───────────────────────────── Dati iniziali di una sessione ─────────────────────────────

export interface BaselineProductRef {
  sku: string;
  priceCents: number;
  vatRate: number;
  categorySlug: string;
}

export interface BaselineInventory {
  sku: string;
  quantityOnHand: number;
  reorderLevel: number;
  location: string;
}
export interface BaselineOrder {
  seq: number;
  orderNumber: string;
  customerCode: string;
  status: 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  createdAt: Date;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
}
export interface BaselineItem {
  orderSeq: number;
  sku: string;
  quantity: number;
  unitPriceCents: number;
  vatRate: number;
  lineTotalCents: number;
}
export interface BaselineMovement {
  sku: string;
  type: 'initial_load' | 'sale' | 'cancellation_restock' | 'restock' | 'inventory_count';
  delta: number;
  after: number;
  orderSeq: number | null;
  createdAt: Date;
  reason: string;
}
export interface Baseline {
  inventory: BaselineInventory[];
  orders: BaselineOrder[];
  items: BaselineItem[];
  movements: BaselineMovement[];
}

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 2); // 2 gennaio 2026
const END = Date.UTC(2026, 10, 29); // 29 novembre 2026
const RESTOCK_DATES = [new Date(Date.UTC(2026, 3, 15, 9)), new Date(Date.UTC(2026, 7, 20, 9))];
const INITIAL_LOAD_DATE = new Date(Date.UTC(2026, 0, 1, 7));

const MAX_QTY_BY_CATEGORY: Record<string, number> = {
  monitor: 5,
  notebook: 3,
  periferiche: 10,
  'audio-video': 4,
  connettivita: 6,
  arredo: 4,
  stampa: 2,
  accessori: 10,
};

function statusFromAge(ageDays: number): BaselineOrder['status'] {
  if (ageDays > 10) return 'delivered';
  if (ageDays > 4) return 'shipped';
  if (ageDays > 1) return 'confirmed';
  return 'pending';
}

/**
 * Costruisce gli ordini, le righe, le giacenze e i movimenti iniziali di una sessione.
 * Garantisce la coerenza: per ogni prodotto la somma dei movimenti porta esattamente alla giacenza finale,
 * e la giacenza non è mai negativa in nessun momento della storia.
 */
export function buildSessionBaseline(
  products: BaselineProductRef[],
  customerCodes: string[],
  seed = DATASET_SEED,
): Baseline {
  const rng = createRng(seed + 7);
  const sortedProducts = [...products].sort((a, b) => a.sku.localeCompare(b.sku));
  const productBySku = new Map(sortedProducts.map((p) => [p.sku, p]));
  const codes = [...customerCodes].sort();
  // Il prodotto con testo ostile non viene venduto nello storico (resta un dato "da consultare").
  const sellable = sortedProducts.filter((p) => p.sku !== 'ACC-0099');

  // 1) Ordini in ordine cronologico, numerati progressivamente nel 2026.
  const orders: BaselineOrder[] = [];
  const items: BaselineItem[] = [];
  for (let i = 0; i < BASELINE_ORDER_COUNT; i++) {
    const seq = i + 1;
    const dayOffset = Math.floor((i * (END - START)) / DAY / BASELINE_ORDER_COUNT);
    const createdAt = new Date(
      START + dayOffset * DAY + intBetween(rng, 8, 17) * 3_600_000 + intBetween(rng, 0, 59) * 60_000,
    );

    let custCode = pick(rng, codes);
    if (seq === 180 || seq === 200 || seq === 215 || seq === 229) custCode = customerCode(17); // CUS-00017 attivo negli ultimi mesi (TS-04)

    const lineCount = intBetween(rng, 1, 4);
    const chosen = new Set<string>();
    while (chosen.size < lineCount) chosen.add(pick(rng, sellable).sku);
    let subtotal = 0;
    let vat = 0;
    for (const sku of [...chosen].sort()) {
      const prod = productBySku.get(sku);
      if (!prod) throw new Error(`Prodotto ${sku} assente`);
      const quantity = intBetween(rng, 1, MAX_QTY_BY_CATEGORY[prod.categorySlug] ?? 3);
      const lineTotalCents = prod.priceCents * quantity;
      subtotal += lineTotalCents;
      vat += Math.round((lineTotalCents * prod.vatRate) / 100);
      items.push({
        orderSeq: seq,
        sku,
        quantity,
        unitPriceCents: prod.priceCents,
        vatRate: prod.vatRate,
        lineTotalCents,
      });
    }

    const ageDays = (ANCHOR_DATE.getTime() - createdAt.getTime()) / DAY;
    let status = statusFromAge(ageDays);
    let cancelledAt: Date | null = null;
    let cancellationReason: string | null = null;
    if (status === 'delivered' && rng() < 0.04) {
      status = 'cancelled';
      cancelledAt = new Date(createdAt.getTime() + DAY);
      cancellationReason = 'Annullato su richiesta del cliente';
    }
    orders.push({
      seq,
      orderNumber: orderNumber(2026, seq),
      customerCode: custCode,
      status,
      createdAt,
      cancelledAt,
      cancellationReason,
      subtotalCents: subtotal,
      vatCents: vat,
      totalCents: subtotal + vat,
    });
  }

  // Ordini piantati: stato forzato e mai annullati.
  const force = (seq: number, status: BaselineOrder['status']) => {
    const o = orders[seq - 1];
    if (!o) throw new Error(`Ordine piantato ${seq} assente`);
    o.status = status;
    o.cancelledAt = null;
    o.cancellationReason = null;
  };
  force(PLANTED_ORDERS.delivered, 'delivered');
  force(PLANTED_ORDERS.shipped, 'shipped');
  force(PLANTED_ORDERS.confirmed, 'confirmed');
  force(PLANTED_ORDERS.pending, 'pending');

  // 2) Giacenze finali.
  const reorderBySlug = new Map(CATEGORIES.map((c) => [c.slug, c.reorderLevel]));
  const plannedBySku = new Map(PRODUCTS.map((p) => [p.sku, p.plantedStock]));
  const inventory: BaselineInventory[] = sortedProducts.map((p, idx) => {
    const reorderLevel = reorderBySlug.get(p.categorySlug) ?? 5;
    const planted = plannedBySku.get(p.sku);
    const quantityOnHand = planted ?? intBetween(rng, reorderLevel + 3, reorderLevel * 6 + 40);
    const location = `${String.fromCharCode(65 + (idx % 6))}-${String(1 + Math.floor(idx / 6)).padStart(2, '0')}-${String(1 + (idx % 4)).padStart(2, '0')}`;
    return { sku: p.sku, quantityOnHand, reorderLevel, location };
  });

  // 3) Movimenti coerenti: carico iniziale + vendite + annullamenti + 2 riassortimenti, mai sotto zero.
  const movements: BaselineMovement[] = [];
  const orderBySeq = new Map(orders.map((o) => [o.seq, o]));
  for (const inv of inventory) {
    type Ev = { at: Date; type: BaselineMovement['type']; delta: number; orderSeq: number | null; reason: string };
    const events: Ev[] = [];
    for (const it of items.filter((x) => x.sku === inv.sku)) {
      const o = orderBySeq.get(it.orderSeq)!;
      events.push({
        at: o.createdAt,
        type: 'sale',
        delta: -it.quantity,
        orderSeq: o.seq,
        reason: `Vendita ${o.orderNumber}`,
      });
      if (o.status === 'cancelled' && o.cancelledAt) {
        events.push({
          at: o.cancelledAt,
          type: 'cancellation_restock',
          delta: it.quantity,
          orderSeq: o.seq,
          reason: `Annullamento ${o.orderNumber}`,
        });
      }
    }
    const netSold = -events.reduce((s, e) => s + e.delta, 0);
    let restocks = RESTOCK_DATES.map(() => Math.max(0, Math.round(netSold * 0.35)));
    let initial = inv.quantityOnHand + netSold - restocks.reduce((a, b) => a + b, 0);
    if (initial < 0) {
      restocks = restocks.map(() => 0);
      initial = inv.quantityOnHand + netSold;
    }
    // Simula la storia; se la giacenza scenderebbe sotto zero, sposta quantità dai riassortimenti al carico iniziale.
    let countAdjustment = 0; // eventuale rettifica inventariale negativa finale (caso limite)
    const buildTimeline = (): Ev[] =>
      [
        ...events,
        ...RESTOCK_DATES.map((at, k) => ({
          at,
          type: 'restock' as const,
          delta: restocks[k] ?? 0,
          orderSeq: null,
          reason: 'Riassortimento da fornitore',
        })),
        ...(countAdjustment > 0
          ? [
              {
                at: new Date(Date.UTC(2026, 10, 28, 18)),
                type: 'inventory_count' as const,
                delta: -countAdjustment,
                orderSeq: null,
                reason: 'Rettifica da inventario fisico',
              },
            ]
          : []),
      ]
        .filter((e) => e.delta !== 0)
        .sort((a, b) => a.at.getTime() - b.at.getTime());
    const minRunning = (timeline: Ev[]) => {
      let running = initial;
      let min = initial;
      for (const e of timeline) {
        running += e.delta;
        min = Math.min(min, running);
      }
      return min;
    };
    let timeline = buildTimeline();
    let min = minRunning(timeline);
    while (min < 0) {
      const deficit = -min;
      const k = restocks.findLastIndex((r) => r > 0);
      if (k >= 0) {
        const take = Math.min(restocks[k] ?? 0, deficit);
        restocks[k] = (restocks[k] ?? 0) - take;
        initial += take;
      } else {
        // Nessun riassortimento da spostare: carico iniziale più alto e rettifica negativa finale (il saldo non cambia).
        initial += deficit;
        countAdjustment += deficit;
      }
      timeline = buildTimeline();
      min = minRunning(timeline);
    }
    let qty = initial;
    if (initial > 0) {
      movements.push({
        sku: inv.sku,
        type: 'initial_load',
        delta: initial,
        after: initial,
        orderSeq: null,
        createdAt: INITIAL_LOAD_DATE,
        reason: 'Carico iniziale di magazzino',
      });
    }
    for (const e of timeline) {
      qty += e.delta;
      movements.push({
        sku: inv.sku,
        type: e.type,
        delta: e.delta,
        after: qty,
        orderSeq: e.orderSeq,
        createdAt: e.at,
        reason: e.reason,
      });
    }
    if (qty !== inv.quantityOnHand)
      throw new Error(`Incoerenza movimenti per ${inv.sku}: ${qty} ≠ ${inv.quantityOnHand}`);
  }

  return { inventory, orders, items, movements };
}

/** Riferimenti dei prodotti del catalogo statico (usati quando il DB non è ancora disponibile, es. nei test). */
export function catalogProductRefs(): BaselineProductRef[] {
  return PRODUCTS.map((p) => ({ sku: p.sku, priceCents: p.priceCents, vatRate: 22, categorySlug: p.category }));
}
