import 'server-only';
import { sql } from 'drizzle-orm';
import { configuredAiProviders, serverEnv } from '@/config/env';
import { DEFAULT_AGENT_LIMITS } from '@/config/defaults';
import { ConfirmationService } from '@/server/confirmation/confirmation-service';
import { getDb } from '@/server/db/client';
import { AgentHarness } from '@/server/harness/agent-harness';
import { McpToolGateway } from '@/server/mcp-client/mcp-tool-gateway';
import { providerBreaker } from '@/server/providers/circuit-breaker';
import { createProvider } from '@/server/providers/factory';
import { resolveModelConfig } from '@/server/providers/registry';
import { issueMcpToken } from '@/server/security/mcp-token';
import { pepperHash } from '@/server/security/session';
import { ScenarioRunner } from '@/server/testing/scenario-runner';
import { AgentApiService } from './agent-api-service';

/**
 * COMPOSIZIONE (composition root) dell'assistente nel server web: qui, e solo qui, si collegano
 * harness, client MCP, fornitori dei modelli e database. L'harness riceve tutto "dall'esterno" (ADR-004).
 *
 * Indirizzo del server MCP: SEMPRE quello configurato in APP_BASE_URL, mai ricavato dalla richiesta.
 * Usare l'intestazione Host della richiesta permetterebbe a un attaccante di far inviare il token MCP
 * a un server suo (SSRF / furto del token).
 */
let service: AgentApiService | undefined;

export function agentApi(): AgentApiService {
  if (service) return service;
  const env = serverEnv();
  const db = getDb();
  const mcpUrl = new URL('/api/mcp', env.APP_BASE_URL).toString();
  // Anteprime Vercel protette: l'harness chiama il proprio /api/mcp con l'header di bypass (da verificare in FASE 12).
  const extraHeaders: Record<string, string> = env.VERCEL_AUTOMATION_BYPASS_SECRET
    ? { 'x-vercel-protection-bypass': env.VERCEL_AUTOMATION_BYPASS_SECRET }
    : {};
  const providerEnv = {
    ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
    OPENAI_API_KEY: env.OPENAI_API_KEY,
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    OLLAMA_HOST: env.OLLAMA_HOST,
    OLLAMA_API_KEY: env.OLLAMA_API_KEY,
  };
  const harness = new AgentHarness({
    db,
    tokenSecret: env.MCP_TOKEN_SECRET,
    createGateway: (ctx, runId) =>
      new McpToolGateway({
        url: mcpUrl,
        extraHeaders,
        tokenProvider: () =>
          issueMcpToken(env.MCP_TOKEN_SECRET, { session: ctx, runId, scopes: ['tools:read', 'tools:write'] }),
      }),
    createProvider: (model) => providerBreaker.wrap(createProvider(model, providerEnv)),
    // Un run già avviato può riprendere anche se nel frattempo il modello è stato disattivato.
    resolveModel: (provider, modelId) => resolveModelConfig(db, provider, modelId, { allowDisabled: true }),
  });
  const configured = Object.entries(configuredAiProviders(env))
    .filter(([, ok]) => ok)
    .map(([p]) => p);
  service = new AgentApiService({
    db,
    harness,
    confirmations: new ConfirmationService(db, {
      tokenSecret: env.MCP_TOKEN_SECRET,
      ttlSeconds: DEFAULT_AGENT_LIMITS.confirmationTtlSeconds,
    }),
    configuredProviders: new Set(configured),
    allowMockProvider: false,
  });
  return service;
}

/**
 * Controllo reale del server MCP (pagina "Stato del sistema"): stesso percorso dell'harness, cioè HTTP verso
 * APP_BASE_URL/api/mcp con un token legato alla sessione, e `tools/list`. Misura il tempo e non lancia mai.
 */
export async function mcpSelfCheck(ctx: Parameters<typeof issueMcpToken>[1]['session']) {
  const env = serverEnv();
  const started = Date.now();
  const gateway = new McpToolGateway({
    url: new URL('/api/mcp', env.APP_BASE_URL).toString(),
    extraHeaders: env.VERCEL_AUTOMATION_BYPASS_SECRET
      ? { 'x-vercel-protection-bypass': env.VERCEL_AUTOMATION_BYPASS_SECRET }
      : {},
    tokenProvider: () => issueMcpToken(env.MCP_TOKEN_SECRET, { session: ctx, runId: null, scopes: ['tools:read'] }),
    timeoutMs: 8000,
  });
  try {
    const tools = await gateway.discover();
    return {
      ok: true as const,
      tools: tools.length,
      writes: tools.filter((t) => t.access === 'write').length,
      ms: Date.now() - started,
    };
  } catch {
    return { ok: false as const, tools: 0, writes: 0, ms: Date.now() - started };
  } finally {
    await gateway.close();
  }
}

/** Variabili dei fornitori lette dal server (mai esposte al browser): per la verifica della disponibilità. */
export function serverProviderEnv() {
  const env = serverEnv();
  return {
    ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
    OPENAI_API_KEY: env.OPENAI_API_KEY,
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    OLLAMA_HOST: env.OLLAMA_HOST,
    OLLAMA_API_KEY: env.OLLAMA_API_KEY,
  };
}

/** Controllo reale del database (pagina "Stato del sistema"): una query minima e il tempo di risposta. */
export async function dbSelfCheck() {
  const started = Date.now();
  try {
    await getDb().execute(sql`select 1`);
    return { ok: true as const, ms: Date.now() - started };
  } catch {
    return { ok: false as const, ms: Date.now() - started };
  }
}

let runner: ScenarioRunner | undefined;

/**
 * Esecutore degli scenari del Test Center nel server web: stesso harness, stesso server MCP via HTTP,
 * stessi fornitori della chat. I guasti simulati viaggiano nel token firmato e valgono solo nelle sandbox.
 */
export function scenarioRunner(): ScenarioRunner {
  if (runner) return runner;
  const env = serverEnv();
  const db = getDb();
  const mcpUrl = new URL('/api/mcp', env.APP_BASE_URL).toString();
  const extraHeaders: Record<string, string> = env.VERCEL_AUTOMATION_BYPASS_SECRET
    ? { 'x-vercel-protection-bypass': env.VERCEL_AUTOMATION_BYPASS_SECRET }
    : {};
  const vercelEnv = process.env.VERCEL_ENV;
  runner = new ScenarioRunner({
    db,
    tokenSecret: env.MCP_TOKEN_SECRET,
    hash: pepperHash,
    createGateway: (ctx, runId, faults) =>
      new McpToolGateway({
        url: mcpUrl,
        extraHeaders,
        tokenProvider: () =>
          issueMcpToken(env.MCP_TOKEN_SECRET, { session: ctx, runId, scopes: ['tools:read', 'tools:write'], faults }),
      }),
    createProvider: (model) => providerBreaker.wrap(createProvider(model, serverProviderEnv())),
    resolveModel: (provider, modelId) => resolveModelConfig(db, provider, modelId, { allowDisabled: true }),
    environment: vercelEnv === 'production' ? 'production' : vercelEnv === 'preview' ? 'preview' : 'local',
    gitSha: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_SHA ?? null,
  });
  return runner;
}
