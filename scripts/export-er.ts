/**
 * Genera il diagramma ER (Mermaid `erDiagram`) DIRETTAMENTE dallo schema Drizzle, così il diagramma non può
 * divergere dal database reale (requisito D2 della traccia). Uso: npm run docs:er
 * Notazione: Mermaid usa la notazione "a zampa di gallina" (crow's foot); va dichiarato nell'elaborato.
 */
import { writeFileSync } from 'node:fs';
import { getTableConfig, PgTable, type AnyPgColumn } from 'drizzle-orm/pg-core';
import * as schema from '../src/server/db/schema';

const tables = Object.values(schema).filter((v) => v instanceof PgTable) as unknown as PgTable[];

const lines: string[] = [
  '%% Diagramma ER generato automaticamente da scripts/export-er.ts a partire dallo schema Drizzle.',
  '%% NON modificare a mano: rigenerare con `npm run docs:er`.',
  'erDiagram',
];

// Mermaid accetta solo caratteri "parola" nei tipi: es. numeric(10, 4) → numeric_10_4, text[] → text_array.
const typeOf = (c: AnyPgColumn) =>
  c
    .getSQLType()
    .replace(/\[\]$/, '_array')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/_+$/, '');

for (const t of tables) {
  const cfg = getTableConfig(t);
  const pkCols = new Set<string>([
    ...cfg.columns.filter((c) => c.primary).map((c) => c.name),
    ...cfg.primaryKeys.flatMap((pk) => pk.columns.map((c) => c.name)),
  ]);
  const fkCols = new Set<string>(cfg.foreignKeys.flatMap((fk) => fk.reference().columns.map((c) => c.name)));
  lines.push(`  ${cfg.name} {`);
  for (const c of cfg.columns) {
    const keys = [pkCols.has(c.name) ? 'PK' : '', fkCols.has(c.name) ? 'FK' : ''].filter(Boolean).join(',');
    lines.push(`    ${typeOf(c)} ${c.name}${keys ? ` ${keys}` : ''}${c.notNull ? '' : ' "nullable"'}`);
  }
  lines.push('  }');
}

const seen = new Set<string>();
for (const t of tables) {
  const cfg = getTableConfig(t);
  for (const fk of cfg.foreignKeys) {
    const ref = fk.reference();
    const parent = getTableConfig(ref.foreignTable).name;
    const cols = ref.columns.map((c) => c.name);
    // Le FK verso demo_sessions(id) singole sono implicite nelle FK composte: si mostrano comunque per completezza.
    const optional = ref.columns.some((c) => !c.notNull);
    const key = `${parent}->${cfg.name}:${cols.join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`  ${parent} ||--${optional ? 'o' : '|'}{ ${cfg.name} : "${cols.join(', ')}"`);
  }
}

const out = 'docs/diagrams/er.mmd';
writeFileSync(out, `${lines.join('\n')}\n`);
console.log(`✅ ${out} generato: ${tables.length} tabelle, ${seen.size} relazioni.`);
