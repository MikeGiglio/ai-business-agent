import { NextResponse } from 'next/server';
import { getDb } from '@/server/db/client';
import { apiHandler } from '@/server/http/api';
import { HttpError } from '@/server/http/http-error';
import { type IdRouteContext, uuidParam } from '@/server/http/params';
import { requireSession } from '@/server/security/session';
import { TestCenterService } from '@/server/testing/test-center-service';

export const dynamic = 'force-dynamic';

/** Esito e copia del log di un'esecuzione del Test Center, come file JSON (evidenza per l'elaborato). */
export const GET = apiHandler(async (_request: Request, context: IdRouteContext) => {
  await requireSession();
  const id = uuidParam((await context.params).id, 'Esecuzione');
  const row = await new TestCenterService(getDb()).logSnapshot(id);
  if (!row) throw new HttpError(404, 'Esecuzione non trovata.');
  const body = {
    format: 'ai-business-agent/test-execution@1',
    notice: 'Esecuzione reale in una sandbox con dati sintetici (NovaDesk S.r.l. è fittizia). Costi stimati.',
    ...row,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt.toISOString(),
  };
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="test-${row.scenarioId}-${row.modelId.replace(/[^a-z0-9.-]+/gi, '-')}-${id.slice(0, 8)}.json"`,
      'Cache-Control': 'no-store',
    },
  });
});
