/**
 * Impostazioni globali (tabella app_settings) con i valori predefiniti come rete di sicurezza:
 * se una chiave manca o è incompleta, si usano i default di src/config/defaults.ts.
 */
import { eq, inArray } from 'drizzle-orm';
import {
  DEFAULT_AGENT_LIMITS,
  DEFAULT_BUDGET_LIMITS,
  DEFAULT_RATE_LIMITS,
  SETTING_KEYS,
  type AgentLimits,
  type BudgetLimits,
  type RateLimits,
} from '@/config/defaults';
import type { DbOrTx } from '@/server/db/connection';
import { appSettings } from '@/server/db/schema';

export interface EffectiveSettings {
  aiEnabled: boolean;
  enabledProviders: string[];
  agentLimits: AgentLimits;
  budgetLimits: BudgetLimits;
  rateLimits: RateLimits;
}

export class SettingsService {
  constructor(private readonly db: DbOrTx) {}

  async getAll(): Promise<EffectiveSettings> {
    const rows = await this.db
      .select()
      .from(appSettings)
      .where(inArray(appSettings.key, Object.values(SETTING_KEYS)));
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      aiEnabled: (map.get(SETTING_KEYS.aiEnabled) as boolean | undefined) ?? true,
      enabledProviders: (map.get(SETTING_KEYS.enabledProviders) as string[] | undefined) ?? [
        'anthropic',
        'openai',
        'gemini',
        'ollama',
      ],
      agentLimits: { ...DEFAULT_AGENT_LIMITS, ...((map.get(SETTING_KEYS.agentLimits) as Partial<AgentLimits>) ?? {}) },
      budgetLimits: {
        ...DEFAULT_BUDGET_LIMITS,
        ...((map.get(SETTING_KEYS.budgetLimits) as Partial<BudgetLimits>) ?? {}),
      },
      rateLimits: { ...DEFAULT_RATE_LIMITS, ...((map.get(SETTING_KEYS.rateLimits) as Partial<RateLimits>) ?? {}) },
    };
  }

  /** Solo amministratore (il controllo del ruolo avviene nel livello API). */
  async set(key: (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS], value: unknown, updatedBy: string | null) {
    await this.db
      .insert(appSettings)
      .values({ key, value, updatedBy })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy, updatedAt: new Date() } });
  }

  async getRaw(key: string) {
    const [row] = await this.db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
    return row?.value;
  }
}
