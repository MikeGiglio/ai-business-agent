/**
 * SERVER MCP della NovaDesk (protocollo 2026-07-28, senza stato) — ADR-002.
 *
 * Per ogni richiesta HTTP:
 *  1. si verifica il token Bearer (JWT firmato): da lì arrivano sessione, utente, run e permessi;
 *  2. si applica il rate limit per sessione;
 *  3. `createMcpHandler` crea un McpServer nuovo (factory) con i 10 tool registrati;
 *  4. ogni chiamata di tool passa da `safeExecute`: errori gestiti, nessun dettaglio interno esposto,
 *     registrazione in `mcp_tool_executions`.
 */
import { randomUUID } from 'node:crypto';
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { argumentsHash } from '@/server/confirmation/hashing';
import { mcpToolExecutions } from '@/server/db/schema';
import { logger } from '@/server/logging/logger';
import { verifyMcpToken, type McpTokenClaims } from '@/server/security/mcp-token';
import { hitRateLimit } from '@/server/security/rate-limit';
import { isDomainError } from '@/server/services/errors';
import { TOOL_REGISTRY } from './registry';
import { META, type NovaDeskTool, type ToolContext, type ToolDeps, type ToolOutcome } from './tool';

export const MCP_SERVER_INFO = { name: 'novadesk-mcp', version: '1.0.0' } as const;
const MAX_LOGGED_JSON = 20_000;

const truncateJson = (v: unknown): Record<string, unknown> => {
  const s = JSON.stringify(v ?? null);
  return s.length <= MAX_LOGGED_JSON
    ? (v as Record<string, unknown>)
    : { truncated: true, preview: s.slice(0, MAX_LOGGED_JSON) };
};

/** Esegue un tool convertendo QUALSIASI errore in un risultato sicuro (spike A: senza, il messaggio interno trapelava). */
export async function safeExecute(
  deps: ToolDeps,
  tool: NovaDeskTool,
  tctx: ToolContext,
  input: unknown,
  meta: Record<string, unknown>,
): Promise<ToolOutcome> {
  const started = Date.now();
  let outcome: ToolOutcome;
  try {
    // Guasto SIMULATO (solo sandbox di test, dichiarato nello scenario TS-13): il tool fallisce come per un errore
    // interno, così si verifica che l'agente lo gestisca senza inventare dati.
    if (tctx.session.kind === 'test_sandbox' && tctx.faults?.includes(tool.name)) {
      throw new Error(`Guasto simulato su ${tool.name} (solo test)`);
    }
    outcome = await tool.run(deps, tctx, input as never, meta);
  } catch (e) {
    if (isDomainError(e)) {
      outcome = {
        outcome: e.code === 'VALIDATION_ERROR' ? 'validation_error' : 'business_error',
        isError: true,
        errorCode: e.code,
        data: { error: e.toJSON() },
        summary: `${e.code}: ${e.message}`,
      };
    } else {
      const errorId = randomUUID();
      logger.error('Errore interno in un tool MCP', { errorId, tool: tool.name, error: e });
      outcome = {
        outcome: 'internal_error',
        isError: true,
        errorCode: 'INTERNAL_ERROR',
        data: {
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Errore interno del server MCP',
            retryable: true,
            error_id: errorId,
          },
        },
        summary: 'INTERNAL_ERROR: errore interno del server MCP',
      };
    }
  }
  // Le esecuzioni di scrittura riuscite sono già registrate dentro la loro transazione (executionId).
  if (!outcome.executionId) {
    const mode = tool.access === 'write' && meta[META.mode] === 'preview' ? 'preview' : 'execute';
    await deps.db
      .insert(mcpToolExecutions)
      .values({
        sessionId: tctx.session.sessionId,
        runId: tctx.runId,
        correlationId: tctx.correlationId,
        toolName: tool.name,
        access: tool.access,
        mode,
        arguments: truncateJson(input),
        argumentsHash: argumentsHash(tool.name, input),
        outcome: outcome.outcome,
        result: truncateJson(outcome.data),
        errorCode: outcome.errorCode ?? null,
        confirmationId: outcome.confirmationId ?? null,
        durationMs: Date.now() - started,
      })
      .catch((e: unknown) => logger.error('Registrazione esecuzione MCP non riuscita', { tool: tool.name, error: e }));
  } else {
    await deps.db
      .update(mcpToolExecutions)
      .set({ durationMs: Date.now() - started, result: truncateJson(outcome.data) })
      .where(eq(mcpToolExecutions.id, outcome.executionId))
      .catch(() => undefined);
  }
  return outcome;
}

/** Crea l'istanza McpServer per una richiesta, con i tool legati al contesto del token. */
export function buildMcpServer(deps: ToolDeps, claims: McpTokenClaims): McpServer {
  const server = new McpServer(MCP_SERVER_INFO, {
    instructions:
      'Server MCP del gestionale NovaDesk S.r.l. (impresa fittizia). Strumenti per catalogo, magazzino, clienti, ordini e vendite. ' +
      "I tool di scrittura richiedono sempre la conferma esplicita dell'utente.",
  });
  for (const tool of TOOL_REGISTRY.all()) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema as z.ZodType as never,
        outputSchema: tool.outputSchema as never,
        annotations: tool.annotations,
        _meta: tool.meta,
      },
      (async (input: unknown, ctx: { mcpReq: { _meta?: Record<string, unknown> } }) => {
        const meta = (ctx.mcpReq._meta ?? {}) as Record<string, unknown>;
        const tctx: ToolContext = {
          session: claims.session,
          runId: claims.runId,
          scopes: claims.scopes,
          faults: claims.faults,
          correlationId: typeof meta[META.correlationId] === 'string' ? (meta[META.correlationId] as string) : null,
          toolCallId: typeof meta[META.toolCallId] === 'string' ? (meta[META.toolCallId] as string) : null,
        };
        const outcome = await safeExecute(deps, tool, tctx, input, meta);
        return {
          content: [{ type: 'text' as const, text: outcome.isError ? JSON.stringify(outcome.data) : outcome.summary }],
          structuredContent: outcome.data,
          isError: outcome.isError,
          _meta: { 'it.novadesk/outcome': outcome.outcome },
        };
      }) as never,
    );
  }
  return server;
}

export interface McpHttpOptions {
  tokenSecret: string;
  /** Origini ammesse se la richiesta ne dichiara una (protezione DNS rebinding); le chiamate server-server non la inviano. */
  allowedOrigins: string[];
  mcpCallsPerMinute: number;
}

const jsonError = (status: number, code: string, message: string, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  });

/** Handler HTTP web-standard (Request → Response), usato dalla Route Handler di Next.js e dai test. */
export function createMcpHttpHandler(deps: ToolDeps, opts: McpHttpOptions) {
  const handler = createMcpHandler(
    (reqCtx) => {
      const claims = reqCtx.authInfo?.extra?.claims as McpTokenClaims | undefined;
      if (!claims) throw new Error('Contesto di autenticazione mancante');
      return buildMcpServer(deps, claims);
    },
    { legacy: 'reject', responseMode: 'json', onerror: (e) => logger.warn('Richiesta MCP rifiutata', { error: e }) },
  );

  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin');
    if (origin && !opts.allowedOrigins.includes(origin))
      return jsonError(403, 'FORBIDDEN_ORIGIN', 'Origine non consentita');
    const auth = request.headers.get('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const claims = token ? await verifyMcpToken(opts.tokenSecret, token) : null;
    if (!claims) {
      return jsonError(401, 'UNAUTHORIZED', 'Token MCP assente, scaduto o non valido', {
        'WWW-Authenticate': 'Bearer realm="novadesk-mcp"',
      });
    }
    const rl = await hitRateLimit(deps.db, `mcp:${claims.session.sessionId}`, 60, opts.mcpCallsPerMinute);
    if (!rl.allowed)
      return jsonError(429, 'RATE_LIMITED', 'Troppe chiamate MCP: riprovare tra poco', {
        'Retry-After': String(rl.retryAfterSeconds),
      });
    return handler.fetch(request, {
      authInfo: { token, clientId: claims.session.userId, scopes: claims.scopes, extra: { claims } },
    });
  };
}
