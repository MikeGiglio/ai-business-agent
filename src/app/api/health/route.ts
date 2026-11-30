import { NextResponse } from 'next/server';

/**
 * Stato dell'applicazione. In FASE 02 riporta solo la versione e se la configurazione minima è presente.
 * Dalle fasi successive aggiungerà database, server MCP e provider AI, ciascuno separato (correzione C07):
 * un provider AI non disponibile non rende "giù" l'intera applicazione.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(
    {
      status: 'ok',
      app: 'ai-business-agent',
      version: process.env.npm_package_version ?? '0.2.0',
      checks: {
        databaseConfigured: Boolean(process.env.DATABASE_URL),
      },
      time: new Date().toISOString(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
