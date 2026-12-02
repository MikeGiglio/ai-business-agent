// Disegna in PNG i diagrammi dell'elaborato Word (FASE 15) con il Chrome installato. Nessun servizio esterno.
// Uso: node scripts/render-diagrams.mjs   → docs/elaborato/img/<nome>.png
//
// Due tipi di diagramma:
// - disegnati per la stampa (scripts/elaborato-diagrams.mjs): architettura, stati, classi, casi d'uso, con
//   posizioni scelte a mano; l'SVG va anche in docs/elaborato/diagrammi/;
// - Mermaid (sequenza ed ER), con la stessa libreria dell'app (node_modules/mermaid).
// I diagrammi Mermaid molto larghi verrebbero salvati ruotati di 90°; oggi nessuno lo è.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { PRINT_DIAGRAMS } from './elaborato-diagrams.mjs';

const OUT = 'docs/elaborato/img';
/** [file sorgente, trasformazione facoltativa del testo per la stampa] */
const SOURCES = [
  // Viste di sintesi dei diagrammi completi (docs/diagrams), leggibili su A4.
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

// Diagrammi disegnati per la stampa: SVG salvato accanto ai sorgenti, PNG a 3× per una stampa nitida.
const sharp = await browser.newPage({ viewport: { width: 800, height: 1000 }, deviceScaleFactor: 3 });
for (const [name, draw] of Object.entries(PRINT_DIAGRAMS)) {
  const svgText = draw();
  writeFileSync(`docs/elaborato/diagrammi/${name}.svg`, svgText);
  await sharp.setContent(`<!doctype html><html><body style="margin:0;background:#fff">${svgText}</body></html>`);
  await sharp.locator('svg').first().screenshot({ path: `${OUT}/${name}.png` });
  console.log(`✅ ${OUT}/${name}.png (disegnato per la stampa)`);
}
await browser.close();
