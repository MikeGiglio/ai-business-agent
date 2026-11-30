import 'server-only';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Lettura della documentazione del progetto (cartella docs/) per le pagine Documentazione e Architettura.
 * SICUREZZA: si legge solo un file che compare nell'elenco calcolato qui (lista consentita), mai un percorso
 * costruito con l'input dell'utente: niente "../" verso altri file del server.
 */
const ROOT = path.join(process.cwd(), 'docs');

const GROUPS: Array<{ dir: string; label: string }> = [
  { dir: '00-requisiti', label: 'Requisiti' },
  { dir: '01-architettura', label: 'Architettura' },
  { dir: 'adr', label: 'Decisioni (ADR)' },
  { dir: 'tools', label: 'Strumenti MCP' },
  { dir: 'didattica', label: 'Guida didattica' },
  { dir: 'report', label: 'Report delle fasi' },
  { dir: 'ai-usage', label: 'Uso di assistenti AI' },
];

export interface DocEntry {
  path: string;
  title: string;
  group: string;
}

async function titleOf(abs: string, fallback: string) {
  const text = await readFile(abs, 'utf8');
  return /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? fallback;
}

export async function listDocs(): Promise<DocEntry[]> {
  const out: DocEntry[] = [];
  try {
    out.push({ path: 'README.md', title: await titleOf(path.join(ROOT, 'README.md'), 'Indice'), group: 'Indice' });
  } catch {
    /* indice facoltativo */
  }
  for (const g of GROUPS) {
    let files: string[] = [];
    try {
      files = (await readdir(path.join(ROOT, g.dir))).filter((f) => f.endsWith('.md')).sort();
    } catch {
      continue;
    }
    for (const f of files) {
      const rel = `${g.dir}/${f}`;
      out.push({ path: rel, title: await titleOf(path.join(ROOT, rel), f), group: g.label });
    }
  }
  return out;
}

/** Contenuto di un documento, SOLO se è nell'elenco consentito; altrimenti null. */
export async function readDoc(rel: string): Promise<{ entry: DocEntry; text: string } | null> {
  const entry = (await listDocs()).find((d) => d.path === rel);
  if (!entry) return null;
  return { entry, text: await readFile(path.join(ROOT, entry.path), 'utf8') };
}

export interface DiagramFile {
  name: string;
  kind: 'mermaid' | 'plantuml';
  source: string;
}

export async function listDiagrams(): Promise<DiagramFile[]> {
  const dir = path.join(ROOT, 'diagrams');
  let files: string[] = [];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.mmd') || f.endsWith('.puml')).sort();
  } catch {
    return [];
  }
  return Promise.all(
    files.map(async (f) => ({
      name: f,
      kind: f.endsWith('.mmd') ? ('mermaid' as const) : ('plantuml' as const),
      source: await readFile(path.join(dir, f), 'utf8'),
    })),
  );
}
