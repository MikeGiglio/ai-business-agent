// Disegna in PNG i diagrammi dell'elaborato Word (FASE 15), con la stessa libreria Mermaid dell'app
// (node_modules/mermaid) e il Chrome installato. Nessun servizio esterno.
// Uso: node scripts/render-diagrams.mjs   → docs/elaborato/img/<nome>.png
//
// Per la stampa su A4 i diagrammi molto larghi vengono salvati RUOTATI di 90° (si leggono girando il foglio):
// così occupano tutta l'altezza della pagina e il testo resta leggibile.
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const OUT = 'docs/elaborato/img';
/** [file sorgente, trasformazione facoltativa del testo per la stampa] */
const SOURCES = [
  // Stesso diagramma della pagina Architettura, disposto dall'alto in basso per stare nella pagina A4.
  ['docs/diagrams/architettura.mmd', (t) => t.replace(/^flowchart LR/m, 'flowchart TB')],
  ['docs/diagrams/stato-run.mmd'],
  // Viste di sintesi dei diagrammi completi (docs/diagrams), leggibili su A4.
  ['docs/elaborato/diagrammi/classi-mcp-sintesi.mmd'],
  ['docs/elaborato/diagrammi/classi-harness-sintesi.mmd'],
  ['docs/elaborato/diagrammi/sequenza-sintesi.mmd'],
  ['docs/elaborato/diagrammi/er-sintesi.mmd'],
];
const ROTATE_ABOVE = 1.35; // rapporto larghezza/altezza oltre il quale l'immagine viene ruotata

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1800, height: 1200 }, deviceScaleFactor: 2 });

/** Ruota un PNG di 90° in senso orario con un canvas del browser, se è molto più largo che alto. */
async function saveMaybeRotated(png, file) {
  const b64 = png.toString('base64');
  const out = await page.evaluate(
    async ([data, limit]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      if (img.width / img.height <= limit) return null;
      const c = document.createElement('canvas');
      c.width = img.height;
      c.height = img.width;
      const g = c.getContext('2d');
      g.translate(c.width, 0);
      g.rotate(Math.PI / 2);
      g.drawImage(img, 0, 0);
      return c.toDataURL('image/png').split(',')[1];
    },
    [b64, ROTATE_ABOVE],
  );
  const { writeFileSync } = await import('node:fs');
  writeFileSync(file, out ? Buffer.from(out, 'base64') : png);
  return Boolean(out);
}

async function prepareMermaid() {
  await page.setContent('<!doctype html><html><body style="margin:0;background:#fff"><div id="d"></div></body></html>');
  await page.addScriptTag({ path: 'node_modules/mermaid/dist/mermaid.min.js' });
  await page.evaluate(() =>
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'neutral',
      fontFamily: 'Arial, sans-serif',
      flowchart: { htmlLabels: false },
    }),
  );
}

await prepareMermaid();
for (const [src, transform] of SOURCES) {
  const text = transform ? transform(readFileSync(src, 'utf8')) : readFileSync(src, 'utf8');
  const name = path.basename(src, '.mmd');
  const svg = await page.evaluate(async ([id, t]) => (await window.mermaid.render(id, t)).svg, [`m-${name}`, text]);
  await page.evaluate((s) => {
    const d = document.getElementById('d');
    d.innerHTML = s;
    const el = d.querySelector('svg');
    const w = parseFloat(el.style.maxWidth) || el.viewBox.baseVal.width;
    el.style.maxWidth = 'none';
    el.setAttribute('width', String(w));
  }, svg);
  const png = await page.locator('#d svg').screenshot();
  const rotated = await saveMaybeRotated(png, `${OUT}/${name}.png`);
  console.log(`✅ ${OUT}/${name}.png${rotated ? ' (ruotato)' : ''}`);
}

// Casi d'uso: l'SVG già esportato da PlantUML (npm run docs:plantuml), convertito in PNG come immagine.
const uc = readFileSync('docs/diagrams/use-case.svg').toString('base64');
await page.setContent(
  `<!doctype html><html><body style="margin:0;background:#fff"><img id="u" src="data:image/svg+xml;base64,${uc}"></body></html>`,
);
const ucPng = await page.locator('#u').screenshot();
const ucRot = await saveMaybeRotated(ucPng, `${OUT}/use-case.png`);
console.log(`✅ ${OUT}/use-case.png${ucRot ? ' (ruotato)' : ''}`);
await browser.close();
