/**
 * Adattatore OPENAI-COMPATIBILE (Chat Completions): usato per OpenAI (`gpt-6-luna`) e per Google Gemini tramite
 * l'endpoint compatibile `https://generativelanguage.googleapis.com/v1beta/openai/` (piano gratuito).
 * Solo client "nudo" dell'SDK ufficiale `openai`: nessun Agents SDK, nessun tool MCP ospitato (ADR-003).
 *
 * Note dalla documentazione ufficiale (30/11/2026):
 * - gpt-6-luna: in Chat Completions il function calling richiede `reasoning_effort: "none"` (in ai_models.request_options);
 * - l'endpoint OpenAI-compatibile di Gemini è dichiarato "beta" da Google: alcune parole chiave JSON Schema vengono rimosse.
 */
import OpenAI from 'openai';
import type { ContentBlock, ModelProvider, ModelRequest, ModelResponse, ModelStopReason } from './model-provider';
import { ProviderError } from './model-provider';
import { parseArguments, stripSchemaKeys, textOf, toolCallsOf, toolResultsOf, toolResultText } from './shared';

type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export class OpenAICompatibleProvider implements ModelProvider {
  private readonly client: OpenAI;

  constructor(
    readonly id: 'openai' | 'gemini',
    apiKey: string,
    opts: { baseURL?: string } = {},
  ) {
    this.client = new OpenAI({
      apiKey,
      maxRetries: 0,
      timeout: 120_000,
      ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
    });
  }

  static toMessages(req: ModelRequest): ChatMessage[] {
    const out: ChatMessage[] = [{ role: 'system', content: req.system }];
    for (const m of req.messages) {
      if (m.role === 'user') out.push({ role: 'user', content: textOf(m) || '(messaggio vuoto)' });
      else if (m.role === 'assistant') {
        const calls = toolCallsOf(m);
        out.push({
          role: 'assistant',
          content: textOf(m) || null,
          ...(calls.length
            ? {
                tool_calls: calls.map((c) => ({
                  id: c.id,
                  type: 'function' as const,
                  function: { name: c.name, arguments: JSON.stringify(c.arguments) },
                })),
              }
            : {}),
        });
      } else {
        for (const r of toolResultsOf(m))
          out.push({ role: 'tool', tool_call_id: r.callId, content: toolResultText(r) });
      }
    }
    return out;
  }

  async generate(req: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
    const isGemini = this.id === 'gemini';
    const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = req.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: stripSchemaKeys(
          t.inputSchema,
          isGemini ? ['$schema', 'additionalProperties'] : ['$schema'],
        ) as Record<string, unknown>,
      },
    }));
    const effort = req.options?.reasoning_effort as OpenAI.ReasoningEffort | undefined;
    const started = Date.now();
    let res: OpenAI.Chat.Completions.ChatCompletion;
    try {
      res = await this.client.chat.completions.create(
        {
          model: req.model,
          messages: OpenAICompatibleProvider.toMessages(req),
          ...(tools.length
            ? { tools, tool_choice: 'auto' as const, ...(isGemini ? {} : { parallel_tool_calls: false }) }
            : {}),
          ...(isGemini ? { max_tokens: req.maxOutputTokens } : { max_completion_tokens: req.maxOutputTokens }),
          ...(effort ? { reasoning_effort: effort } : {}),
        },
        { signal },
      );
    } catch (e) {
      throw OpenAICompatibleProvider.mapError(e, this.id);
    }
    const choice = res.choices[0];
    const content: ContentBlock[] = [];
    if (choice?.message.content) content.push({ type: 'text', text: choice.message.content });
    for (const tc of choice?.message.tool_calls ?? []) {
      if (tc.type === 'function')
        content.push({
          type: 'tool_call',
          id: tc.id,
          name: tc.function.name,
          arguments: parseArguments(tc.function.arguments),
        });
    }
    const cached = res.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    return {
      content,
      stopReason: OpenAICompatibleProvider.mapStop(
        choice?.finish_reason ?? null,
        content.some((b) => b.type === 'tool_call'),
      ),
      usage: res.usage
        ? {
            // prompt_tokens include i token in cache: si separano per non contarli due volte nel costo.
            inputTokens: res.usage.prompt_tokens - cached,
            outputTokens: res.usage.completion_tokens,
            cacheReadTokens: cached || null,
            cacheWriteTokens: null,
            source: 'reported',
          }
        : {
            inputTokens: null,
            outputTokens: null,
            cacheReadTokens: null,
            cacheWriteTokens: null,
            source: 'unavailable',
          },
      latencyMs: Date.now() - started,
      modelId: res.model || req.model,
    };
  }

  static mapStop(finish: string | null, hasToolCalls: boolean): ModelStopReason {
    if (hasToolCalls) return 'tool_use';
    if (finish === 'stop') return 'end_turn';
    if (finish === 'length') return 'max_tokens';
    if (finish === 'content_filter') return 'refusal';
    return 'other';
  }

  static mapError(e: unknown, id: string): ProviderError {
    const who = id === 'gemini' ? 'Gemini' : 'OpenAI';
    if (e instanceof OpenAI.APIUserAbortError)
      return new ProviderError('timeout', 'Richiesta al modello interrotta per timeout', true);
    if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) {
      return new ProviderError('auth', `Credenziali ${who} non valide o senza permessi`, false, e.status);
    }
    if (e instanceof OpenAI.RateLimitError)
      return new ProviderError('rate_limit', `Limite di richieste ${who} raggiunto`, true, 429);
    if (e instanceof OpenAI.InternalServerError)
      return new ProviderError('unavailable', `Servizio ${who} non disponibile (${e.status})`, true, e.status);
    if (e instanceof OpenAI.APIConnectionTimeoutError)
      return new ProviderError('timeout', `Timeout di connessione a ${who}`, true);
    if (e instanceof OpenAI.APIConnectionError)
      return new ProviderError('network', `Errore di rete verso ${who}`, true);
    if (e instanceof OpenAI.APIError)
      return new ProviderError(
        'invalid_request',
        `Richiesta rifiutata da ${who} (${e.status ?? '?'}): ${e.message.slice(0, 200)}`,
        false,
        e.status,
      );
    return new ProviderError('unknown', e instanceof Error ? e.message.slice(0, 200) : String(e), false);
  }
}
