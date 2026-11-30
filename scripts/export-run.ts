/**
 * Esporta una o più esecuzioni dell'agente in JSON, per le evidenze dell'elaborato (R25, correzione C09):
 * stessi dati della pagina "Log dell'agente" (run, passi filtrati, chiamate MCP, consumi, conferme, trascritto).
 *
 * Uso:
 *   npm run logs:export -- --run <uuid>              una esecuzione
 *   npm run logs:export -- --latest 5                le ultime 5 esecuzioni (di qualsiasi sessione)
 *   npm run logs:export -- --run <uuid> --out docs/evidence/fase-10
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { createDatabase } from '../src/server/db/connection';
import { agentRuns } from '../src/server/db/schema';
import { LogService } from '../src/server/logs/log-service';
import { requireEnv } from './_env';

const arg = (name: string) =>
  process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : undefined;
const runArg = arg('run');
const latest = Number(arg('latest') ?? 0);
const outDir = arg('out') ?? 'docs/evidence/runs';

if (!runArg && !latest) {
  console.error('Indica --run <uuid> oppure --latest <n>.');
  process.exit(1);
}

const { db, pool } = createDatabase(requireEnv('DATABASE_URL'), { max: 2 });
try {
  const rows = runArg
    ? await db.select().from(agentRuns).where(eq(agentRuns.id, runArg))
    : await db.select().from(agentRuns).orderBy(desc(agentRuns.startedAt)).limit(Math.min(latest, 50));
  if (!rows.length) {
    console.error('Nessuna esecuzione trovata.');
    process.exitCode = 1;
  }
  mkdirSync(outDir, { recursive: true });
  const logs = new LogService(db);
  for (const r of rows) {
    // Il contesto è quello della sessione proprietaria del run: lo stesso filtro dell'interfaccia.
    const data = await logs.exportRun(
      { sessionId: r.sessionId, userId: r.userId, role: 'operator', kind: 'demo', accessCodeId: null },
      r.id,
    );
    if (!data) continue;
    const file = path.join(
      outDir,
      `run-${data.run.startedAt.slice(0, 10)}-${r.id.slice(0, 8)}-${r.modelId.replace(/[^a-z0-9.-]+/gi, '-')}.json`,
    );
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`✅ ${file}  (${data.run.status}, ${data.steps.length} passi, ${data.toolCalls.length} chiamate MCP)`);
  }
} finally {
  await pool.end();
}
