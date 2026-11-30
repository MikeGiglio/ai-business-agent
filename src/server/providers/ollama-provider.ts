/**
 * Adattatore OLLAMA (modelli locali, es. qwen3.5:4b; facoltativamente Ollama Cloud con chiave).
 * Raccomandato dalla traccia ("modelli eseguibili in locale"). Non gira su Vercel: si usa in esecuzione locale.
 *
 * Note verificate nello spike F:
 * - il contesto predefinito è 4.096 token, insufficiente con 10 tool → `num_ctx` da ai_models.request_options;
 * - `think: false` riduce latenza e token sui modelli con ragionamento;
 * - i token arrivano in `prompt_eval_count` / `eval_count`.
 */
import { randomUUID } from 'node:crypto';
import { Ollama, type Message, type Tool } from 'ollama';
import type { ContentBlock, ModelProvider, ModelRequest, ModelResponse } from './model-provider';
import { ProviderError } from './model-provider';
import { stripSchemaKeys, textOf, toolCallsOf, toolResultsOf, toolResultText } from './shared';

export class OllamaProvider implements ModelProvider {
  readonly id = 'ollama';

  constructor(private readonly opts: { host: string; apiKey?: string | undefined }) {}

  static toMessages(req: ModelRequest): Message[] {
    const out: Message[] = [{ role: 'system', content: req.system }];
    for (const m of req.messages) {
      if (m.role === 'user') out.push({ role: 'user', content: textOf(m) || '(messaggio vuoto)' });
      else if (m.role === 'assistant') {
        const calls = toolCallsOf(m);
        out.push({
          role: 'assistant',
          content: textOf(m),
          ...(calls.length
            ? { tool_calls: calls.map((c) => ({ function: { name: c.name, arguments: c.arguments } })) }
            : {}),
        });
      } else {
        for (const r of toolResultsOf(m)) out.push({ role: 'tool', content: toolResultText(r), tool_name: r.name });
      }
    }
    return out;
  }

  async generate(req: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
    const client = new Ollama({
      host: this.opts.host,
      ...(this.opts.apiKey ? { headers: { Authorization: `Bearer ${this.opts.apiKey}` } } : {}),
      fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, signal }),
    });
    const tools: Tool[] = req.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: stripSchemaKeys(t.inputSchema, ['$schema']) as Tool['function']['parameters'],
      },
    }));
    const o = req.options ?? {};
    const started = Date.now();
    let res;
    try {
      res = await client.chat({
        model: req.model,
        messages: OllamaProvider.toMessages(req),
        tools,
        stream: false,
        think: (o.think as boolean | undefined) ?? false,
        keep_alive: (o.keep_alive as string | undefined) ?? '15m',
        options: { num_ctx: (o.num_ctx as number | undefined) ?? 16_384, num_predict: req.maxOutputTokens },
      });
    } catch (e) {
      throw OllamaProvider.mapError(e, signal);
    }
    const content: ContentBlock[] = [];
    if (res.message.content?.trim()) content.push({ type: 'text', text: res.message.content.trim() });
    for (const tc of res.message.tool_calls ?? []) {
      const id = (tc as { id?: string }).id ?? `ollama_${randomUUID()}`;
      content.push({
        type: 'tool_call',
        id,
        name: tc.function.name,
        arguments: (tc.function.arguments ?? {}) as Record<string, unknown>,
      });
    }
    const hasTools = content.some((b) => b.type === 'tool_call');
    return {
      content,
      stopReason: hasTools ? 'tool_use' : res.done_reason === 'length' ? 'max_tokens' : 'end_turn',
      usage: {
        inputTokens: typeof res.prompt_eval_count === 'number' ? res.prompt_eval_count : null,
        outputTokens: typeof res.eval_count === 'number' ? res.eval_count : null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        source: typeof res.prompt_eval_count === 'number' ? 'reported' : 'unavailable',
      },
      latencyMs: Date.now() - started,
      modelId: res.model || req.model,
    };
  }

  static mapError(e: unknown, signal: AbortSignal): ProviderError {
    const msg = e instanceof Error ? e.message : String(e);
    if (signal.aborted || (e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError'))) {
      return new ProviderError('timeout', 'Il modello locale non ha risposto in tempo', true);
    }
    const status = (e as { status_code?: number }).status_code;
    if (status === 404 || /not found/i.test(msg))
      return new ProviderError('invalid_request', `Modello non installato in Ollama: ${msg.slice(0, 150)}`, false, 404);
    if (status === 401 || status === 403) return new ProviderError('auth', 'Accesso a Ollama negato', false, status);
    if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(msg))
      return new ProviderError('unavailable', 'Ollama non è in esecuzione o non è raggiungibile', false);
    return new ProviderError('unknown', msg.slice(0, 200), false, status);
  }
}
