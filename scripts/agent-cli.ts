/**
 * INTERFACCIA A RIGA DI COMANDO dell'harness (la traccia ammette "riga di comando o web": il progetto le ha entrambe).
 * Parla con il server MCP via HTTP vero (serve `npm run dev` attivo) e chiede la conferma nel terminale.
 *
 * Uso:
 *   npm run agent                                   modello predefinito del catalogo (ai_models)
 *   npm run agent -- --provider ollama --model qwen3.5:4b
 *   npm run agent -- --provider mock --script tests/fixtures/mock-scripts/ts06.json   (risposte SIMULATE, dichiarate)
 * Comandi: /esci  /reset (ripristina i dati della sessione CLI)
 */
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { DEFAULT_AGENT_LIMITS } from '../src/config/defaults';
import { ConfirmationService } from '../src/server/confirmation/confirmation-service';
import { createDatabase } from '../src/server/db/connection';
import { users } from '../src/server/db/schema';
import { AgentHarness, type RunOutcome } from '../src/server/harness/agent-harness';
import type { RunEvent, RunEventSink } from '../src/server/harness/events';
import { McpToolGateway } from '../src/server/mcp-client/mcp-tool-gateway';
import { createProvider } from '../src/server/providers/factory';
import { MockProvider, type MockStep } from '../src/server/providers/mock-provider';
import { resolveModelConfig } from '../src/server/providers/registry';
import { issueMcpToken } from '../src/server/security/mcp-token';
import { DemoSessionService } from '../src/server/services/demo-session-service';
import { SettingsService } from '../src/server/services/settings-service';
import { requireEnv } from './_env';

const arg = (name: string) =>
  process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : undefined;
const providerArg = arg('provider');
const modelArg = arg('model');
const scriptArg = arg('script');
const mcpUrl = arg('url') ?? `${process.env.APP_BASE_URL ?? 'http://localhost:3210'}/api/mcp`;

const { db, pool } = createDatabase(requireEnv('DATABASE_URL'), { max: 3 });
const secret = requireEnv('MCP_TOKEN_SECRET');
const pepper = requireEnv('SESSION_PEPPER');
const hash = (v: string) => createHmac('sha256', pepper).update(v).digest('hex');
const sessions = new DemoSessionService(db, hash);
const confirmations = new ConfirmationService(db, {
  tokenSecret: secret,
  ttlSeconds: DEFAULT_AGENT_LIMITS.confirmationTtlSeconds,
});
const env = {
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  OLLAMA_HOST: process.env.OLLAMA_HOST,
  OLLAMA_API_KEY: process.env.OLLAMA_API_KEY,
};

const gray = (s: string) => `\x1b[90m${s}\x1b[0m`;
const sink: RunEventSink = {
  emit(e: RunEvent) {
    if (e.type !== 'step') return;
    const p = e.step.payload as Record<string, unknown>;
    if (e.step.type === 'model_response') {
      const u = p.usage as { inputTokens: number | null; outputTokens: number | null };
      console.log(
        gray(
          `  · modello: ${String(p.stop_reason)} — token ${u?.inputTokens ?? 'n/d'} in / ${u?.outputTokens ?? 'n/d'} out, costo stimato ${p.cost_usd ?? 'n/d'} $ (${e.step.durationMs} ms)`,
        ),
      );
    } else if (e.step.type === 'tool_call' && e.step.status === 'started') {
      console.log(
        gray(`  · MCP → ${String(p.tool)}${p.mode === 'preview' ? ' (anteprima)' : ''} ${JSON.stringify(p.arguments)}`),
      );
    } else if (e.step.type === 'tool_result') {
      console.log(
        gray(
          `  · MCP ← ${String(p.tool)}: ${e.step.status === 'failed' ? `ERRORE ${JSON.stringify((p.error as { code?: string })?.code)}` : 'ok'} (${e.step.durationMs} ms)`,
        ),
      );
    } else if (e.step.type === 'tool_validation') {
      console.log(gray(`  · validazione fallita: ${JSON.stringify(p.issues ?? p.reason)}`));
    }
  },
};

try {
  const [u] = await db
    .insert(users)
    .values({ role: 'operator', displayName: 'Operatore CLI' })
    .returning({ id: users.id });
  const s = await sessions.createForUser(u!.id, 'cli');
  const ctx = {
    sessionId: s.sessionId,
    userId: u!.id,
    role: 'operator' as const,
    kind: 'cli' as const,
    accessCodeId: null,
  };
  const settings = await new SettingsService(db).getAll();
  const model =
    providerArg === 'mock'
      ? {
          provider: 'mock' as const,
          modelId: 'mock-scripted',
          displayName: 'Mock (SIMULATO)',
          contextWindow: 100_000,
          maxOutputTokens: 4096,
          defaultMaxOutputTokens: 1024,
          supportsTools: true,
          pricing: { currency: 'USD' as const, input: 0, output: 0, free: true },
          requestOptions: {},
        }
      : await resolveModelConfig(db, providerArg, modelArg);
  const mockScript = scriptArg ? (JSON.parse(readFileSync(scriptArg, 'utf8')) as MockStep[]) : [];
  const provider = model.provider === 'mock' ? new MockProvider(mockScript) : createProvider(model, env);
  const harness = new AgentHarness({
    db,
    tokenSecret: secret,
    createGateway: (c, runId) =>
      new McpToolGateway({
        url: mcpUrl,
        tokenProvider: () => issueMcpToken(secret, { session: c, runId, scopes: ['tools:read', 'tools:write'] }),
      }),
    createProvider: () => provider,
    resolveModel: async () => model,
  });

  console.log(`\nAI Business Agent — CLI · modello: ${model.displayName} · server MCP: ${mcpUrl}`);
  console.log("NovaDesk S.r.l. è un'impresa fittizia; i dati sono sintetici. Scrivi /esci per uscire.\n");
  // Le righe vengono messe in coda: funziona sia digitando sia con input da pipe (usato per le evidenze).
  const rl = createInterface({ input: process.stdin, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (prompt: string): Promise<string | null> => {
    process.stdout.write(prompt);
    const next = await lines.next();
    if (next.done) return null;
    if (!process.stdin.isTTY)
      process.stdout.write(`${next.value}
`);
    return next.value;
  };
  let conversationId: string | null = null;

  const handle = async (out: RunOutcome): Promise<void> => {
    conversationId = out.conversationId;
    if (out.status === 'awaiting_confirmation' && out.pendingConfirmation) {
      console.log(`\n⚠️  Conferma richiesta per ${out.pendingConfirmation.toolName}. Anteprima calcolata dal server:`);
      console.log(JSON.stringify(out.pendingConfirmation.preview, null, 2));
      const answer = ((await ask('Confermi questa operazione? (s/N) ')) ?? '').trim().toLowerCase();
      const decision = answer === 's' || answer === 'si' || answer === 'sì' ? 'approve' : 'reject';
      const d = await confirmations.decide(ctx, out.pendingConfirmation.confirmationId, decision, 'user');
      console.log(gray(`  · decisione registrata: ${d.status}${d.reason ? ` (${d.reason})` : ''}`));
      return handle(await harness.resume(ctx, out.runId, sink));
    }
    console.log(`\nAssistente: ${out.finalText ?? '(nessuna risposta)'}`);
    console.log(
      gray(
        `  [stato: ${out.status} · arresto: ${out.stopReason} · iterazioni: ${out.iterations} · token: ${out.inputTokens} in / ${out.outputTokens} out · costo stimato: ${out.costUsd.toFixed(6)} $]\n`,
      ),
    );
  };

  for (;;) {
    const line = ((await ask('Tu: ')) ?? '/esci').trim();
    if (!line) continue;
    if (line === '/esci') break;
    if (line === '/reset') {
      const r = await sessions.reset(ctx);
      console.log(gray(`  · dati della sessione ripristinati (${r.orders} ordini)`));
      continue;
    }
    try {
      await handle(
        await harness.startRun(
          ctx,
          {
            text: line,
            conversationId,
            clientRequestId: randomUUID(),
            trigger: 'cli',
            model,
            limits: settings.agentLimits,
            budgetLimits: settings.budgetLimits,
          },
          sink,
        ),
      );
    } catch (e) {
      console.log(`Errore: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  rl.close();
} finally {
  await pool.end();
}
