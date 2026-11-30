import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { configuredAiProviders, serverEnv } from '@/config/env';
import { getDb } from '@/server/db/client';
import { aiModels } from '@/server/db/schema';
import { TOOL_REGISTRY } from '@/server/mcp-server/registry';
import { providerBreaker } from '@/server/providers/circuit-breaker';
import { bearerMatches } from '@/server/security/crypto';
import { currentSession } from '@/server/security/session';

/**
 * Stato dell'applicazione, con ogni componente SEPARATO (correzione C07): un fornitore AI non configurato o in
 * errore NON rende "giù" l'applicazione. Lo stato generale è `ok` se database e server MCP funzionano.
 *
 * Revisione di sicurezza FASE 08: l'endpoint è pubblico, quindi
 *  - la risposta PUBBLICA contiene solo stati sì/no di database e MCP (niente fornitori, latenze, sospensioni);
 *  - i DETTAGLI (fornitori configurati, disponibilità, modelli sospesi) solo all'amministratore o con il segreto del cron;
 *  - il controllo del database è in cache per 10 secondi: chiamate a raffica non caricano il database.
 */
export const dynamic = 'force-dynamic';

const CACHE_MS = 10_000;
let cached: { at: number; databaseOk: boolean } | undefined;

async function databaseOk(): Promise<boolean> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.databaseOk;
  let ok = false;
  try {
    await getDb().execute(sql`select 1`);
    ok = true;
  } catch {
    ok = false;
  }
  cached = { at: Date.now(), databaseOk: ok };
  return ok;
}

async function canSeeDetails(request: Request): Promise<boolean> {
  try {
    if (bearerMatches(request.headers.get('authorization'), serverEnv().CRON_SECRET)) return true;
    return (await currentSession())?.role === 'admin';
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  const database = await databaseOk();
  const mcp = TOOL_REGISTRY.all().length >= 4;
  const ok = database && mcp;
  const body: Record<string, unknown> = {
    status: ok ? 'ok' : 'degraded',
    checks: { database, mcp },
    time: new Date().toISOString(),
  };
  if (ok && (await canSeeDetails(request))) {
    const configured = configuredAiProviders(serverEnv());
    const rows = await getDb()
      .select({ provider: aiModels.provider, modelId: aiModels.modelId, status: aiModels.availabilityStatus })
      .from(aiModels)
      .where(sql`${aiModels.enabled} = true`);
    body.details = {
      version: process.env.npm_package_version ?? null,
      tools: TOOL_REGISTRY.all().length,
      providers: Object.fromEntries(
        Object.entries(configured).map(([p, isConfigured]) => [
          p,
          {
            configured: isConfigured,
            models: rows.filter((r) => r.provider === p).map((r) => ({ modelId: r.modelId, availability: r.status })),
          },
        ]),
      ),
      suspendedModels: providerBreaker.degradedKeys(),
    };
  }
  return NextResponse.json(body, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
