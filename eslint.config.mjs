// ESLint (flat config). Oltre alle regole di Next.js applica:
// 1) il DIVIETO dei framework agentici (requisito della traccia, ADR-003 / C08);
// 2) i CONFINI tra moduli: l'harness parla con i dati solo via MCP (ADR-004).
import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const forbiddenAgentFrameworks = [
  { name: 'langchain', message: 'Vietato dalla traccia: il ciclo agentico deve essere scritto dallo studente.' },
  { name: 'langgraph', message: 'Vietato dalla traccia.' },
  { name: 'crewai', message: 'Vietato dalla traccia.' },
  { name: 'autogen', message: 'Vietato dalla traccia.' },
  { name: 'ai', message: 'Vercel AI SDK: contiene un ciclo con tool già pronto (vietato, ADR-003).' },
  { name: 'llamaindex', message: 'Framework agentico vietato.' },
  { name: '@openai/agents', message: 'OpenAI Agents SDK: ciclo già pronto (vietato).' },
  { name: '@anthropic-ai/claude-agent-sdk', message: 'Claude Agent SDK: ciclo già pronto (vietato).' },
];
const forbiddenPatterns = [
  {
    group: ['@langchain/*', 'langchain/*', '@langgraph/*', '@mastra/*', '@ai-sdk/*', 'llamaindex/*'],
    message: 'Framework agentico vietato dalla traccia (ADR-003).',
  },
];

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      'no-restricted-imports': ['error', { paths: forbiddenAgentFrameworks, patterns: forbiddenPatterns }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      // SQL injection: `sql.raw` inserisce testo nella query senza parametri. Vietato; le rare eccezioni
      // (valori costanti) vanno disattivate riga per riga con la motivazione (sicurezza.md, audit FASE 14).
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='sql'][callee.property.name='raw']",
          message: 'sql.raw vietato: usa i parametri del template sql`...` (vedi docs/01-architettura/sicurezza.md).',
        },
      ],
    },
  },
  // Confine: l'harness NON può usare direttamente servizi, database di business o server MCP.
  {
    files: ['src/server/harness/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: forbiddenAgentFrameworks,
          patterns: [
            ...forbiddenPatterns,
            {
              group: ['@/server/services', '@/server/services/*', '@/server/mcp-server', '@/server/mcp-server/*'],
              message: "ADR-004: l'harness accede ai dati solo tramite il client MCP.",
            },
          ],
        },
      ],
    },
  },
  // Confine: i servizi di business non dipendono da Next.js, MCP, harness o provider.
  {
    files: ['src/server/services/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: forbiddenAgentFrameworks,
          patterns: [
            ...forbiddenPatterns,
            {
              group: [
                'next',
                'next/*',
                '@modelcontextprotocol/*',
                '@/server/harness',
                '@/server/harness/*',
                '@/server/providers',
                '@/server/providers/*',
                '@/server/mcp-server',
                '@/server/mcp-server/*',
              ],
              message: 'I Business Services devono restare indipendenti da framework e protocolli.',
            },
          ],
        },
      ],
    },
  },
  // Confine: il server MCP non conosce harness né provider AI.
  {
    files: ['src/server/mcp-server/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: forbiddenAgentFrameworks,
          patterns: [
            ...forbiddenPatterns,
            {
              group: ['@/server/harness', '@/server/harness/*', '@/server/providers', '@/server/providers/*'],
              message: "Il server MCP non dipende dall'harness né dai provider.",
            },
          ],
        },
      ],
    },
  },
  // Confine: i componenti React (client) non importano codice server.
  {
    files: ['src/components/**/*.tsx', 'src/components/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: forbiddenAgentFrameworks,
          patterns: [
            ...forbiddenPatterns,
            { group: ['@/server/*'], message: 'Codice server non importabile da componenti UI.' },
          ],
        },
      ],
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'next-env.d.ts',
    'spikes/**',
    'drizzle/**',
    'playwright-report/**',
    'test-results/**',
  ]),
]);
