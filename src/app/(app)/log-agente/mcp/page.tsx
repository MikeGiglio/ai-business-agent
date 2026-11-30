import type { Metadata } from 'next';
import Link from 'next/link';
import { FilterCards, hrefWith, Pager } from '@/components/app/list-controls';
import { NavSelect } from '@/components/app/nav-select';
import { Code, Pill } from '@/components/app/primitives';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatMs, MCP_OUTCOME } from '@/lib/format';
import { getDb } from '@/server/db/client';
import { LogService, type McpFilter } from '@/server/logs/log-service';
import { TOOL_REGISTRY } from '@/server/mcp-server/registry';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Chiamate MCP' };

const FILTERS: Array<{ key: McpFilter; label: string }> = [
  { key: 'tutte', label: 'Tutte' },
  { key: 'riuscite', label: 'Riuscite' },
  { key: 'conferme', label: 'Anteprime da confermare' },
  { key: 'errori', label: 'Errori e rifiuti' },
];
const LIMIT = 50;

/**
 * CHIAMATE MCP — domanda: «Quali strumenti ha usato l'agente e con che esito?».
 * È il registro scritto DAL SERVER MCP (mcp_tool_executions): vale anche per chiamate di client esterni.
 */
export default async function McpLogPage({
  searchParams,
}: {
  searchParams: Promise<{ esito?: string; tool?: string; da?: string }>;
}) {
  const ctx = await pageSession();
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.esito)?.key ?? 'tutte';
  const tools = TOOL_REGISTRY.all().map((t) => t.name);
  const tool = tools.includes(sp.tool ?? '') ? sp.tool : undefined;
  const offset = Math.min(Math.max(Number(sp.da) || 0, 0), 5000);
  const logs = new LogService(getDb());
  const [counts, page] = await Promise.all([
    logs.mcpCounts(ctx),
    logs.listMcpCalls(ctx, { filter, tool, limit: LIMIT, offset }),
  ]);
  const current = { esito: filter === 'tutte' ? undefined : filter, tool };

  return (
    <>
      <p className="max-w-[72ch] text-muted-foreground">
        Ogni chiamata ricevuta dal server MCP in questa sessione, come l&apos;ha registrata il server stesso. Le
        anteprime delle scritture compaiono come «da confermare»: la scrittura vera è una seconda chiamata, dopo la tua
        approvazione.
      </p>
      <FilterCards
        label="Filtra per esito"
        items={FILTERS.map((f) => ({
          key: f.key,
          label: f.label,
          count: counts[f.key],
          href: hrefWith('/log-agente/mcp', current, { esito: f.key === 'tutte' ? undefined : f.key, da: undefined }),
          active: f.key === filter,
        }))}
      />
      <div className="flex justify-end">
        <NavSelect
          id="tool-log"
          label="Strumento"
          value={tool ?? ''}
          options={[
            {
              value: '',
              label: 'Tutti',
              href: hrefWith('/log-agente/mcp', current, { tool: undefined, da: undefined }),
            },
            ...tools.map((t) => ({
              value: t,
              label: t,
              href: hrefWith('/log-agente/mcp', current, { tool: t, da: undefined }),
            })),
          ]}
        />
      </div>
      <div className="flex flex-col gap-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ora</TableHead>
              <TableHead>Strumento</TableHead>
              <TableHead className="hidden lg:table-cell">Argomenti</TableHead>
              <TableHead>Esito</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Durata</TableHead>
              <TableHead className="hidden md:table-cell">
                <span className="sr-only">Esecuzione</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.calls.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={6} className="h-16 text-center text-muted-foreground">
                  {counts.tutte === 0
                    ? 'Il server MCP non ha ancora ricevuto chiamate in questa sessione.'
                    : 'Nessuna chiamata corrisponde ai filtri.'}
                </TableCell>
              </TableRow>
            )}
            {page.calls.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="text-muted-foreground">{formatDateTime(c.at)}</TableCell>
                <TableCell>
                  <Code>{c.tool}</Code>
                  <span className="block text-[12px] text-muted-foreground">
                    {c.access === 'write' ? 'scrittura' : 'lettura'}
                    {c.mode === 'preview' ? ', anteprima' : c.access === 'write' ? ', esecuzione' : ''}
                  </span>
                </TableCell>
                <TableCell className="hidden max-w-[320px] truncate font-mono text-[12px] text-muted-foreground lg:table-cell">
                  {JSON.stringify(c.arguments)}
                </TableCell>
                <TableCell>
                  <Pill tone={MCP_OUTCOME[c.outcome]?.tone ?? 'neutral'}>
                    {MCP_OUTCOME[c.outcome]?.label ?? c.outcome}
                  </Pill>
                  {c.errorCode && (
                    <span className="block font-mono text-[12px] text-muted-foreground">{c.errorCode}</span>
                  )}
                </TableCell>
                <TableCell className="num hidden text-right sm:table-cell">{formatMs(c.durationMs)}</TableCell>
                <TableCell className="hidden text-right md:table-cell">
                  {c.runId ? (
                    <Link
                      href={`/log-agente/${c.runId}`}
                      className="text-[13px] text-muted-foreground hover:text-foreground"
                    >
                      Esecuzione
                    </Link>
                  ) : (
                    <span className="text-[13px] text-muted-foreground">Client esterno</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager
          total={page.total}
          offset={offset}
          limit={LIMIT}
          noun="chiamata"
          hrefFor={(o) => hrefWith('/log-agente/mcp', current, { da: o ? String(o) : undefined })}
        />
      </div>
    </>
  );
}
