import { NextResponse } from 'next/server';
import { agentApi } from '@/server/agent-api/runtime';
import { apiHandler } from '@/server/http/api';
import { requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Modelli selezionabili nell'assistente, con lo stato di configurazione (nessuna chiave esposta). */
export const GET = apiHandler(async () => {
  await requireSession();
  return NextResponse.json(await agentApi().listModels(), { headers: { 'Cache-Control': 'no-store' } });
});
