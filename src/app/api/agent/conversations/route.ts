import { NextResponse } from 'next/server';
import { agentApi } from '@/server/agent-api/runtime';
import { apiHandler } from '@/server/http/api';
import { requireSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Conversazioni della sessione corrente (le altre sessioni non sono mai visibili: C03). */
export const GET = apiHandler(async () => {
  const ctx = await requireSession();
  const conversations = await agentApi().listConversations(ctx);
  return NextResponse.json({ conversations }, { headers: { 'Cache-Control': 'no-store' } });
});
