import { NextResponse } from 'next/server';
import { getDb } from '@/server/db/client';
import { apiHandler } from '@/server/http/api';
import { HttpError } from '@/server/http/http-error';
import { type IdRouteContext, uuidParam } from '@/server/http/params';
import { LogService } from '@/server/logs/log-service';
import { requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/**
 * Esportazione JSON di un'esecuzione (evidenze dell'elaborato, requisito R25 e correzione C09):
 * dati del run, passi, chiamate MCP, consumi, conferme e trascritto. Solo per la sessione proprietaria.
 */
export const GET = apiHandler(async (_request: Request, context: IdRouteContext) => {
  const ctx = await requireSession();
  const id = uuidParam((await context.params).id, 'Esecuzione');
  const data = await new LogService(getDb()).exportRun(ctx, id);
  if (!data) throw new HttpError(404, 'Esecuzione non trovata in questa sessione.');
  const day = data.run.startedAt.slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="run-${day}-${id.slice(0, 8)}.json"`,
      'Cache-Control': 'no-store',
    },
  });
});
