import { NextResponse } from 'next/server';
import { serverEnv } from '@/config/env';
import { agentApi } from '@/server/agent-api/runtime';
import { getDb } from '@/server/db/client';
import { apiHandler } from '@/server/http/api';
import { HttpError } from '@/server/http/http-error';
import { logger } from '@/server/logging/logger';
import { bearerMatches } from '@/server/security/crypto';
import { purgeRateLimits } from '@/server/security/rate-limit';
import { AuditService } from '@/server/services/audit-service';
import { demoSessionService } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/**
 * Pulizia giornaliera (Vercel Cron), protetta da `Authorization: Bearer <CRON_SECRET>`.
 * Elimina sessioni scadute e contatori vecchi; ledger, budget, audit e storico dei test restano (C01).
 * Dalla FASE 08: prenotazioni di budget scadute, run interrotti (lease scaduto), run in attesa di conferme scadute.
 * Dalla FASE 10: righe di audit oltre i 90 giorni.
 */
export const GET = apiHandler(async (request: Request) => {
  if (!bearerMatches(request.headers.get('authorization'), serverEnv().CRON_SECRET)) {
    throw new HttpError(401, 'Non autorizzato.');
  }
  // Prima i run (che possono riferirsi a sessioni in scadenza), poi le sessioni scadute.
  const agent = await agentApi().maintenance();
  const sessions = await demoSessionService().purgeExpired();
  await purgeRateLimits(getDb());
  // Audit: conservazione di 90 giorni (il ledger dei consumi invece non si cancella mai, C01).
  const purgedAudit = await AuditService.purgeExpired(getDb());
  logger.info('Pulizia giornaliera completata', { ...agent, ...sessions, purgedAudit });
  return NextResponse.json({ ok: true, agent, ...sessions, purgedAudit });
});
