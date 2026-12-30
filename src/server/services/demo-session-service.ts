/**
 * Sessioni demo: creazione con codice d'accesso, risoluzione dal cookie, ripristino e scadenza.
 *
 * Sicurezza:
 * - il codice d'accesso e il token di sessione non sono mai salvati in chiaro, ma come HMAC (funzione `hash` iniettata,
 *   così questo servizio non dipende dalle variabili d'ambiente);
 * - il conteggio delle sessioni per codice è aggiornato con un blocco di riga: niente superamento del limite in concorrenza;
 * - il ripristino tocca SOLO la sessione corrente (correzione C03) e non azzera budget né storico (C01).
 */
import { randomBytes } from 'node:crypto';
import { and, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import { DEMO_SESSION_TTL_DAYS, OPEN_ACCESS_MAX_ACTIVE_SESSIONS, TEST_SANDBOX_TTL_DAYS } from '@/config/defaults';
import type { Database, Tx } from '@/server/db/connection';
import { accessCodes, demoSessions, pendingConfirmations, users } from '@/server/db/schema';
import { deleteSessionBusinessData, insertSessionBaseline } from '@/server/db/seed/session-baseline';
import { AuditService } from './audit-service';
import type { SessionContext } from './context';
import { DomainError } from './errors';

export type HashFn = (value: string) => string;

const DAY = 86_400_000;
/**
 * Riga di `access_codes` usata dall'accesso libero: serve ad avere un budget AI proprio e a contare le sessioni.
 * L'hash è un segnaposto: `createFromAccessCode` confronta HMAC, quindi nessun codice digitato può corrispondere.
 */
const OPEN_ACCESS_HASH = '0'.repeat(64);
const GENERIC_CODE_ERROR = 'Codice demo non valido, scaduto o esaurito.';

export interface CreatedSession {
  token: string;
  sessionId: string;
  userId: string;
  expiresAt: Date;
}

export class DemoSessionService {
  constructor(
    private readonly db: Database,
    private readonly hash: HashFn,
  ) {}

  /**
   * Crea (se non esiste) il codice d'accesso iniziale indicato nella configurazione e disattiva i codici
   * precedenti con la stessa etichetta: cambiando DEMO_BOOTSTRAP_CODE il vecchio codice smette di funzionare
   * (rotazione, audit FASE 14). Le sessioni già aperte restano valide fino alla scadenza.
   */
  async ensureBootstrapCode(code: string | undefined, label = 'Codice docente') {
    if (!code) return;
    const codeHash = this.hash(code);
    await this.db.transaction(async (tx) => {
      await tx.insert(accessCodes).values({ label, codeHash, maxSessions: 50 }).onConflictDoNothing({
        target: accessCodes.codeHash,
      });
      await tx
        .update(accessCodes)
        .set({ isActive: false })
        .where(
          and(
            eq(accessCodes.label, label),
            eq(accessCodes.isActive, true),
            sql`${accessCodes.codeHash} <> ${codeHash}`,
          ),
        );
    });
  }

  /** Nuova sessione demo a partire da un codice d'accesso. */
  async createFromAccessCode(code: string, meta: { ipHash?: string | null } = {}): Promise<CreatedSession> {
    const created = await this.db.transaction(async (tx) => {
      const [ac] = await tx
        .select()
        .from(accessCodes)
        .where(eq(accessCodes.codeHash, this.hash(code.trim())))
        .for('update');
      const now = new Date();
      if (!ac || !ac.isActive || (ac.expiresAt && ac.expiresAt <= now) || ac.sessionsCreated >= ac.maxSessions) {
        return null;
      }
      await tx
        .update(accessCodes)
        .set({ sessionsCreated: ac.sessionsCreated + 1 })
        .where(eq(accessCodes.id, ac.id));
      return this.insertOperatorSession(tx, ac, meta);
    });
    if (!created) {
      // Il tentativo fallito viene registrato FUORI dalla transazione (che non ha scritto nulla).
      await new AuditService(this.db).record({
        actorType: 'user',
        action: 'session.denied',
        ipHash: meta.ipHash ?? null,
        metadata: { reason: 'invalid_code' },
      });
      // Messaggio generico: non si rivela se il codice esiste, è scaduto o è esaurito.
      throw new DomainError('FORBIDDEN', GENERIC_CODE_ERROR);
    }
    return created;
  }

  /**
   * Nuova sessione demo senza codice (DEMO_OPEN_ACCESS). Il limite è sulle sessioni ATTIVE, non sul totale:
   * quando le vecchie scadono si torna a entrare. Il blocco di riga evita di superarlo in concorrenza.
   */
  async createOpenAccess(
    meta: { ipHash?: string | null } = {},
    maxActive = OPEN_ACCESS_MAX_ACTIVE_SESSIONS,
  ): Promise<CreatedSession> {
    return this.db.transaction(async (tx) => {
      await tx
        .insert(accessCodes)
        .values({ label: 'Accesso libero', codeHash: OPEN_ACCESS_HASH, maxSessions: 1_000_000 })
        .onConflictDoNothing({ target: accessCodes.codeHash });
      const [ac] = await tx.select().from(accessCodes).where(eq(accessCodes.codeHash, OPEN_ACCESS_HASH)).for('update');
      const active = await tx.$count(
        demoSessions,
        and(
          eq(demoSessions.accessCodeId, ac!.id),
          eq(demoSessions.status, 'active'),
          gt(demoSessions.expiresAt, new Date()),
        ),
      );
      if (!ac!.isActive || active >= maxActive) {
        throw new DomainError('RATE_LIMITED', 'La demo ha troppe sessioni aperte: riprova più tardi.');
      }
      await tx
        .update(accessCodes)
        .set({ sessionsCreated: ac!.sessionsCreated + 1 })
        .where(eq(accessCodes.id, ac!.id));
      return this.insertOperatorSession(tx, ac!, meta);
    });
  }

  /** Utente operatore, sessione isolata e riga di audit: parte comune ai due modi di entrare. */
  private async insertOperatorSession(
    tx: Tx,
    ac: { id: string; label: string; sessionsCreated: number },
    meta: { ipHash?: string | null },
  ): Promise<CreatedSession> {
    const [user] = await tx
      .insert(users)
      .values({ role: 'operator', displayName: `Operatore demo #${ac.sessionsCreated + 1}` })
      .returning({ id: users.id });
    const session = await this.insertSession(tx, {
      userId: user!.id,
      accessCodeId: ac.id,
      kind: 'demo',
      ttlDays: DEMO_SESSION_TTL_DAYS,
    });
    await new AuditService(tx).record({
      actorType: 'user',
      actorUserId: user!.id,
      sessionId: session.sessionId,
      action: 'session.created',
      entityType: 'demo_session',
      entityId: session.sessionId,
      metadata: { access_code: ac.label },
      ipHash: meta.ipHash ?? null,
    });
    return session;
  }

  /** Sessione per un utente già identificato (amministratore, CLI, sandbox dei test). */
  async createForUser(userId: string, kind: 'demo' | 'cli' | 'test_sandbox'): Promise<CreatedSession> {
    return this.db.transaction((tx) =>
      this.insertSession(tx, {
        userId,
        accessCodeId: null,
        kind,
        ttlDays: kind === 'test_sandbox' ? TEST_SANDBOX_TTL_DAYS : DEMO_SESSION_TTL_DAYS,
      }),
    );
  }

  private async insertSession(
    tx: Tx,
    p: { userId: string; accessCodeId: string | null; kind: 'demo' | 'cli' | 'test_sandbox'; ttlDays: number },
  ): Promise<CreatedSession> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + p.ttlDays * DAY);
    const [s] = await tx
      .insert(demoSessions)
      .values({ userId: p.userId, accessCodeId: p.accessCodeId, kind: p.kind, tokenHash: this.hash(token), expiresAt })
      .returning({ id: demoSessions.id });
    await insertSessionBaseline(tx, s!.id);
    return { token, sessionId: s!.id, userId: p.userId, expiresAt };
  }

  /** Dal token del cookie al contesto di sessione. Restituisce null se assente, scaduta o revocata. */
  async resolve(token: string | undefined | null): Promise<SessionContext | null> {
    if (!token || token.length < 20 || token.length > 200) return null;
    const [row] = await this.db
      .select({
        sessionId: demoSessions.id,
        userId: demoSessions.userId,
        kind: demoSessions.kind,
        accessCodeId: demoSessions.accessCodeId,
        status: demoSessions.status,
        expiresAt: demoSessions.expiresAt,
        lastSeenAt: demoSessions.lastSeenAt,
        role: users.role,
      })
      .from(demoSessions)
      .innerJoin(users, eq(users.id, demoSessions.userId))
      .where(eq(demoSessions.tokenHash, this.hash(token)))
      .limit(1);
    if (!row || row.status !== 'active' || row.expiresAt <= new Date()) return null;
    if (Date.now() - row.lastSeenAt.getTime() > 5 * 60_000) {
      await this.db.update(demoSessions).set({ lastSeenAt: new Date() }).where(eq(demoSessions.id, row.sessionId));
    }
    return {
      sessionId: row.sessionId,
      userId: row.userId,
      role: row.role,
      kind: row.kind,
      accessCodeId: row.accessCodeId,
    };
  }

  /** Ripristina i dati iniziali della SOLA sessione indicata. */
  async reset(ctx: SessionContext) {
    return this.db.transaction(async (tx) => {
      // Blocco della sessione: due ripristini contemporanei della stessa sessione vengono serializzati.
      await tx
        .select({ id: demoSessions.id })
        .from(demoSessions)
        .where(eq(demoSessions.id, ctx.sessionId))
        .for('update');
      const invalidated = await tx
        .update(pendingConfirmations)
        .set({ status: 'invalidated', invalidatedReason: 'Demo ripristinata' })
        .where(
          and(
            eq(pendingConfirmations.sessionId, ctx.sessionId),
            inArray(pendingConfirmations.status, ['pending', 'approved']),
          ),
        )
        .returning({ id: pendingConfirmations.id });
      await deleteSessionBusinessData(tx, ctx.sessionId);
      const counts = await insertSessionBaseline(tx, ctx.sessionId);
      await tx
        .update(demoSessions)
        .set({
          nextOrderSeq: 1001,
          dataVersion: sql`${demoSessions.dataVersion} + 1`,
          resetCount: sql`${demoSessions.resetCount} + 1`,
        })
        .where(eq(demoSessions.id, ctx.sessionId));
      await new AuditService(tx).record({
        actorType: ctx.role === 'admin' ? 'admin' : 'user',
        actorUserId: ctx.userId,
        sessionId: ctx.sessionId,
        action: 'session.reset',
        entityType: 'demo_session',
        entityId: ctx.sessionId,
        metadata: { ...counts, invalidated_confirmations: invalidated.length },
      });
      return { ...counts, invalidatedConfirmations: invalidated.length };
    });
  }

  async revoke(sessionId: string) {
    await this.db.update(demoSessions).set({ status: 'revoked' }).where(eq(demoSessions.id, sessionId));
  }

  /**
   * Pulizia (cron giornaliero): elimina le sessioni scadute e i loro utenti operatori.
   * Ledger dei consumi, contatori di budget, audit e storico dei test NON vengono toccati (C01).
   */
  async purgeExpired(now = new Date()) {
    return this.db.transaction(async (tx) => {
      const expired = await tx
        .select({ id: demoSessions.id, userId: demoSessions.userId, role: users.role })
        .from(demoSessions)
        .innerJoin(users, eq(users.id, demoSessions.userId))
        .where(lt(demoSessions.expiresAt, now));
      const operatorUsers = expired.filter((e) => e.role === 'operator').map((e) => e.userId);
      const adminSessions = expired.filter((e) => e.role === 'admin').map((e) => e.id);
      if (operatorUsers.length) await tx.delete(users).where(inArray(users.id, operatorUsers));
      if (adminSessions.length) await tx.delete(demoSessions).where(inArray(demoSessions.id, adminSessions));
      return { purgedSessions: expired.length };
    });
  }
}
