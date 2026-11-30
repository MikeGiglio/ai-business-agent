// SPIKE FASE 01 — server MCP v2 dentro una Route Handler di Next.js 16.
// Verifica: createMcpHandler (senza stato), authInfo passato dal nostro controllo Bearer,
// _meta della richiesta letto dal tool, errori di validazione e isError.
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import * as z from 'zod';

const handler = createMcpHandler(
  () => {
    const server = new McpServer({ name: 'spike-novadesk', version: '0.0.1' });

    server.registerTool(
      'echo_meta',
      {
        description: 'Restituisce il testo, i metadati _meta e le info di autenticazione ricevute.',
        inputSchema: z.object({ text: z.string().min(2).max(50) }),
        outputSchema: z.object({
          text: z.string(),
          meta: z.record(z.string(), z.unknown()).nullable(),
          clientId: z.string().nullable(),
          scopes: z.array(z.string()),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        _meta: { 'it.novadesk/access': 'read' },
      },
      async ({ text }, ctx) => {
        const out = {
          text,
          meta: (ctx.mcpReq._meta as Record<string, unknown> | undefined) ?? null,
          clientId: ctx.http?.authInfo?.clientId ?? null,
          scopes: ctx.http?.authInfo?.scopes ?? [],
        };
        return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
      },
    );

    server.registerTool(
      'always_fails',
      { description: 'Simula un errore di business.', inputSchema: z.object({}) },
      async () => ({
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ error: { code: 'NOT_FOUND', message: 'non trovato' } }) }],
      }),
    );

    server.registerTool(
      'throws',
      { description: 'Lancia un\'eccezione non gestita.', inputSchema: z.object({}) },
      async () => {
        throw new Error('dettaglio interno da NON mostrare');
      },
    );
    return server;
  },
  { legacy: 'reject', responseMode: 'json' },
);

async function serve(req: Request): Promise<Response> {
  if (req.headers.get('authorization') !== 'Bearer spike-token') {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json' } });
  }
  return handler.fetch(req, { authInfo: { token: 'spike-token', clientId: 'harness-spike', scopes: ['tools:read', 'tools:write'] } });
}

export const POST = serve;
export const GET = serve;
export const DELETE = serve;
export const dynamic = 'force-dynamic';
