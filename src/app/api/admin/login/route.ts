import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/server/db/client';
import { apiHandler, readJson } from '@/server/http/api';
import { HttpError } from '@/server/http/http-error';
import { authenticateAdmin } from '@/server/security/admin-auth';
import { hitRateLimit } from '@/server/security/rate-limit';
import { assertSameOrigin, clientIpHash, demoSessionService, setSessionCookie } from '@/server/security/session';
import { AuditService } from '@/server/services/audit-service';
import { parseInput } from '@/server/services/validation';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({ email: z.email().max(160), password: z.string().min(1).max(200) }).strict();

/** Accesso dell'amministratore: crea una sessione con ruolo admin (anche l'admin ha una propria sandbox di dati). */
export const POST = apiHandler(async (request: Request) => {
  await assertSameOrigin();
  const ipHash = await clientIpHash();
  const rl = await hitRateLimit(getDb(), `admin_login:${ipHash}`, 15 * 60, 5);
  if (!rl.allowed) throw new HttpError(429, 'Troppi tentativi di accesso. Riprova più tardi.');
  const { email, password } = parseInput(bodySchema, await readJson(request));
  const adminId = await authenticateAdmin(email, password);
  const audit = new AuditService(getDb());
  if (!adminId) {
    await audit.record({ actorType: 'admin', action: 'admin.login_failed', ipHash });
    throw new HttpError(401, 'Credenziali non valide.');
  }
  const session = await demoSessionService().createForUser(adminId, 'demo');
  await audit.record({
    actorType: 'admin',
    actorUserId: adminId,
    sessionId: session.sessionId,
    action: 'admin.login',
    ipHash,
  });
  await setSessionCookie(session.token, session.expiresAt);
  return NextResponse.json({ ok: true, role: 'admin' });
});
