/**
 * TOKEN TRACKING e COST ESTIMATION.
 *
 * - worstCase(): stima PRUDENTE del costo massimo di una chiamata, usata per PRENOTARE il budget prima di chiamare
 *   il modello (C02). Sovrastima di proposito: token d'ingresso ≈ caratteri / 3 e token d'uscita = massimo consentito.
 * - actual(): costo STIMATO a partire dai token restituiti dal fornitore e dal listino in `ai_models`.
 *   Se il fornitore non restituisce i token, il costo è `null` ("non disponibile"), mai 0 inventato (C09).
 * Prezzi in USD per milione di token; gestisce gli scaglioni (es. Claude Haiku 5.5 sopra 100.000 token di prompt).
 */
import type { ModelPricing } from '@/server/providers/model-config';
import type { ModelUsage, NormalizedMessage, ToolSpec } from '@/server/providers/model-provider';

const PER_MILLION = 1_000_000;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export class CostEstimator {
  /** Stima dei token d'ingresso: (caratteri di system + messaggi + schemi dei tool) / 3, arrotondata per eccesso. */
  static estimatePromptTokens(system: string, messages: NormalizedMessage[], tools: ToolSpec[]): number {
    const chars = system.length + JSON.stringify(messages).length + JSON.stringify(tools).length;
    return Math.ceil(chars / 3);
  }

  private static rates(pricing: ModelPricing, promptTokens: number) {
    const tier = [...(pricing.tiers ?? [])]
      .sort((a, b) => b.whenPromptTokensAbove - a.whenPromptTokensAbove)
      .find((t) => promptTokens > t.whenPromptTokensAbove);
    return {
      input: tier?.input ?? pricing.input,
      output: tier?.output ?? pricing.output,
      cacheRead: tier?.cacheRead ?? pricing.cacheRead ?? pricing.input,
      cacheWrite: tier?.cacheWrite5m ?? pricing.cacheWrite5m ?? pricing.input,
    };
  }

  /** Costo massimo plausibile della prossima chiamata (per la prenotazione del budget). */
  static worstCase(pricing: ModelPricing, promptTokens: number, maxOutputTokens: number): number {
    if (pricing.free) return 0;
    const r = CostEstimator.rates(pricing, promptTokens);
    return round6((promptTokens * r.input + maxOutputTokens * r.output) / PER_MILLION);
  }

  /** Costo stimato a consuntivo dai token reali; null se i token non sono disponibili. */
  static actual(pricing: ModelPricing, usage: ModelUsage): number | null {
    if (pricing.free) return 0;
    if (usage.inputTokens === null || usage.outputTokens === null) return null;
    const cacheRead = usage.cacheReadTokens ?? 0;
    const cacheWrite = usage.cacheWriteTokens ?? 0;
    const promptTotal = usage.inputTokens + cacheRead + cacheWrite;
    const r = CostEstimator.rates(pricing, promptTotal);
    return round6(
      (usage.inputTokens * r.input +
        usage.outputTokens * r.output +
        cacheRead * r.cacheRead +
        cacheWrite * r.cacheWrite) /
        PER_MILLION,
    );
  }
}
