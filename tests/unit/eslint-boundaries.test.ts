import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/**
 * Verifica AUTOMATICA che le regole di confine e il divieto dei framework agentici funzionino davvero
 * (requisito della traccia + ADR-003/ADR-004 + correzione C08). Usa ESLint con la configurazione del progetto.
 */
const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIds(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => `${m.ruleId}:${m.message}`);
}

describe('regole architetturali applicate da ESLint', () => {
  it('vieta i framework agentici ovunque', async () => {
    const msgs = await ruleIds("import { generateText } from 'ai';\nexport const x = generateText;\n", 'src/lib/x.ts');
    expect(msgs.some((m) => m.startsWith('no-restricted-imports') && m.includes('Vercel AI SDK'))).toBe(true);
    const lc = await ruleIds("import { x } from '@langchain/core';\nexport const y = x;\n", 'src/lib/y.ts');
    expect(lc.some((m) => m.startsWith('no-restricted-imports'))).toBe(true);
  }, 60_000);

  it("impedisce all'harness di importare servizi di business o il server MCP (ADR-004)", async () => {
    const msgs = await ruleIds(
      "import { OrderService } from '@/server/services/orders';\nexport const s = OrderService;\n",
      'src/server/harness/agent-loop.ts',
    );
    expect(msgs.some((m) => m.includes('ADR-004'))).toBe(true);
  }, 60_000);

  it('impedisce ai Business Services di dipendere da Next.js o MCP', async () => {
    const msgs = await ruleIds(
      "import { NextResponse } from 'next/server';\nexport const r = NextResponse;\n",
      'src/server/services/orders.ts',
    );
    expect(msgs.some((m) => m.startsWith('no-restricted-imports'))).toBe(true);
  }, 60_000);
});
