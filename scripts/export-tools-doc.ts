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

// ── Versione compatta per l'appendice dell'elaborato (limite di parole): stessi dati, schemi in forma breve ──
type Schema = {
  type?: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: unknown[];
  anyOf?: Schema[];
  oneOf?: Schema[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  default?: unknown;
  const?: unknown;
};
const typeOf = (s: Schema): string => {
  if (s.enum) return s.enum.map(String).join(' | ');
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.anyOf || s.oneOf) return (s.anyOf ?? s.oneOf ?? []).map(typeOf).join(' o ');
  if (s.type === 'array') return `${s.items ? typeOf(s.items) : 'valore'}[]`;
  if (s.type === 'object' && s.properties) return `{${Object.keys(s.properties).join(', ')}}`;
  return Array.isArray(s.type) ? s.type.join(' o ') : (s.type ?? 'valore');
};
const limits = (s: Schema): string => {
  const out: string[] = [];
  if (s.minLength !== undefined || s.maxLength !== undefined) out.push(`${s.minLength ?? 0}–${s.maxLength ?? '∞'} car.`);
  if (s.minimum !== undefined || s.maximum !== undefined) out.push(`${s.minimum ?? '−∞'}–${s.maximum ?? '∞'}`);
  if (s.minItems !== undefined || s.maxItems !== undefined) out.push(`${s.minItems ?? 0}–${s.maxItems ?? '∞'} elementi`);
  if (s.default !== undefined) out.push(`predefinito ${JSON.stringify(s.default)}`);
  return out.length ? ` (${out.join(', ')})` : '';
};
const inputLine = (s: Schema): string =>
  Object.entries(s.properties ?? {})
    .map(([k, v]) => `\`${k}\`${s.required?.includes(k) ? '*' : ''}: ${typeOf(v)}${limits(v)}`)
    .join('; ');
const outputLine = (s: Schema): string => {
  const variants = s.anyOf ?? s.oneOf;
  if (variants) return variants.map((v, i) => `forma ${i + 1}: ${outputLine(v)}`).join(' — ');
  return Object.entries(s.properties ?? {})
    .map(([k, v]) => (v.type === 'array' && v.items?.properties ? `\`${k}[]\` ${typeOf(v.items)}` : v.type === 'object' && v.properties ? `\`${k}\` ${typeOf(v)}` : `\`${k}\``))
    .join(', ');
};
const compact: string[] = [
  "Server `POST /api/mcp`, protocollo MCP 2026-07-28, autenticazione `Authorization: Bearer <JWT>`. Nei parametri l'asterisco indica un campo obbligatorio. In caso di errore il risultato ha `isError: true` e `error: {code, message, retryable}`; i codici sono `VALIDATION_ERROR`, `NOT_FOUND`, `AMBIGUOUS_MATCH`, `INSUFFICIENT_STOCK`, `INVALID_STATE`, `CONFIRMATION_REQUIRED`, `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_STALE`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`.",
  '',
];
for (const t of TOOL_REGISTRY.all()) {
  const inS = z.toJSONSchema(t.inputSchema, { io: 'input', unrepresentable: 'any' }) as Schema;
  const outS = z.toJSONSchema(t.outputSchema, { io: 'output', unrepresentable: 'any' }) as Schema;
  compact.push(
    `**\`${t.name}\`** (${t.access === 'write' ? 'scrittura, con conferma umana' : 'lettura'}). ${t.description}`,
    '',
    `- *Effetti:* ${t.effects}`,
    `- *Ingresso:* ${inputLine(inS) || 'nessun parametro'}`,
    `- *Uscita:* ${outputLine(outS)}`,
    `- *Esempio:* \`${JSON.stringify(t.example)}\``,
    '',
  );
}
writeFileSync('docs/tools/SINTESI.md', compact.join('\n'));
console.log('✅ docs/tools/SINTESI.md generato (versione compatta per l\'elaborato).');
