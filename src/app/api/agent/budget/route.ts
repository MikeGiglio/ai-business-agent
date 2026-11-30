import { NextResponse } from 'next/server';
import { agentApi } from '@/server/agent-api/runtime';
import { apiHandler } from '@/server/http/api';
import { requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Budget AI residuo per la sessione corrente, il codice demo e l'intera applicazione (C02). */
export const GET = apiHandler(async () => {
  const ctx = await requireSession();
  return NextResponse.json(await agentApi().budgetStatus(ctx), { headers: { 'Cache-Control': 'no-store' } });
});
