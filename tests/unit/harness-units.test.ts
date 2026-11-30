import { describe, expect, it } from 'vitest';
import { AI_MODEL_SEEDS } from '@/config/ai-models';
import { AgentLoop } from '@/server/harness/agent-loop';
import { CostEstimator } from '@/server/harness/cost-estimator';
import { ParameterValidator } from '@/server/harness/parameter-validator';
import { ToolCatalog } from '@/server/harness/tool-catalog';
import type { NormalizedMessage } from '@/server/providers/model-provider';

const haiku = AI_MODEL_SEEDS.find((m) => m.modelId === 'claude-haiku-5-5')!.pricing;
const sonnet = AI_MODEL_SEEDS.find((m) => m.modelId === 'claude-sonnet-5-5')!.pricing;
const gemini = AI_MODEL_SEEDS.find((m) => m.modelId === 'gemini-3.8-flash')!.pricing;

describe('CostEstimator', () => {
  it('Haiku 5.5: tariffa base fino a 100k token di prompt (0,10 / 0,50 $ per milione)', () => {
    const c = CostEstimator.actual(haiku, {
      inputTokens: 20_000,
      outputTokens: 1_000,
      cacheReadTokens: null,
      cacheWriteTokens: null,
      source: 'reported',
    });
    expect(c).toBeCloseTo((20_000 * 0.1 + 1_000 * 0.5) / 1e6, 9); // 0,0025 $
  });

  it('Haiku 5.5: oltre 100k token di prompt TUTTE le voci passano alla tariffa alta (0,50 / 2,50)', () => {
    const c = CostEstimator.actual(haiku, {
      inputTokens: 120_000,
      outputTokens: 1_000,
      cacheReadTokens: null,
      cacheWriteTokens: null,
      source: 'reported',
    });
    expect(c).toBeCloseTo((120_000 * 0.5 + 1_000 * 2.5) / 1e6, 9);
  });

  it('Sonnet 5.5 senza scaglioni; token assenti → costo null ("non disponibile"); modelli gratuiti → 0', () => {
    expect(
      CostEstimator.actual(sonnet, {
        inputTokens: 10_000,
        outputTokens: 500,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        source: 'reported',
      }),
    ).toBeCloseTo(0.025, 9);
    expect(
      CostEstimator.actual(sonnet, {
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        source: 'unavailable',
      }),
    ).toBeNull();
    expect(
      CostEstimator.actual(gemini, {
        inputTokens: 10_000,
        outputTokens: 500,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        source: 'reported',
      }),
    ).toBe(0);
    expect(CostEstimator.worstCase(gemini, 10_000, 2048)).toBe(0);
  });

  it('la stima prudente usa il massimo dei token in uscita', () => {
    expect(CostEstimator.worstCase(haiku, 10_000, 2048)).toBeCloseTo((10_000 * 0.1 + 2048 * 0.5) / 1e6, 9);
  });
});

describe('ParameterValidator (Ajv, JSON Schema 2020-12 scoperto via MCP)', () => {
  const v = new ParameterValidator([
    {
      name: 'check_stock',
      inputSchema: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                sku: { type: 'string', pattern: '^[A-Z]{3}-\\d{4}$' },
                quantity: { type: 'integer', minimum: 1 },
              },
              required: ['sku', 'quantity'],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    },
  ]);
  it('accetta argomenti validi e spiega campo per campo quelli non validi', () => {
    expect(v.validate('check_stock', { items: [{ sku: 'MON-0001', quantity: 5 }] })).toEqual({ ok: true });
    const bad = v.validate('check_stock', { items: [{ sku: 'monitor', quantity: -3 }], extra: true });
    expect(bad.ok).toBe(false);
    const messages = bad.ok ? [] : bad.issues.map((i) => `${i.path}: ${i.message}`);
    expect(messages.some((m) => m.includes('items.0.quantity') && m.includes('almeno 1'))).toBe(true);
    expect(messages.some((m) => m.includes('formato non valido'))).toBe(true);
    expect(messages.some((m) => m.includes('campo non previsto: extra'))).toBe(true);
  });
});

describe('ToolCatalog', () => {
  it('un tool sconosciuto è considerato di scrittura (prudenza)', () => {
    const c = new ToolCatalog([
      {
        name: 'get_order',
        title: null,
        description: 'x',
        inputSchema: {},
        outputSchema: null,
        access: 'read',
        requiresConfirmation: false,
        effects: null,
      },
    ]);
    expect(c.isWrite('get_order')).toBe(false);
    expect(c.isWrite('qualcosa')).toBe(true);
  });
});

describe('funzioni pure del ciclo', () => {
  const t = (role: NormalizedMessage['role'], content: NormalizedMessage['content'], runId = 'r1') => ({
    role,
    content,
    seq: 0,
    runId,
  });
  it("unresolvedToolCalls trova solo le chiamate dell'ultimo messaggio dell'assistente senza risultato", () => {
    const transcript = [
      t('user', [{ type: 'text', text: 'ciao' }]),
      t('assistant', [
        { type: 'tool_call', id: 'a', name: 'x', arguments: {} },
        { type: 'tool_call', id: 'b', name: 'y', arguments: {} },
      ]),
      t('tool', [{ type: 'tool_result', callId: 'a', name: 'x', ok: true, data: {} }]),
    ];
    expect(AgentLoop.unresolvedToolCalls(transcript).map((c) => c.id)).toEqual(['b']);
  });

  it("trailingToolErrors conta solo i guasti consecutivi (non i rifiuti dell'utente)", () => {
    const err = (code: string) =>
      t('tool', [{ type: 'tool_result', callId: code, name: 'x', ok: false, error: { code, message: '' } }]);
    expect(AgentLoop.trailingToolErrors([err('TOOL_NOT_FOUND'), err('VALIDATION_ERROR')], 'r1')).toBe(2);
    expect(AgentLoop.trailingToolErrors([err('TOOL_NOT_FOUND'), err('USER_REJECTED')], 'r1')).toBe(0);
  });
});
