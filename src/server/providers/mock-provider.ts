/**
 * PROVIDER SIMULATO e deterministico, usato SOLO per i test automatici del ciclo agentico e per dimostrazioni
 * dichiarate come simulate. Non è un modello: restituisce risposte scritte in anticipo (uno "script").
 * Serve a verificare ogni ramo del ciclo (condizioni di arresto, errori, conferme) senza costi e senza casualità.
 */
import type { ContentBlock, ModelProvider, ModelRequest, ModelResponse, ModelStopReason } from './model-provider';
import { ProviderError } from './model-provider';

export type MockStep =
  | { text: string; stopReason?: ModelStopReason; usage?: { input: number; output: number } }
  | {
      toolCalls: Array<{ name: string; arguments: Record<string, unknown>; id?: string }>;
      text?: string;
      usage?: { input: number; output: number };
    }
  | { error: { kind: ProviderError['kind']; message: string; retryable: boolean } }
  | { delayMs: number; then: MockStep };

/** Lo script può essere una lista di passi oppure una funzione che sceglie la risposta guardando la richiesta. */
export type MockScript = MockStep[] | ((request: ModelRequest, callIndex: number) => MockStep);

export class MockProvider implements ModelProvider {
  readonly id = 'mock';
  /** Richieste ricevute: i test le ispezionano (es. per verificare cosa ha visto il "modello"). */
  readonly requests: ModelRequest[] = [];
  private calls = 0;

  constructor(private readonly script: MockScript) {}

  get callCount(): number {
    return this.calls;
  }

  async generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
    const index = this.calls++;
    this.requests.push(structuredClone(request));
    let step: MockStep | undefined =
      typeof this.script === 'function' ? this.script(request, index) : this.script[index];
    if (!step) step = { text: 'Fine dello script simulato.' };
    const started = Date.now();
    while ('delayMs' in step) {
      const s: { delayMs: number; then: MockStep } = step;
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, s.delayMs);
        signal.addEventListener('abort', () => {
          clearTimeout(t);
          reject(new ProviderError('timeout', 'Richiesta al modello interrotta per timeout', true));
        });
      });
      step = s.then;
    }
    if ('error' in step) throw new ProviderError(step.error.kind, step.error.message, step.error.retryable);
    const content: ContentBlock[] = [];
    if ('text' in step && step.text) content.push({ type: 'text', text: step.text });
    let stopReason: ModelStopReason = 'end_turn';
    if ('toolCalls' in step) {
      step.toolCalls.forEach((c, i) =>
        content.push({
          type: 'tool_call',
          id: c.id ?? `mock_call_${index}_${i}`,
          name: c.name,
          arguments: c.arguments,
        }),
      );
      stopReason = 'tool_use';
    } else if ('stopReason' in step && step.stopReason) {
      stopReason = step.stopReason;
    }
    const usage = step.usage ?? { input: 500 + index * 100, output: 50 };
    return {
      content,
      stopReason,
      usage: {
        inputTokens: usage.input,
        outputTokens: usage.output,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        source: 'reported',
      },
      latencyMs: Date.now() - started,
      modelId: request.model,
    };
  }
}
