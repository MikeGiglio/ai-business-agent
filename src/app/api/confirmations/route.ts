import { NextResponse } from 'next/server';
import { agentApi } from '@/server/agent-api/runtime';
import { apiHandler } from '@/server/http/api';
import { requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Conferme ancora aperte nella sessione corrente, con l'anteprima calcolata dal server. */
export const GET = apiHandler(async () => {
  const ctx = await requireSession();
  const confirmations = await agentApi().listOpenConfirmations(ctx);
  return NextResponse.json({ confirmations }, { headers: { 'Cache-Control': 'no-store' } });
});
