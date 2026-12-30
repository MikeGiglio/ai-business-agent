import { NextResponse } from 'next/server';
import { z } from 'zod';
import { OPEN_ACCESS_DAILY_SESSIONS_PER_IP } from '@/config/defaults';
import { serverEnv } from '@/config/env';
import { getDb } from '@/server/db/client';
import { apiHandler, readJson } from '@/server/http/api';
import { HttpError } from '@/server/http/http-error';
import { hitRateLimit } from '@/server/security/rate-limit';
import { assertSameOrigin, clientIpHash, demoSessionService, setSessionCookie } from '@/server/security/session';
import type { CreatedSession } from '@/server/services/demo-session-service';
import { SettingsService } from '@/server/services/settings-service';
import { parseInput } from '@/server/services/validation';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({ code: z.string().trim().min(4).max(64).optional() }).strict();

/** Apre una nuova sessione demo isolata: senza codice se DEMO_OPEN_ACCESS è attivo, altrimenti con il codice demo. */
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
  const env = serverEnv();
  let session: CreatedSession;
  if (code) {
    await service.ensureBootstrapCode(env.DEMO_BOOTSTRAP_CODE);
    session = await service.createFromAccessCode(code, { ipHash });
  } else {
    if (!env.DEMO_OPEN_ACCESS) throw new HttpError(403, 'Per entrare serve il codice demo.');
    const daily = await hitRateLimit(getDb(), `open_access:${ipHash}`, 24 * 3600, OPEN_ACCESS_DAILY_SESSIONS_PER_IP);
    if (!daily.allowed) {
      throw new HttpError(429, 'Troppe sessioni aperte oggi da questo indirizzo. Riprova domani.', {
        retry_after_seconds: daily.retryAfterSeconds,
      });
    }
    session = await service.createOpenAccess({ ipHash });
  }
  await setSessionCookie(session.token, session.expiresAt);
  return NextResponse.json({ ok: true, expires_at: session.expiresAt.toISOString() }, { status: 201 });
});
