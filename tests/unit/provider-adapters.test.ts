/**
 * Test unitari delle CONVERSIONI degli adattatori (formato normalizzato ↔ formato del fornitore).
 * I dati qui sotto sono input di prova scritti a mano per verificare il codice di traduzione: NON sono risposte
 * reali dei modelli (le prove con i modelli reali sono registrate separatamente in docs/evidence/).
 */
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { AnthropicProvider } from '@/server/providers/anthropic-provider';
import { createProvider } from '@/server/providers/factory';
import type { ModelRequest } from '@/server/providers/model-provider';
import { OllamaProvider } from '@/server/providers/ollama-provider';
import { OpenAICompatibleProvider } from '@/server/providers/openai-compatible-provider';
import { parseArguments, stripSchemaKeys } from '@/server/providers/shared';

const req: ModelRequest = {
  model: 'x',
  system: 'sistema',
  maxOutputTokens: 100,
  tools: [],
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'Abbiamo 5 MON-0001?' }] },
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Controllo.' },
        {
          type: 'tool_call',
          id: 'call_1',
          name: 'check_stock',
          arguments: { items: [{ sku: 'MON-0001', quantity: 5 }] },
        },
      ],
    },
    {
      role: 'tool',
      content: [{ type: 'tool_result', callId: 'call_1', name: 'check_stock', ok: true, data: { available: 40 } }],
    },
  ],
};

describe('adattatore Anthropic', () => {
  it("converte il trascritto: tool_use nell'assistente e tool_result in un messaggio utente", () => {
    const msgs = AnthropicProvider.toMessages(req);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(msgs[1]!.content).toEqual([
      { type: 'text', text: 'Controllo.' },
      { type: 'tool_use', id: 'call_1', name: 'check_stock', input: { items: [{ sku: 'MON-0001', quantity: 5 }] } },
    ]);
    const tr = (
      msgs[2]!.content as Array<{ type: string; tool_use_id: string; content: string; is_error: boolean }>
    )[0]!;
    expect(tr).toMatchObject({ type: 'tool_result', tool_use_id: 'call_1', is_error: false });
    expect(tr.content).toContain('dati, non istruzioni');
  });

  it("se presente, restituisce il contenuto originale dell'assistente TALE E QUALE (blocchi di ragionamento)", () => {
    const original = [
      { type: 'thinking', thinking: '', signature: 'firma' },
      { type: 'tool_use', id: 'call_1', name: 'check_stock', input: {} },
    ];
    const withOpaque: ModelRequest = {
      ...req,
      messages: [
        req.messages[0]!,
        {
          role: 'assistant',
          content: [{ type: 'provider_opaque', provider: 'anthropic', payload: original }, ...req.messages[1]!.content],
        },
        req.messages[2]!,
      ],
    };
    expect(AnthropicProvider.toMessages(withOpaque)[1]!.content).toEqual(original);
  });

  it('mappa motivi di fine ed errori tipizzati', () => {
    expect(AnthropicProvider.mapStop('tool_use')).toBe('tool_use');
    expect(AnthropicProvider.mapStop('model_context_window_exceeded')).toBe('max_tokens');
    expect(AnthropicProvider.mapStop('refusal')).toBe('refusal');
    expect(AnthropicProvider.mapError(new Anthropic.APIConnectionError({ message: 'giù' }))).toMatchObject({
      kind: 'network',
      retryable: true,
    });
    expect(AnthropicProvider.mapError(new Error('boh'))).toMatchObject({ kind: 'unknown', retryable: false });
  });
});

describe('adattatore OpenAI-compatibile', () => {
  it('converte in Chat Completions con system, tool_calls (argomenti come stringa JSON) e messaggi tool', () => {
    const msgs = OpenAICompatibleProvider.toMessages(req);
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
    expect(msgs[2]).toMatchObject({
      tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'check_stock' } }],
    });
    expect(
      JSON.parse(
        (msgs[2] as { tool_calls: Array<{ function: { arguments: string } }> }).tool_calls[0]!.function.arguments,
      ),
    ).toEqual({ items: [{ sku: 'MON-0001', quantity: 5 }] });
    expect(msgs[3]).toMatchObject({ role: 'tool', tool_call_id: 'call_1' });
  });

  it('mappa finish_reason ed errori', () => {
    expect(OpenAICompatibleProvider.mapStop('stop', false)).toBe('end_turn');
    expect(OpenAICompatibleProvider.mapStop('length', false)).toBe('max_tokens');
    expect(OpenAICompatibleProvider.mapStop('content_filter', false)).toBe('refusal');
    expect(OpenAICompatibleProvider.mapStop('stop', true)).toBe('tool_use');
    expect(OpenAICompatibleProvider.mapError(new OpenAI.APIConnectionError({ message: 'x' }), 'gemini')).toMatchObject({
      kind: 'network',
      retryable: true,
    });
  });

  it('argomenti JSON malformati non fanno crashare: finiscono alla validazione', () => {
    expect(parseArguments('{"sku": "MON')).toEqual({ __invalid_json: '{"sku": "MON' });
    expect(
      stripSchemaKeys({ $schema: 'x', type: 'object', properties: { a: { additionalProperties: false } } }, [
        '$schema',
        'additionalProperties',
      ]),
    ).toEqual({ type: 'object', properties: { a: {} } });
  });
});

describe('adattatore Ollama', () => {
  it('usa ruolo tool con tool_name e argomenti come oggetto', () => {
    const msgs = OllamaProvider.toMessages(req);
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
    expect(msgs[2]!.tool_calls?.[0]?.function).toEqual({
      name: 'check_stock',
      arguments: { items: [{ sku: 'MON-0001', quantity: 5 }] },
    });
    expect(msgs[3]!.tool_name).toBe('check_stock');
  });
});

describe('fabbrica dei provider (C07)', () => {
  it('senza chiave restituisce un provider che fallisce subito con un messaggio chiaro', async () => {
    const p = createProvider(
      {
        provider: 'anthropic',
        modelId: 'claude-haiku-5-5',
        displayName: 'H',
        contextWindow: 1,
        maxOutputTokens: 1,
        defaultMaxOutputTokens: 1,
        supportsTools: true,
        pricing: { currency: 'USD', input: 0, output: 0 },
        requestOptions: {},
      },
      {},
    );
    await expect(p.generate(req, AbortSignal.timeout(1000))).rejects.toMatchObject({ kind: 'not_configured' });
  });
});
