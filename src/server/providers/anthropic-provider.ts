/**
 * Adattatore ANTHROPIC (Claude Haiku 5.5 / Sonnet 5.5) — Messages API con ciclo manuale (NON il Tool Runner, ADR-003).
 *
 * Scelte (fonte: documentazione ufficiale Anthropic, verificata il 30/11/2026):
 * - `tool_choice: { type: 'auto', disable_parallel_tool_use: true }` → al massimo una tool call per turno (ADR-010);
 *   il tool_choice forzato non è supportato da Sonnet 5.5.
 * - nessun `temperature`/`top_p`: sui modelli attuali restituiscono errore 400;
 * - il ragionamento adattivo è attivo di default: i blocchi dell'assistente (compresi quelli di ragionamento) vanno
 *   restituiti TALI E QUALI nelle richieste successive → si salvano come `provider_opaque` e si rimandano identici;
 * - prompt caching su system + tool (prefisso stabile): riduce costo e latenza delle iterazioni successive;
 * - `maxRetries: 0`: i nuovi tentativi li gestisce l'harness, così finiscono nel log.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { ContentBlock, ModelProvider, ModelRequest, ModelResponse, ModelStopReason } from './model-provider';
import { ProviderError } from './model-provider';
import { textOf, toolCallsOf, toolResultsOf, toolResultText } from './shared';

type Param = Anthropic.MessageParam;

export class AnthropicProvider implements ModelProvider {
  readonly id = 'anthropic';
  private readonly client: Anthropic;

  constructor(apiKey: string, opts: { baseURL?: string } = {}) {
    this.client = new Anthropic({
      apiKey,
      maxRetries: 0,
      timeout: 120_000,
      ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
    });
  }

  /** Dal trascritto normalizzato ai messaggi Anthropic. */
  static toMessages(req: ModelRequest): Param[] {
    const out: Param[] = [];
    const push = (role: 'user' | 'assistant', content: Anthropic.ContentBlockParam[]) => {
      const last = out[out.length - 1];
      // Messaggi consecutivi dello stesso ruolo vengono uniti (es. più risultati di tool nello stesso turno).
      if (last && last.role === role && Array.isArray(last.content)) last.content.push(...content);
      else out.push({ role, content });
    };
    for (const m of req.messages) {
      if (m.role === 'user') {
        push('user', [{ type: 'text', text: textOf(m) || '(messaggio vuoto)' }]);
      } else if (m.role === 'assistant') {
        const opaque = m.content.find((b) => b.type === 'provider_opaque' && b.provider === 'anthropic');
        if (opaque && opaque.type === 'provider_opaque') {
          // Contenuto originale restituito identico (necessario per i blocchi di ragionamento firmati).
          push('assistant', opaque.payload as Anthropic.ContentBlockParam[]);
        } else {
          const blocks: Anthropic.ContentBlockParam[] = [];
          const text = textOf(m);
          if (text) blocks.push({ type: 'text', text });
          for (const c of toolCallsOf(m)) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.arguments });
          if (blocks.length) push('assistant', blocks);
        }
      } else {
        push(
          'user',
          toolResultsOf(m).map((r) => ({
            type: 'tool_result' as const,
            tool_use_id: r.callId,
            content: toolResultText(r),
            is_error: !r.ok,
          })),
        );
      }
    }
    return out;
  }

  async generate(req: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
    const tools: Anthropic.Tool[] = req.tools.map((t, i) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
      ...(i === req.tools.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
    }));
    const effort =
      typeof req.options?.effort === 'string' ? (req.options.effort as 'low' | 'medium' | 'high') : undefined;
    const started = Date.now();
    let res: Anthropic.Message;
    try {
      res = await this.client.messages.create(
        {
          model: req.model,
          max_tokens: req.maxOutputTokens,
          system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
          messages: AnthropicProvider.toMessages(req),
          ...(tools.length ? { tools, tool_choice: { type: 'auto', disable_parallel_tool_use: true } } : {}),
          ...(effort ? { output_config: { effort } } : {}),
        },
        { signal },
      );
    } catch (e) {
      throw AnthropicProvider.mapError(e);
    }
    const content: ContentBlock[] = [{ type: 'provider_opaque', provider: 'anthropic', payload: res.content }];
    for (const b of res.content) {
      if (b.type === 'text' && b.text) content.push({ type: 'text', text: b.text });
      if (b.type === 'tool_use')
        content.push({
          type: 'tool_call',
          id: b.id,
          name: b.name,
          arguments: (b.input ?? {}) as Record<string, unknown>,
        });
    }
    return {
      content,
      stopReason: AnthropicProvider.mapStop(res.stop_reason),
      usage: {
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        cacheReadTokens: res.usage.cache_read_input_tokens ?? null,
        cacheWriteTokens: res.usage.cache_creation_input_tokens ?? null,
        source: 'reported',
      },
      latencyMs: Date.now() - started,
      modelId: res.model,
    };
  }

  static mapStop(s: Anthropic.StopReason | null): ModelStopReason {
    switch (s) {
      case 'end_turn':
      case 'stop_sequence':
        return 'end_turn';
      case 'tool_use':
        return 'tool_use';
      case 'max_tokens':
      case 'model_context_window_exceeded':
        return 'max_tokens';
      case 'refusal':
        return 'refusal';
      default:
        return 'other';
    }
  }

  /** Errori tipizzati dell'SDK → errore normalizzato (dal più specifico al più generico). */
  static mapError(e: unknown): ProviderError {
    if (e instanceof Anthropic.APIUserAbortError)
      return new ProviderError('timeout', 'Richiesta al modello interrotta per timeout', true);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      return new ProviderError('auth', 'Credenziali Anthropic non valide o senza permessi', false, e.status);
    }
    if (e instanceof Anthropic.RateLimitError)
      return new ProviderError('rate_limit', 'Limite di richieste Anthropic raggiunto', true, 429);
    if (e instanceof Anthropic.InternalServerError) {
      return new ProviderError(
        e.status === 529 ? 'overloaded' : 'unavailable',
        `Servizio Anthropic non disponibile (${e.status})`,
        true,
        e.status,
      );
    }
    if (e instanceof Anthropic.APIConnectionTimeoutError)
      return new ProviderError('timeout', 'Timeout di connessione ad Anthropic', true);
    if (e instanceof Anthropic.APIConnectionError)
      return new ProviderError('network', 'Errore di rete verso Anthropic', true);
    if (e instanceof Anthropic.APIError)
      return new ProviderError(
        'invalid_request',
        `Richiesta rifiutata da Anthropic (${e.status ?? '?'}): ${e.message.slice(0, 200)}`,
        false,
        e.status,
      );
    return new ProviderError('unknown', e instanceof Error ? e.message.slice(0, 200) : String(e), false);
  }
}
