/**
 * Controllo automatico (CI) che nessun framework agentico entri nelle dipendenze,
 * nemmeno come dipendenza indiretta. Requisito della traccia PW 26 e ADR-003 / correzione C08.
 * Uso: npm run check:deps
 */
import { readFileSync } from 'node:fs';

const FORBIDDEN_EXACT = new Set([
  'langchain',
  'langgraph',
  'crewai',
  'autogen',
  'ai',
  'llamaindex',
  '@openai/agents',
  '@anthropic-ai/claude-agent-sdk',
  'mastra',
]);
const FORBIDDEN_PREFIX = ['@langchain/', '@langgraph/', '@mastra/', '@ai-sdk/', '@llamaindex/'];

function isForbidden(name: string): boolean {
  return FORBIDDEN_EXACT.has(name) || FORBIDDEN_PREFIX.some((p) => name.startsWith(p));
}

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, unknown> };
const found = Object.keys(lock.packages)
  .filter((k) => k.startsWith('node_modules/'))
  .map((k) => k.slice(k.lastIndexOf('node_modules/') + 'node_modules/'.length))
  .filter(isForbidden);

if (found.length > 0) {
  console.error(`❌ Dipendenze vietate trovate (framework agentici): ${[...new Set(found)].join(', ')}`);
  process.exit(1);
}
console.log(`✅ Nessun framework agentico tra ${Object.keys(lock.packages).length - 1} pacchetti installati.`);
