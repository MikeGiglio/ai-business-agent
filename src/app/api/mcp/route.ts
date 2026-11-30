/**
 * Endpoint MCP della NovaDesk: POST /api/mcp (Streamable HTTP, protocollo 2026-07-28, senza stato).
 * Lo usa l'Agent Harness tramite il client MCP; può usarlo anche un client MCP esterno con un token valido.
 */
import { DEFAULT_AGENT_LIMITS, DEFAULT_RATE_LIMITS } from '@/config/defaults';
import { serverEnv } from '@/config/env';
import { ConfirmationService } from '@/server/confirmation/confirmation-service';
import { getDb } from '@/server/db/client';
import { createMcpHttpHandler } from '@/server/mcp-server/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

let handler: ((request: Request) => Promise<Response>) | undefined;

function getHandler() {
  if (!handler) {
    const env = serverEnv();
    const db = getDb();
    const confirmations = new ConfirmationService(db, {
      tokenSecret: env.MCP_TOKEN_SECRET,
      ttlSeconds: DEFAULT_AGENT_LIMITS.confirmationTtlSeconds,
    });
    handler = createMcpHttpHandler(
      { db, confirmations, tokenSecret: env.MCP_TOKEN_SECRET },
      {
        tokenSecret: env.MCP_TOKEN_SECRET,
        allowedOrigins: [new URL(env.APP_BASE_URL).origin],
        mcpCallsPerMinute: DEFAULT_RATE_LIMITS.mcpCallsPerSessionPerMinute,
      },
    );
  }
  return handler;
}

const serve = (request: Request) => getHandler()(request);
export const POST = serve;
export const GET = serve;
export const DELETE = serve;
