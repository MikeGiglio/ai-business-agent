import { and, eq, sql } from 'drizzle-orm';
import type { Metadata } from 'next';
import { z } from 'zod';
import { Code, Page, PageHeader, Panel, Pill } from '@/components/app/primitives';
import { formatInt, formatMs } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { mcpToolExecutions } from '@/server/db/schema';
import { TOOL_REGISTRY } from '@/server/mcp-server/registry';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Strumenti MCP' };

const json = (v: unknown) => JSON.stringify(v, null, 2);

/**
 * STRUMENTI MCP (requisiti U13 e D3) — domanda: «Cosa può fare l'agente, e con quali regole?».
 * Tutto è letto DAL REGISTRO dei tool del server (lo stesso che risponde a tools/list): niente può divergere dal codice.
 * Accanto a ogni tool, quante volte è stato chiamato in questa sessione.
 */
export default async function McpToolsPage() {
  const ctx = await pageSession();
  const tools = TOOL_REGISTRY.all();
  const usage = await getDb()
    .select({
      tool: mcpToolExecutions.toolName,
      calls: sql<number>`count(*)::int`,
      errors: sql<number>`count(*) filter (where ${mcpToolExecutions.outcome} not in ('success', 'confirmation_required', 'idempotent_replay'))::int`,
      avgMs: sql<number>`coalesce(round(avg(${mcpToolExecutions.durationMs})), 0)::int`,
    })
    .from(mcpToolExecutions)
    .where(and(eq(mcpToolExecutions.sessionId, ctx.sessionId)))
    .groupBy(mcpToolExecutions.toolName);
  const byTool = new Map(usage.map((u) => [u.tool, u]));
  const writes = tools.filter((t) => t.access === 'write').length;

  return (
    <Page>
      <PageHeader
        title="Strumenti MCP"
        finding={`${tools.length} strumenti esposti dal server MCP (POST /api/mcp, protocollo 2026-07-28): ${tools.length - writes} di lettura e ${writes} di scrittura. Le scritture richiedono sempre la tua conferma, anche se chiamate direttamente.`}
      />
      <div className="flex flex-col gap-4">
        {tools.map((t) => {
          const u = byTool.get(t.name);
          return (
            <Panel
              key={t.name}
              id={`tool-${t.name}`}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <Code className="text-[15px]">{t.name}</Code>
                  <span className="font-normal text-muted-foreground">{t.title}</span>
                </span>
              }
              actions={
                t.access === 'write' ? (
                  <Pill tone="warning">Scrittura · conferma obbligatoria</Pill>
                ) : (
                  <Pill>Lettura</Pill>
                )
              }
            >
              <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
                <div className="flex flex-col gap-3">
                  <p>{t.description}</p>
                  <p className="text-muted-foreground">
                    <span className="text-foreground">Effetti sui dati: </span>
                    {t.effects}
                  </p>
                  <details>
                    <summary className="cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">
                      Schema JSON di ingresso
                    </summary>
                    <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-raised p-3 font-mono text-[13px] leading-5">
                      {json(z.toJSONSchema(t.inputSchema, { io: 'input', unrepresentable: 'any' }))}
                    </pre>
                  </details>
                </div>
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="text-[12px] text-muted-foreground">Esempio di argomenti</p>
                    <pre className="mt-1 overflow-auto rounded-md bg-raised p-3 font-mono text-[13px] leading-5">
                      {json(t.example)}
                    </pre>
                  </div>
                  <dl className="num grid grid-cols-3 gap-2 text-[12px]">
                    <div>
                      <dt className="text-muted-foreground">Chiamate</dt>
                      <dd className={u ? '' : 'text-muted-foreground'}>{formatInt(u?.calls ?? 0)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Errori</dt>
                      <dd className={u?.errors ? 'text-negative' : 'text-muted-foreground'}>
                        {formatInt(u?.errors ?? 0)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Tempo medio</dt>
                      <dd className={u ? '' : 'text-muted-foreground'}>{u ? formatMs(u.avgMs) : '—'}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            </Panel>
          );
        })}
      </div>
    </Page>
  );
}
