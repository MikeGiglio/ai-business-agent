import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DatabaseHandle } from '../../../src/server/db/connection';
import { accessCodes, aiUsageLedger, demoSessions, orders } from '../../../src/server/db/schema';
import { hitRateLimit } from '../../../src/server/security/rate-limit';
import { DemoSessionService } from '../../../src/server/services/demo-session-service';
import { DomainError } from '../../../src/server/services/errors';
import { testDb } from '../helpers';

let h: DatabaseHandle;
const hash = (v: string) => createHmac('sha256', 'pepper-di-test-lungo-almeno-32-caratteri').update(v).digest('hex');
let svc: DemoSessionService;
beforeAll(() => {
  h = testDb();
  svc = new DemoSessionService(h.db, hash);
});
afterAll(async () => {
  await h.pool.end();
});

describe('sessioni demo', () => {
  it("codice valido → sessione con dati iniziali; il token risolve il contesto; nel DB c'è solo l'hash", async () => {
    const code = `DOC-${crypto.randomUUID().slice(0, 8)}`;
    await svc.ensureBootstrapCode(code);
    await svc.ensureBootstrapCode(code); // idempotente
    const s = await svc.createFromAccessCode(code);
    const ctx = await svc.resolve(s.token);
    expect(ctx).toMatchObject({ sessionId: s.sessionId, role: 'operator', kind: 'demo' });
    const [row] = await h.db.select().from(demoSessions).where(eq(demoSessions.id, s.sessionId));
    expect(row?.tokenHash).toBe(hash(s.token));
    expect(row?.tokenHash).not.toContain(s.token);
    const [n] = await h.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.sessionId, s.sessionId));
    expect(n?.n).toBe(240);
  });

  it('cambiando il codice iniziale il vecchio smette di funzionare; una sessione revocata non vale più (audit FASE 14)', async () => {
    const label = `Rotazione ${crypto.randomUUID().slice(0, 8)}`;
    const oldCode = `OLD-${crypto.randomUUID().slice(0, 8)}`;
    const newCode = `NEW-${crypto.randomUUID().slice(0, 8)}`;
    await svc.ensureBootstrapCode(oldCode, label);
    const s = await svc.createFromAccessCode(oldCode);
    await svc.ensureBootstrapCode(newCode, label);
    await expect(svc.createFromAccessCode(oldCode)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(svc.createFromAccessCode(newCode)).resolves.toMatchObject({ sessionId: expect.any(String) });
    // La sessione aperta con il vecchio codice resta valida fino alla revoca (uscita) o alla scadenza.
    expect(await svc.resolve(s.token)).not.toBeNull();
    await svc.revoke(s.sessionId);
    expect(await svc.resolve(s.token)).toBeNull();
  });

  it('codice errato o esaurito → errore generico (non rivela il motivo)', async () => {
    await expect(svc.createFromAccessCode('codice-inesistente')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const code = `LIM-${crypto.randomUUID().slice(0, 8)}`;
    await h.db.insert(accessCodes).values({ label: 'limite 1', codeHash: hash(code), maxSessions: 1 });
    await svc.createFromAccessCode(code);
    const e = await svc.createFromAccessCode(code).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).message).toBe('Codice demo non valido, scaduto o esaurito.');
  });

  it('accesso libero: sessioni operatore isolate, con un limite sulle sessioni attive', async () => {
    const a = await svc.createOpenAccess();
    const b = await svc.createOpenAccess();
    expect(a.sessionId).not.toBe(b.sessionId);
    const ctx = await svc.resolve(a.token);
    expect(ctx).toMatchObject({ role: 'operator', kind: 'demo' });
    const active = await h.db.$count(
      demoSessions,
      and(eq(demoSessions.accessCodeId, ctx!.accessCodeId!), eq(demoSessions.status, 'active')),
    );
    await expect(svc.createOpenAccess({}, active)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await svc.revoke(b.sessionId); // si libera un posto
    const c = await svc.createOpenAccess({}, active);
    for (const s of [a, c]) await svc.revoke(s.sessionId);
  });

  it('token assente, malformato o di sessione scaduta → nessun contesto', async () => {
    expect(await svc.resolve(undefined)).toBeNull();
    expect(await svc.resolve('corto')).toBeNull();
    const code = `EXP-${crypto.randomUUID().slice(0, 8)}`;
    await svc.ensureBootstrapCode(code);
    const s = await svc.createFromAccessCode(code);
    await h.db
      .update(demoSessions)
      .set({ createdAt: new Date(Date.now() - 10 * 86_400_000), expiresAt: new Date(Date.now() - 1000) })
      .where(eq(demoSessions.id, s.sessionId));
    expect(await svc.resolve(s.token)).toBeNull();
  });

  it('la pulizia elimina le sessioni scadute ma NON lo storico dei consumi (C01)', async () => {
    const code = `PUR-${crypto.randomUUID().slice(0, 8)}`;
    await svc.ensureBootstrapCode(code);
    const s = await svc.createFromAccessCode(code);
    await h.db.insert(aiUsageLedger).values({
      provider: 'mock',
      modelId: 'mock-scripted',
      sessionId: s.sessionId,
      callStatus: 'success',
      usageSource: 'reported',
      inputTokens: 10,
      outputTokens: 5,
      estimatedCostUsd: '0',
    });
    await h.db
      .update(demoSessions)
      .set({ createdAt: new Date(Date.now() - 10 * 86_400_000), expiresAt: new Date(Date.now() - 1000) })
      .where(eq(demoSessions.id, s.sessionId));
    const r = await svc.purgeExpired();
    expect(r.purgedSessions).toBeGreaterThanOrEqual(1);
    expect(await h.db.select().from(demoSessions).where(eq(demoSessions.id, s.sessionId))).toHaveLength(0);
    expect(await h.db.select().from(aiUsageLedger).where(eq(aiUsageLedger.sessionId, s.sessionId))).toHaveLength(1);
  });

  it('il ripristino ricarica la propria sessione, invalida le conferme aperte e non tocca le altre', async () => {
    const code = `RST-${crypto.randomUUID().slice(0, 8)}`;
    await svc.ensureBootstrapCode(code);
    const a = await svc.createFromAccessCode(code);
    const b = await svc.createFromAccessCode(code);
    const ctxA = (await svc.resolve(a.token))!;
    await h.pool
      .query(`DELETE FROM orders WHERE session_id = ANY($1) AND order_number = 'ORD-2026-00240'`, [
        [a.sessionId, b.sessionId],
      ])
      .catch(() => undefined);
    await h.pool.query(`UPDATE orders SET notes = 'modificato' WHERE session_id = ANY($1)`, [
      [a.sessionId, b.sessionId],
    ]);
    const res = await svc.reset(ctxA);
    expect(res.orders).toBe(240);
    const notes = async (sid: string) =>
      (
        await h.pool.query<{ n: number }>(
          `SELECT count(*)::int n FROM orders WHERE session_id = $1 AND notes = 'modificato'`,
          [sid],
        )
      ).rows[0]!.n;
    expect(await notes(a.sessionId)).toBe(0);
    expect(await notes(b.sessionId)).toBe(240);
    const [sa] = await h.db.select().from(demoSessions).where(eq(demoSessions.id, a.sessionId));
    expect(sa).toMatchObject({ resetCount: 1, dataVersion: 2, nextOrderSeq: 1001 });
  });
});

describe('rate limiting', () => {
  it('consente N richieste nella finestra e blocca la successiva', async () => {
    const key = `test:${crypto.randomUUID()}`;
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await hitRateLimit(h.db, key, 900, 5));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, true, true, false]);
    expect(results[5]!.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('è corretto anche con richieste simultanee', async () => {
    const key = `test:${crypto.randomUUID()}`;
    const results = await Promise.all(Array.from({ length: 10 }, () => hitRateLimit(h.db, key, 900, 5)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });
});
