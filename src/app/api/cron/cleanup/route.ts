import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { serverEnv } from '@/config/env';
import { getDb } from '@/server/db/client';
import { apiHandler } from '@/server/http/api';
import { HttpError } from '@/server/http/http-error';
import { logger } from '@/server/logging/logger';
import { purgeRateLimits } from '@/server/security/rate-limit';
import { demoSessionService } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/**
 * Pulizia giornaliera (Vercel Cron), protetta da `Authorization: Bearer <CRON_SECRET>`.
 * Elimina sessioni scadute e contatori vecchi; ledger, budget, audit e storico dei test restano (C01).
 * Nelle fasi successive aggiungerà: conferme scadute, run interrotti, prenotazioni di budget scadute.
 */
export const GET = apiHandler(async (request: Request) => {
  const secret = serverEnv().CRON_SECRET;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret ?? ''}`);
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new HttpError(401, 'Non autorizzato.');
  }
  const sessions = await demoSessionService().purgeExpired();
  await purgeRateLimits(getDb());
  logger.info('Pulizia giornaliera completata', sessions);
  return NextResponse.json({ ok: true, ...sessions });
});
