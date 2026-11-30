/**
 * CLIENT MCP usato dall'Agent Harness (ADR-004): l'harness parla con i dati SOLO attraverso questa classe,
 * che a sua volta parla con il server MCP via HTTP (Streamable HTTP, protocollo 2026-07-28 fissato: spike A).
 *
 * Compiti:
 *  - discover(): tools/list → descrizioni, schemi JSON e classificazione lettura/scrittura (prudente: nel dubbio "scrittura");
 *  - call(): tools/call con timeout e `_meta` (modalità, token di conferma, correlazione);
 *  - normalizzazione di TUTTI gli errori in un formato unico che l'harness restituisce al modello.
 */
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface DiscoveredTool {
  name: string;
  title: string | null;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown> | null;
  access: 'read' | 'write';
  requiresConfirmation: boolean;
  effects: string | null;
}

export interface GatewayError {
  code:
    | 'TOOL_NOT_FOUND'
    | 'VALIDATION_ERROR'
    | 'TOOL_UNAVAILABLE'
    | 'TOOL_TIMEOUT'
    | 'UNAUTHORIZED'
    | 'TOOL_ERROR'
    | string;
  message: string;
  retryable: boolean;
  details?: unknown;
}

export type GatewayResult =
  | { kind: 'ok'; data: Record<string, unknown>; outcome: string | null }
  | {
      kind: 'confirmation_required';
      confirmationId: string;
      expiresAt: string;
      preview: Record<string, unknown>;
      data: Record<string, unknown>;
    }
  | { kind: 'error'; error: GatewayError; outcome: string | null };

export interface CallOptions {
  mode?: 'preview' | 'execute';
  confirmationId?: string;
  confirmationToken?: string;
  correlationId?: string;
  toolCallId?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface GatewayOptions {
  url: string;
  /** Fornisce un token MCP valido (l'harness lo rinnova a ogni richiesta se serve). */
  tokenProvider: () => Promise<string>;
  /** Intestazioni aggiuntive (es. bypass della protezione delle preview di Vercel). */
  extraHeaders?: Record<string, string>;
  /** fetch personalizzata (nei test: chiamata diretta all'handler senza rete). */
  fetch?: FetchLike;
  timeoutMs?: number;
}

const META = {
  mode: 'it.novadesk/mode',
  confirmationId: 'it.novadesk/confirmationId',
  confirmationToken: 'it.novadesk/confirmationToken',
  correlationId: 'it.novadesk/correlationId',
  toolCallId: 'it.novadesk/toolCallId',
} as const;

export class McpToolGateway {
  private client: Client | null = null;

  constructor(private readonly opts: GatewayOptions) {}

  private async getClient(): Promise<Client> {
    if (this.client) return this.client;
    const baseFetch: FetchLike = this.opts.fetch ?? ((input, init) => fetch(input, init));
    const authFetch: FetchLike = async (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set('Authorization', `Bearer ${await this.opts.tokenProvider()}`);
      for (const [k, v] of Object.entries(this.opts.extraHeaders ?? {})) headers.set(k, v);
      return baseFetch(input, { ...init, headers });
    };
    const transport = new StreamableHTTPClientTransport(new URL(this.opts.url), { fetch: authFetch });
    const client = new Client(
      { name: 'novadesk-agent-harness', version: '1.0.0' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } },
    );
    await client.connect(transport);
    this.client = client;
    return client;
  }

  /** Tool discovery: elenco dei tool con i loro schemi, letti dal server MCP a ogni run. */
  async discover(): Promise<DiscoveredTool[]> {
    const client = await this.getClient();
    const { tools } = await client.listTools();
    return tools.map((t) => {
      const meta = (t._meta ?? {}) as Record<string, unknown>;
      // Classificazione PRUDENTE: è "lettura" solo se il server lo dichiara esplicitamente in entrambi i modi.
      const isRead = t.annotations?.readOnlyHint === true && meta['it.novadesk/access'] === 'read';
      return {
        name: t.name,
        title: t.title ?? t.annotations?.title ?? null,
        description: t.description ?? '',
        inputSchema: t.inputSchema as Record<string, unknown>,
        outputSchema: (t.outputSchema as Record<string, unknown> | undefined) ?? null,
        access: isRead ? 'read' : 'write',
        requiresConfirmation: !isRead,
        effects: typeof meta['it.novadesk/effects'] === 'string' ? (meta['it.novadesk/effects'] as string) : null,
      };
    });
  }

  /** Invoca un tool. Non lancia mai eccezioni: restituisce sempre un GatewayResult. */
  async call(name: string, args: Record<string, unknown>, o: CallOptions = {}): Promise<GatewayResult> {
    const _meta: Record<string, string> = {};
    if (o.mode) _meta[META.mode] = o.mode;
    if (o.confirmationId) _meta[META.confirmationId] = o.confirmationId;
    if (o.confirmationToken) _meta[META.confirmationToken] = o.confirmationToken;
    if (o.correlationId) _meta[META.correlationId] = o.correlationId;
    if (o.toolCallId) _meta[META.toolCallId] = o.toolCallId;
    const timeout = o.timeoutMs ?? this.opts.timeoutMs ?? 15_000;
    try {
      const client = await this.getClient();
      const result = await client.callTool(
        { name, arguments: args, _meta },
        { timeout, ...(o.signal ? { signal: o.signal } : {}) },
      );
      const structured = (result.structuredContent ?? null) as Record<string, unknown> | null;
      const outcome =
        typeof result._meta?.['it.novadesk/outcome'] === 'string'
          ? (result._meta['it.novadesk/outcome'] as string)
          : null;
      if (result.isError)
        return { kind: 'error', error: McpToolGateway.errorFromResult(structured, result.content), outcome };
      if (structured?.confirmation_required === true) {
        return {
          kind: 'confirmation_required',
          confirmationId: String(structured.confirmation_id),
          expiresAt: String(structured.expires_at),
          preview: (structured.preview ?? {}) as Record<string, unknown>,
          data: structured,
        };
      }
      return { kind: 'ok', data: structured ?? { text: McpToolGateway.textOf(result.content) }, outcome };
    } catch (e) {
      return { kind: 'error', error: McpToolGateway.errorFromException(e, name), outcome: null };
    }
  }

  async close(): Promise<void> {
    await this.client?.close().catch(() => undefined);
    this.client = null;
  }

  private static textOf(content: unknown): string {
    if (!Array.isArray(content)) return '';
    return content
      .map((c) => (c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text) : ''))
      .join('\n');
  }

  private static errorFromResult(structured: Record<string, unknown> | null, content: unknown): GatewayError {
    const e = structured?.error as Partial<GatewayError> | undefined;
    if (e?.code && e.message)
      return { code: e.code, message: e.message, retryable: Boolean(e.retryable), details: e.details };
    const text = McpToolGateway.textOf(content);
    // Errore di validazione prodotto dall'SDK prima di chiamare il tool (spike A).
    if (/input validation error/i.test(text)) return { code: 'VALIDATION_ERROR', message: text, retryable: false };
    return { code: 'TOOL_ERROR', message: text || 'Errore del tool', retryable: false };
  }

  private static errorFromException(e: unknown, name: string): GatewayError {
    const msg = e instanceof Error ? e.message : String(e);
    const status = (e as { data?: { status?: number } })?.data?.status;
    if (/not found/i.test(msg) && msg.includes(name))
      return { code: 'TOOL_NOT_FOUND', message: `Il tool ${name} non esiste`, retryable: false };
    if (status === 401 || status === 403 || /requires authorization|401|403/.test(msg)) {
      return { code: 'UNAUTHORIZED', message: 'Accesso al server MCP negato', retryable: false };
    }
    if (/timed? ?out|timeout|aborted/i.test(msg) || (e instanceof Error && e.name === 'AbortError')) {
      return { code: 'TOOL_TIMEOUT', message: `Il tool ${name} non ha risposto in tempo`, retryable: true };
    }
    return {
      code: 'TOOL_UNAVAILABLE',
      message: 'Server MCP non raggiungibile o risposta non valida',
      retryable: true,
      details: msg.slice(0, 300),
    };
  }
}
