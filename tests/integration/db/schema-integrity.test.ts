/**
 * Test di integrazione del database su PostgreSQL 18 REALE (database aba_test).
 * Verificano le regole che il database stesso deve garantire, anche se il codice applicativo avesse un bug:
 * correzioni C01 (ledger indipendente), C03 (nessun riferimento tra sessioni), C04 (versioni), vincoli di dominio.
 */
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DatabaseHandle } from '../../../src/server/db/connection';
import {
  agentConversations,
  agentRuns,
  aiUsageLedger,
  auditLogs,
  customers,
  demoSessions,
  inventory,
  inventoryMovements,
  orderItems,
  orders,
  pendingConfirmations,
  products,
  users,
} from '../../../src/server/db/schema';
import { deleteSessionBusinessData, insertSessionBaseline } from '../../../src/server/db/seed/session-baseline';
import { createTestSession, pgErrorCode, testDb } from '../helpers';

let h: DatabaseHandle;
beforeAll(() => {
  h = testDb();
});
afterAll(async () => {
  await h.pool.end();
});

const one = async <T>(p: Promise<T[]>): Promise<T> => {
  const rows = await p;
  if (!rows[0]) throw new Error('nessuna riga');
  return rows[0];
};

describe('schema e migrazioni', () => {
  it('crea 26 tabelle e le estensioni richieste', async () => {
    const { rows } = await h.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'",
    );
    expect(rows[0]?.n).toBe(26);
    const ext = await h.pool.query<{ extname: string }>('SELECT extname FROM pg_extension ORDER BY extname');
    expect(ext.rows.map((r) => r.extname)).toEqual(expect.arrayContaining(['citext', 'pg_trgm', 'pgcrypto']));
  });
});

describe('dati iniziali di una sessione', () => {
  it('inserisce giacenze, 240 ordini, righe e movimenti coerenti tra loro', async () => {
    const s = await createTestSession(h);
    expect(s.counts).toMatchObject({ inventory: 60, orders: 240 });
    // La giacenza di ogni prodotto coincide con l'ultimo movimento registrato.
    const { rows } = await h.pool.query<{ mismatches: number }>(
      `SELECT count(*)::int AS mismatches FROM inventory i
       WHERE i.session_id = $1 AND i.quantity_on_hand <> (
         SELECT coalesce(sum(m.quantity_delta), 0) FROM inventory_movements m
         WHERE m.session_id = i.session_id AND m.product_id = i.product_id)`,
      [s.sessionId],
    );
    expect(rows[0]?.mismatches).toBe(0);
    // Ogni ordine ha un subtotale pari alla somma delle sue righe.
    const tot = await h.pool.query<{ bad: number }>(
      `SELECT count(*)::int AS bad FROM orders o WHERE o.session_id = $1 AND o.subtotal <> (
         SELECT sum(line_total) FROM order_items it WHERE it.order_id = o.id)`,
      [s.sessionId],
    );
    expect(tot.rows[0]?.bad).toBe(0);
    const mon = await h.pool.query<{ q: number }>(
      `SELECT i.quantity_on_hand AS q FROM inventory i JOIN products p ON p.id = i.product_id WHERE i.session_id = $1 AND p.sku = 'MON-0001'`,
      [s.sessionId],
    );
    expect(mon.rows[0]?.q).toBe(40);
  });
});

describe('C03 — nessun riferimento tra sessioni diverse (FK composte)', () => {
  it("rifiuta una riga d'ordine della sessione B collegata a un ordine della sessione A", async () => {
    const a = await createTestSession(h);
    const b = await createTestSession(h, { withBaseline: false });
    const orderA = await one(h.db.select().from(orders).where(eq(orders.sessionId, a.sessionId)).limit(1));
    const product = await one(h.db.select().from(products).limit(1));
    const code = await pgErrorCode(
      h.db.insert(orderItems).values({
        sessionId: b.sessionId,
        orderId: orderA.id,
        productId: product.id,
        quantity: 1,
        unitPrice: product.unitPrice,
        vatRate: '22.00',
        lineTotal: product.unitPrice,
      }),
    );
    expect(code).toBe('23503'); // foreign_key_violation
  });

  it('rifiuta un movimento di magazzino della sessione B che punta a un ordine di A', async () => {
    const a = await createTestSession(h);
    const b = await createTestSession(h);
    const orderA = await one(h.db.select().from(orders).where(eq(orders.sessionId, a.sessionId)).limit(1));
    const invB = await one(h.db.select().from(inventory).where(eq(inventory.sessionId, b.sessionId)).limit(1));
    const code = await pgErrorCode(
      h.db.insert(inventoryMovements).values({
        sessionId: b.sessionId,
        productId: invB.productId,
        movementType: 'correction',
        quantityDelta: 1,
        quantityAfter: invB.quantityOnHand + 1,
        orderId: orderA.id,
        actorType: 'system',
      }),
    );
    expect(code).toBe('23503');
  });

  it('rifiuta un run nella sessione B che usa una conversazione o un utente della sessione A', async () => {
    const a = await createTestSession(h, { withBaseline: false });
    const b = await createTestSession(h, { withBaseline: false });
    const conv = await one(
      h.db.insert(agentConversations).values({ sessionId: a.sessionId, userId: a.userId, title: 'A' }).returning(),
    );
    const base = {
      trigger: 'chat' as const,
      clientRequestId: crypto.randomUUID(),
      provider: 'mock' as const,
      modelId: 'mock-scripted',
      promptVersion: 'v1',
      limits: {},
    };
    expect(
      await pgErrorCode(
        h.db.insert(agentRuns).values({ ...base, sessionId: b.sessionId, conversationId: conv.id, userId: b.userId }),
      ),
    ).toBe('23503');
    expect(
      await pgErrorCode(
        h.db.insert(agentConversations).values({ sessionId: b.sessionId, userId: a.userId, title: 'utente di A in B' }),
      ),
    ).toBe('23503');
  });
});

describe('C01 — lo storico dei consumi AI è indipendente dalle sessioni', () => {
  it('cancellare la sessione non cancella il ledger; il ledger non si può modificare né cancellare', async () => {
    const s = await createTestSession(h, { withBaseline: false });
    const row = await one(
      h.db
        .insert(aiUsageLedger)
        .values({
          provider: 'anthropic',
          modelId: 'claude-haiku-5-5',
          sessionId: s.sessionId,
          sessionKind: 'test_sandbox',
          callStatus: 'success',
          inputTokens: 1200,
          outputTokens: 80,
          usageSource: 'reported',
          estimatedCostUsd: '0.000160',
        })
        .returning(),
    );
    await h.db.delete(users).where(eq(users.id, s.userId)); // cascata: utente → sessione → dati di sessione
    expect(await h.db.select().from(demoSessions).where(eq(demoSessions.id, s.sessionId))).toHaveLength(0);
    const still = await h.db.select().from(aiUsageLedger).where(eq(aiUsageLedger.id, row.id));
    expect(still).toHaveLength(1);
    expect(still[0]?.sessionId).toBe(s.sessionId);
    expect(
      await pgErrorCode(h.db.update(aiUsageLedger).set({ outputTokens: 1 }).where(eq(aiUsageLedger.id, row.id))),
    ).toBe('42501');
    expect(await pgErrorCode(h.db.delete(aiUsageLedger).where(eq(aiUsageLedger.id, row.id)))).toBe('42501');
  });
});

describe('C04 — versioni di riga per invalidare le anteprime', () => {
  it('ogni modifica effettiva incrementa version; un UPDATE senza cambiamenti no', async () => {
    const s = await createTestSession(h);
    const inv = await one(h.db.select().from(inventory).where(eq(inventory.sessionId, s.sessionId)).limit(1));
    const where = and(eq(inventory.sessionId, s.sessionId), eq(inventory.productId, inv.productId));
    const after1 = await one(
      h.db
        .update(inventory)
        .set({ quantityOnHand: inv.quantityOnHand + 1 })
        .where(where)
        .returning(),
    );
    expect(after1.version).toBe(inv.version + 1);
    const after2 = await one(
      h.db.update(inventory).set({ quantityOnHand: after1.quantityOnHand }).where(where).returning(),
    );
    expect(after2.version).toBe(after1.version);
  });
});

describe('vincoli di dominio', () => {
  it('rifiuta email reali, SKU malformati, giacenze negative e totali incoerenti', async () => {
    expect(
      await pgErrorCode(
        h.db.insert(customers).values({
          customerCode: 'CUS-99999',
          customerType: 'consumer',
          firstName: 'X',
          lastName: 'Y',
          email: 'persona@gmail.com',
          city: 'Roma',
          province: 'RM',
          region: 'Lazio',
        }),
      ),
    ).toBe('23514'); // check_violation
    const s = await createTestSession(h);
    const inv = await one(h.db.select().from(inventory).where(eq(inventory.sessionId, s.sessionId)).limit(1));
    expect(
      await pgErrorCode(
        h.db
          .update(inventory)
          .set({ quantityOnHand: -1 })
          .where(and(eq(inventory.sessionId, s.sessionId), eq(inventory.productId, inv.productId))),
      ),
    ).toBe('23514');
    const o = await one(h.db.select().from(orders).where(eq(orders.sessionId, s.sessionId)).limit(1));
    expect(await pgErrorCode(h.db.update(orders).set({ total: '1.00' }).where(eq(orders.id, o.id)))).toBe('23514');
    expect(await pgErrorCode(h.pool.query("UPDATE products SET sku = 'monitor1' WHERE sku = 'MON-0002'"))).toBe(
      '23514',
    );
  });

  it('consente una sola conferma aperta per run', async () => {
    const s = await createTestSession(h, { withBaseline: false });
    const conv = await one(
      h.db.insert(agentConversations).values({ sessionId: s.sessionId, userId: s.userId, title: 't' }).returning(),
    );
    const run = await one(
      h.db
        .insert(agentRuns)
        .values({
          sessionId: s.sessionId,
          conversationId: conv.id,
          userId: s.userId,
          trigger: 'chat',
          clientRequestId: crypto.randomUUID(),
          provider: 'mock',
          modelId: 'mock-scripted',
          promptVersion: 'v1',
          limits: {},
        })
        .returning(),
    );
    const conf = {
      sessionId: s.sessionId,
      userId: s.userId,
      runId: run.id,
      toolName: 'update_stock',
      arguments: {},
      argumentsHash: 'a'.repeat(64),
      preview: {},
      previewSnapshot: {},
      previewFingerprint: 'b'.repeat(64),
      expiresAt: new Date(Date.now() + 600_000),
    };
    await h.db.insert(pendingConfirmations).values(conf);
    expect(await pgErrorCode(h.db.insert(pendingConfirmations).values(conf))).toBe('23505'); // unique_violation
  });
});

describe('audit solo-aggiunta', () => {
  it('blocca UPDATE e DELETE; la cancellazione è consentita solo al job di conservazione su righe vecchie', async () => {
    const recent = await one(h.db.insert(auditLogs).values({ actorType: 'system', action: 'test.recent' }).returning());
    expect(await pgErrorCode(h.db.update(auditLogs).set({ action: 'x' }).where(eq(auditLogs.id, recent.id)))).toBe(
      '42501',
    );
    expect(await pgErrorCode(h.db.delete(auditLogs).where(eq(auditLogs.id, recent.id)))).toBe('42501');
    const old = await one(
      h.db
        .insert(auditLogs)
        .values({ actorType: 'system', action: 'test.old', occurredAt: new Date(Date.now() - 100 * 86_400_000) })
        .returning(),
    );
    await h.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('aba.allow_audit_purge', 'on', true)`);
      await tx.delete(auditLogs).where(eq(auditLogs.id, old.id));
    });
    expect(await h.db.select().from(auditLogs).where(eq(auditLogs.id, old.id))).toHaveLength(0);
  });

  it("consente solo l'anonimizzazione dovuta alla cancellazione dell'utente (FK ON DELETE SET NULL)", async () => {
    const s = await createTestSession(h, { withBaseline: false });
    const row = await one(
      h.db.insert(auditLogs).values({ actorType: 'user', actorUserId: s.userId, action: 'test.anon' }).returning(),
    );
    await h.db.delete(users).where(eq(users.id, s.userId));
    const [after] = await h.db.select().from(auditLogs).where(eq(auditLogs.id, row.id));
    expect(after).toMatchObject({ action: 'test.anon', actorUserId: null });
    // Una modifica che cambia anche altri campi resta vietata.
    expect(await pgErrorCode(h.db.update(auditLogs).set({ action: 'manomesso' }).where(eq(auditLogs.id, row.id)))).toBe(
      '42501',
    );
  });
});

describe('ripristino della demo', () => {
  it('ricarica i dati iniziali della sessione A senza toccare la sessione B', async () => {
    const a = await createTestSession(h);
    const b = await createTestSession(h);
    // Modifico entrambe le sessioni.
    await h.pool.query(
      `UPDATE orders SET status = 'cancelled', cancelled_at = now() WHERE session_id = ANY($1) AND order_number = 'ORD-2026-00238'`,
      [[a.sessionId, b.sessionId]],
    );
    await h.db.transaction(async (tx) => {
      await deleteSessionBusinessData(tx, a.sessionId);
      await insertSessionBaseline(tx, a.sessionId);
    });
    const status = async (sessionId: string) =>
      (
        await one(
          h.db
            .select({ s: orders.status })
            .from(orders)
            .where(and(eq(orders.sessionId, sessionId), eq(orders.orderNumber, 'ORD-2026-00238'))),
        )
      ).s;
    expect(await status(a.sessionId)).toBe('confirmed'); // ripristinato
    expect(await status(b.sessionId)).toBe('cancelled'); // intatto
  });
});
