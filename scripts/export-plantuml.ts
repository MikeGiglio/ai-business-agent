/**
 * Esporta in SVG i diagrammi PlantUML di docs/diagrams usando il server pubblico di PlantUML.
 *
 * ATTENZIONE: il testo del diagramma viene inviato a www.plantuml.com (scelta dello studente in FASE 13).
 * I sorgenti contengono solo nomi di casi d'uso e attori di un'impresa fittizia: nessun dato personale o segreto.
 *
 * Uso: npm run docs:plantuml
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

const DIR = 'docs/diagrams';
const SERVER = 'https://www.plantuml.com/plantuml/svg/';

/** Codifica di PlantUML: deflate e poi un base64 con un alfabeto proprio (0-9, A-Z, a-z, -, _). */
export function encodePlantUml(text: string): string {
  const data = deflateRawSync(Buffer.from(text, 'utf8'), { level: 9 });
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
  let out = '';
  for (let i = 0; i < data.length; i += 3) {
    const b1 = data[i]!;
    const b2 = i + 1 < data.length ? data[i + 1]! : 0;
    const b3 = i + 2 < data.length ? data[i + 2]! : 0;
    out += alphabet[b1 >> 2]! + alphabet[((b1 & 0x3) << 4) | (b2 >> 4)]!;
    out += alphabet[((b2 & 0xf) << 2) | (b3 >> 6)]! + alphabet[b3 & 0x3f]!;
  }
  return out;
}

async function main() {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.puml'));
  for (const file of files) {
    const source = readFileSync(path.join(DIR, file), 'utf8');
    const res = await fetch(SERVER + encodePlantUml(source));
    const svg = await res.text();
    if (!res.ok || !svg.includes('<svg')) {
      throw new Error(`${file}: risposta inattesa dal server PlantUML (HTTP ${res.status})`);
    }
    if (/Syntax Error/i.test(svg)) throw new Error(`${file}: PlantUML segnala un errore di sintassi`);
    const out = path.join(DIR, file.replace(/\.puml$/, '.svg'));
    writeFileSync(out, svg);
    console.log(`✅ ${out} (${Math.round(svg.length / 1024)} KB)`);
  }
}

await main();
