import { NextResponse } from 'next/server';
import { z } from 'zod';
import { serverEnv } from '@/config/env';
import { getDb } from '@/server/db/client';
import { apiHandler, readJson } from '@/server/http/api';
import { HttpError } from '@/server/http/http-error';
import { hitRateLimit } from '@/server/security/rate-limit';
import { assertSameOrigin, clientIpHash, demoSessionService, setSessionCookie } from '@/server/security/session';
import { SettingsService } from '@/server/services/settings-service';
import { parseInput } from '@/server/services/validation';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({ code: z.string().trim().min(4).max(64) }).strict();

/** Apre una nuova sessione demo isolata a partire dal codice d'accesso (es. quello consegnato al docente). */
export const POST = apiHandler(async (request: Request) => {
  await assertSameOrigin();
  const ipHash = await clientIpHash();
  const { rateLimits } = await new SettingsService(getDb()).getAll();
  const rl = await hitRateLimit(getDb(), `access_code:${ipHash}`, 15 * 60, rateLimits.accessCodeAttemptsPer15Min);
  if (!rl.allowed) {
    throw new HttpError(429, `Troppi tentativi. Riprova tra ${Math.ceil(rl.retryAfterSeconds / 60)} minuti.`, {
      retry_after_seconds: rl.retryAfterSeconds,
    });
  }
  const { code } = parseInput(bodySchema, await readJson(request));
  const service = demoSessionService();
  await service.ensureBootstrapCode(serverEnv().DEMO_BOOTSTRAP_CODE);
  const session = await service.createFromAccessCode(code, { ipHash });
  await setSessionCookie(session.token, session.expiresAt);
  return NextResponse.json({ ok: true, expires_at: session.expiresAt.toISOString() }, { status: 201 });
});
