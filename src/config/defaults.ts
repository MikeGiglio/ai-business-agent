/**
 * Valori predefiniti delle impostazioni globali (tabella `app_settings`), modificabili dall'amministratore.
 * Riferimenti: docs/01-architettura/harness-e-hitl.md §4 e docs/01-architettura/sicurezza.md §3.
 */

export interface AgentLimits {
  maxIterationsDefault: number;
  /** Limite massimo che l'operatore non può superare. */
  maxIterationsCap: number;
  runTimeoutMs: number;
  modelCallTimeoutMs: number;
  toolCallTimeoutMs: number;
  maxTokensPerRun: number;
  maxWritesPerRun: number;
  maxConsecutiveToolErrors: number;
  maxIdenticalCalls: number;
  confirmationTtlSeconds: number;
  leaseSeconds: number;
  maxUserMessageChars: number;
}

export interface BudgetLimits {
  globalMonthlyUsd: number;
  accessCodeMonthlyUsd: number;
  sessionUsd: number;
  runUsd: number;
  reservationTtlSeconds: number;
}

export interface RateLimits {
  accessCodeAttemptsPer15Min: number;
  runsPerSessionPerHour: number;
  runsPerSessionPerDay: number;
  mcpCallsPerSessionPerMinute: number;
}

export const DEFAULT_AGENT_LIMITS: AgentLimits = {
  maxIterationsDefault: 8,
  maxIterationsCap: 15,
  runTimeoutMs: 240_000,
  modelCallTimeoutMs: 60_000,
  toolCallTimeoutMs: 15_000,
  maxTokensPerRun: 60_000,
  maxWritesPerRun: 3,
  maxConsecutiveToolErrors: 3,
  maxIdenticalCalls: 3,
  confirmationTtlSeconds: 600,
  leaseSeconds: 60,
  maxUserMessageChars: 2000,
};

export const DEFAULT_BUDGET_LIMITS: BudgetLimits = {
  globalMonthlyUsd: 10,
  accessCodeMonthlyUsd: 5,
  sessionUsd: 2,
  runUsd: 0.05,
  reservationTtlSeconds: 300,
};

export const DEFAULT_RATE_LIMITS: RateLimits = {
  accessCodeAttemptsPer15Min: 5,
  runsPerSessionPerHour: 20,
  runsPerSessionPerDay: 100,
  mcpCallsPerSessionPerMinute: 120,
};

export const DEMO_SESSION_TTL_DAYS = 7;
/** Accesso libero (senza codice): sessioni attive contemporanee e nuove sessioni al giorno per indirizzo. */
export const OPEN_ACCESS_MAX_ACTIVE_SESSIONS = 200;
export const OPEN_ACCESS_DAILY_SESSIONS_PER_IP = 20;
export const TEST_SANDBOX_TTL_DAYS = 30;

export const SETTING_KEYS = {
  aiEnabled: 'ai.enabled',
  enabledProviders: 'ai.enabled_providers',
  agentLimits: 'agent.limits',
  budgetLimits: 'budget.limits',
  rateLimits: 'rate.limits',
} as const;
