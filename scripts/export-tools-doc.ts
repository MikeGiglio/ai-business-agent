/**
 * Genera docs/tools/README.md (documentazione dei tool MCP, requisito D3 della traccia) DIRETTAMENTE dal registro
 * dei tool: nome, descrizione, tipo lettura/scrittura, annotazioni, schema JSON di ingresso e di uscita,
 * effetti sui dati ed esempio di invocazione. Così la documentazione non può divergere dal codice.
 * Uso: npm run docs:tools
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { TOOL_REGISTRY } from '../src/server/mcp-server/registry';

const json = (v: unknown) => '```json\n' + JSON.stringify(v, null, 2) + '\n```';
const lines: string[] = [
  '# Documentazione dei tool MCP — NovaDesk',
  '',
  '> Generata automaticamente da `scripts/export-tools-doc.ts` a partire da `src/server/mcp-server/registry.ts`. Non modificare a mano: `npm run docs:tools`.',
  '',
  'Server: `POST /api/mcp` · protocollo MCP **2026-07-28** (senza stato) · autenticazione `Authorization: Bearer <JWT>`.',
  '',
  '| Tool | Tipo | Conferma umana | Titolo |',
  '|---|---|---|---|',
  ...TOOL_REGISTRY.all().map(
    (t) =>
      `| \`${t.name}\` | ${t.access === 'write' ? '✏️ scrittura' : '👁 lettura'} | ${t.access === 'write' ? 'obbligatoria' : '—'} | ${t.title} |`,
  ),
  '',
  '## Errori comuni a tutti i tool',
  '',
  'Risultato con `isError: true` e `structuredContent = { "error": { "code", "message", "retryable", "details?" } }`.',
  'Codici: `VALIDATION_ERROR`, `NOT_FOUND`, `AMBIGUOUS_MATCH`, `INSUFFICIENT_STOCK`, `INVALID_STATE`, `CONFIRMATION_REQUIRED`, `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_STALE`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`.',
  '',
  "## Metadati `_meta` della richiesta (impostati solo dall'harness, mai dal modello)",
  '',
  '| Chiave | Significato |',
  '|---|---|',
  '| `it.novadesk/mode` | `preview` (anteprima + richiesta di conferma) o `execute` |',
  "| `it.novadesk/confirmationId` | Id della conferma approvata dall'utente |",
  '| `it.novadesk/confirmationToken` | Token monouso della conferma (HMAC con il segreto del server) |',
  "| `it.novadesk/correlationId` | `<run_id>:<passo>` per collegare log dell'harness e log del server |",
  '',
];

for (const t of TOOL_REGISTRY.all()) {
  lines.push(
    `## \`${t.name}\` — ${t.title}`,
    '',
    `**Tipo:** ${t.access === 'write' ? "scrittura (richiede conferma esplicita dell'utente)" : 'lettura'}`,
    '',
    `**Descrizione (vista dal modello):** ${t.description}`,
    '',
    `**Effetti sui dati:** ${t.effects}`,
    '',
    `**Annotazioni MCP:** \`${JSON.stringify(t.annotations)}\``,
    '',
    '**Esempio di invocazione (`arguments`):**',
    '',
    json(t.example),
    '',
    '<details><summary>Schema JSON di ingresso</summary>',
    '',
    json(z.toJSONSchema(t.inputSchema, { io: 'input', unrepresentable: 'any' })),
    '',
    '</details>',
    '',
    '<details><summary>Schema JSON di uscita</summary>',
    '',
    json(z.toJSONSchema(t.outputSchema, { io: 'output', unrepresentable: 'any' })),
    '',
    '</details>',
    '',
  );
}

mkdirSync('docs/tools', { recursive: true });
writeFileSync('docs/tools/README.md', lines.join('\n'));
console.log(`✅ docs/tools/README.md generato (${TOOL_REGISTRY.all().length} tool).`);
