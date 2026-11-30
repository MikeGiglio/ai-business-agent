// SPIKE FASE 01 — client MCP v2 via Streamable HTTP.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const URL_MCP = new URL(process.env.MCP_URL ?? 'http://localhost:3101/api/mcp');

async function connect(token?: string) {
  const transport = new StreamableHTTPClientTransport(URL_MCP, {
    requestInit: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
  });
  const client = new Client({ name: 'spike-harness', version: '0.0.1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(transport);
  return client;
}

const results: Record<string, unknown> = {};
const t0 = Date.now();
const client = await connect('spike-token');
results.connectMs = Date.now() - t0;

const t1 = Date.now();
const { tools } = await client.listTools();
results.listToolsMs = Date.now() - t1;
results.tools = tools.map((t) => ({ name: t.name, annotations: t.annotations, _meta: t._meta, inputSchema: t.inputSchema, hasOutputSchema: !!t.outputSchema }));

const t2 = Date.now();
const r = await client.callTool({ name: 'echo_meta', arguments: { text: 'ciao' }, _meta: { 'it.novadesk/confirmationToken': 'tok_123', 'it.novadesk/correlationId': 'run1:3' } });
results.callMs = Date.now() - t2;
results.echo = r.structuredContent;

try { results.invalid = await client.callTool({ name: 'echo_meta', arguments: { text: 'x' } }); } catch (e) { results.invalidThrown = String(e); }
try { results.businessError = await client.callTool({ name: 'always_fails', arguments: {} }); } catch (e) { results.businessThrown = String(e); }
try { results.thrown = await client.callTool({ name: 'throws', arguments: {} }); } catch (e) { results.thrownThrown = String(e); }
try { results.unknownTool = await client.callTool({ name: 'non_esiste', arguments: {} }); } catch (e) { results.unknownThrown = String(e); }
try { await connect(undefined).then((c) => c.listTools()); results.noAuth = 'NESSUN ERRORE (problema!)'; } catch (e) { results.noAuthThrown = String(e).slice(0, 200); }

console.log(JSON.stringify(results, null, 2));
process.exit(0);
