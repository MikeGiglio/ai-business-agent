/**
 * Prova end-to-end dell'endpoint MCP REALE in esecuzione (rete vera, Next.js): crea una sessione CLI,
 * emette un token MCP, si collega con il client MCP, elenca i tool e invoca due letture e un'anteprima di scrittura.
 * Uso (con `npm run dev` attivo): npm run mcp:smoke   [-- --url http://localhost:3210/api/mcp]
 * L'output viene salvato in docs/evidence/ come evidenza della FASE 05.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { createDatabase } from '../src/server/db/connection';
import { users } from '../src/server/db/schema';
import { McpToolGateway } from '../src/server/mcp-client/mcp-tool-gateway';
import { issueMcpToken } from '../src/server/security/mcp-token';
import { DemoSessionService } from '../src/server/services/demo-session-service';
import { requireEnv } from './_env';

const url = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]!
  : `${process.env.APP_BASE_URL ?? 'http://localhost:3210'}/api/mcp`;
const { db, pool } = createDatabase(requireEnv('DATABASE_URL'), { max: 2 });
const pepper = requireEnv('SESSION_PEPPER');
const secret = requireEnv('MCP_TOKEN_SECRET');

try {
  const [u] = await db
    .insert(users)
    .values({ role: 'operator', displayName: 'Prova MCP (CLI)' })
    .returning({ id: users.id });
  const s = await new DemoSessionService(db, (v) => createHmac('sha256', pepper).update(v).digest('hex')).createForUser(
    u!.id,
    'cli',
  );
  const session = {
    sessionId: s.sessionId,
    userId: u!.id,
    role: 'operator' as const,
    kind: 'cli' as const,
    accessCodeId: null,
  };
  const gateway = new McpToolGateway({
    url,
    tokenProvider: () => issueMcpToken(secret, { session, runId: null, scopes: ['tools:read', 'tools:write'] }),
  });

  const t0 = Date.now();
  const tools = await gateway.discover();
  const discoverMs = Date.now() - t0;
  const t1 = Date.now();
  const search = await gateway.call('search_products', { query: 'monitor 27', in_stock_only: true });
  const searchMs = Date.now() - t1;
  const stock = await gateway.call('check_stock', { items: [{ sku: 'MON-0001', quantity: 5 }] });
  const preview = await gateway.call(
    'create_order',
    { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 5 }] },
    { mode: 'preview' },
  );
  const direct = await gateway.call('create_order', {
    customer_code: 'CUS-00017',
    items: [{ sku: 'MON-0001', quantity: 5 }],
  });
  await gateway.close();

  const evidence = {
    executed_at: new Date().toISOString(),
    endpoint: url,
    protocol: '2026-07-28',
    discover_ms: discoverMs,
    tools: tools.map((t) => ({ name: t.name, access: t.access, requires_confirmation: t.requiresConfirmation })),
    search_products: {
      ms: searchMs,
      kind: search.kind,
      skus: search.kind === 'ok' ? (search.data.items as Array<{ sku: string }>).map((i) => i.sku) : null,
    },
    check_stock: stock.kind === 'ok' ? stock.data : stock,
    create_order_preview:
      preview.kind === 'confirmation_required'
        ? { kind: preview.kind, confirmation_id: preview.confirmationId, totals: preview.preview.totals }
        : preview,
    create_order_without_confirmation: direct.kind === 'error' ? direct.error : direct,
  };
  // Cartella di lavoro ignorata da git (FASE 14): per un'evidenza di fase, SMOKE_DIR=docs/evidence/fase-XX.
  const dir = process.env.SMOKE_DIR ?? '.playwright/smoke';
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/mcp-smoke.json`, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  await pool.end();
}
