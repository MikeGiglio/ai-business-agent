// Genera docs/elaborato/Elaborato-AI-Business-Agent.docx dai capitoli Markdown di docs/elaborato (FASE 15).
// Uso: npm run elaborato:docx
// - Markdown letto con lo stesso parser (mdast + GFM) della pagina Documentazione dell'app.
// - `<!-- includi: percorso -->` inserisce un altro file Markdown (titoli abbassati di livello).
// - Le immagini sono i PNG in docs/elaborato/img (rigenerabili con node scripts/render-diagrams.mjs).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const DIR = 'docs/elaborato';
const OUT = `${DIR}/Elaborato-AI-Business-Agent.docx`;
const CHAPTERS = [
  '00-frontespizio.md',
  '01-contesto.md',
  '02-architettura.md',
  '03-progettazione-uml.md',
  '04-server-mcp.md',
  '05-harness.md',
  '06-sviluppo-snippet.md',
  '07-test.md',
  '08-analisi-critica.md',
  '09-conclusioni.md',
  '10-appendici.md',
];

const FONT = 'Calibri';
const MONO = 'Consolas';
const ACCENT = '1B6C80';
// A4 con margini di 2,5 cm: larghezza utile 16 cm = 9070 DXA.
const CONTENT_DXA = 9070;
const MAX_IMG_W = 600; // px a 96 dpi (≈ 15,9 cm)
const MAX_IMG_H = 820; // px (≈ 21,7 cm)

const parse = (md) => fromMarkdown(md, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });

/** Sostituisce `<!-- includi: x -->` con il file x, abbassando i suoi titoli di `shift` livelli. */
function expandIncludes(md, shift = 2) {
  return md.replace(/<!--\s*includi:\s*(\S+)\s*-->/g, (_, file) => {
    const inner = readFileSync(file, 'utf8')
      .replace(/<\/?details>/g, '')
      .replace(/<summary>(.*?)<\/summary>/g, '**$1**');
    return inner.replace(/^(#{1,6})\s/gm, (h) => `${'#'.repeat(Math.min(6, h.trim().length + shift))} `);
  });
}

/** Dimensioni di un PNG lette dall'intestazione (IHDR). */
function pngSize(buf) {
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

// ───────────────────────────── testo in linea ─────────────────────────────
function inline(nodes, style = {}) {
  const runs = [];
  for (const n of nodes) {
    switch (n.type) {
      case 'text':
        runs.push(new TextRun({ text: n.value.replace(/\n/g, ' '), ...style }));
        break;
      case 'strong':
        runs.push(...inline(n.children, { ...style, bold: true }));
        break;
      case 'emphasis':
        runs.push(...inline(n.children, { ...style, italics: true }));
        break;
      case 'delete':
        runs.push(...inline(n.children, { ...style, strike: true }));
        break;
      case 'inlineCode':
        runs.push(new TextRun({ text: n.value, ...style, font: MONO, size: Math.round((style.size ?? 22) * 0.9) }));
        break;
      case 'link':
        runs.push(...inline(n.children, { ...style, color: ACCENT }));
        break;
      case 'break':
        runs.push(new TextRun({ text: '', break: 1 }));
        break;
      case 'html':
        break; // commenti e tag residui: ignorati
      default:
        if (n.children) runs.push(...inline(n.children, style));
        else if (n.value) runs.push(new TextRun({ text: n.value, ...style }));
    }
  }
  return runs;
}

const plain = (n) => (n.value ?? '') + (n.children ?? []).map(plain).join('');

// ───────────────────────────── blocchi ─────────────────────────────
function imageParagraph(node) {
  const file = path.join(DIR, node.url);
  const data = readFileSync(file);
  const { w, h } = pngSize(data);
  const scale = Math.min(MAX_IMG_W / w, MAX_IMG_H / h, 1);
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    keepNext: true,
    spacing: { before: 160, after: 80 },
    children: [
      new ImageRun({
        type: 'png',
        data,
        transformation: { width: Math.round(w * scale), height: Math.round(h * scale) },
        altText: { title: node.alt ?? '', description: node.alt ?? '', name: path.basename(file) },
      }),
    ],
  });
}

function table(node) {
  const rows = node.children;
  const cols = rows[0].children.length;
  // Larghezze proporzionali alla lunghezza del testo (con minimo e massimo), somma = larghezza utile.
  const lens = Array.from({ length: cols }, (_, c) =>
    Math.min(60, Math.max(6, ...rows.map((r) => plain(r.children[c] ?? { value: '' }).length))),
  );
  const total = lens.reduce((a, b) => a + b, 0);
  const widths = lens.map((l) => Math.floor((l / total) * CONTENT_DXA));
  widths[widths.length - 1] += CONTENT_DXA - widths.reduce((a, b) => a + b, 0);
  const size = cols >= 7 ? 15 : cols >= 5 ? 17 : 19; // mezzi punti
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFC7CC' };
  return new Table({
    width: { size: CONTENT_DXA, type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map(
      (r, i) =>
        new TableRow({
          tableHeader: i === 0,
          cantSplit: true,
          children: Array.from({ length: cols }, (_, c) => {
            const cell = r.children[c];
            return new TableCell({
              width: { size: widths[c], type: WidthType.DXA },
              borders: { top: border, bottom: border, left: border, right: border },
              shading: i === 0 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E6EEF0' } : undefined,
              margins: { top: 40, bottom: 40, left: 80, right: 80 },
              children: [
                new Paragraph({
                  spacing: { before: 0, after: 0, line: 252 },
                  children: inline(cell?.children ?? [], { size, bold: i === 0 || undefined }),
                }),
              ],
            });
          }),
        }),
    ),
  });
}

function codeBlock(node) {
  const lines = node.value.split('\n');
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'D5DCE0', space: 4 };
  return lines.map(
    (line, i) =>
      new Paragraph({
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F4F6F7' },
        border: {
          left: border,
          right: border,
          ...(i === 0 ? { top: border } : {}),
          ...(i === lines.length - 1 ? { bottom: border } : {}),
        },
        spacing: { before: i === 0 ? 120 : 0, after: i === lines.length - 1 ? 160 : 0, line: 240 },
        keepLines: true,
        children: [new TextRun({ text: line.length ? line : ' ', font: MONO, size: 15 })],
      }),
  );
}

function list(node, level = 0) {
  const out = [];
  // Ogni elenco numerato ha una propria istanza: la numerazione riparte da 1 (anche dopo un elenco annidato).
  const instance = node.ordered ? numberingInstance++ : undefined;
  for (const item of node.children) {
    let first = true;
    for (const child of item.children) {
      if (child.type === 'list') {
        out.push(...list(child, level + 1));
      } else if (child.type === 'paragraph') {
        out.push(
          new Paragraph({
            numbering: first ? { reference: node.ordered ? 'numeri' : 'punti', level, instance } : undefined,
            indent: first ? undefined : { left: 720 * (level + 1) },
            spacing: { before: 0, after: 60 },
            children: inline(child.children),
          }),
        );
        first = false;
      } else {
        out.push(...block(child));
      }
    }
  }
  return out;
}
let numberingInstance = 1;

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];

function block(node, ctx = {}) {
  switch (node.type) {
    case 'heading': {
      if (ctx.cover) {
        return [
          new Paragraph({
            heading: node.depth === 1 ? HeadingLevel.TITLE : undefined,
            alignment: AlignmentType.CENTER,
            spacing: { before: node.depth === 1 ? 2400 : 240, after: 240 },
            children: inline(node.children, node.depth === 1 ? {} : { size: 30, color: '44525A' }),
          }),
        ];
      }
      return [
        new Paragraph({
          heading: HEADINGS[Math.min(node.depth, 4) - 1],
          pageBreakBefore: node.depth === 1,
          children: inline(node.children),
        }),
      ];
    }
    case 'paragraph': {
      const only = node.children.length === 1 ? node.children[0] : null;
      if (only?.type === 'image') return [imageParagraph(only)];
      // Didascalia: paragrafo tutto in corsivo che inizia con "Figura".
      if (only?.type === 'emphasis' && /^(Figura|Estratto)/.test(plain(only))) {
        return [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 240 },
            children: inline(only.children, { italics: true, size: 18, color: '44525A' }),
          }),
        ];
      }
      return [
        new Paragraph({
          alignment: ctx.cover ? AlignmentType.CENTER : AlignmentType.JUSTIFIED,
          spacing: { before: 0, after: 120 },
          children: inline(node.children),
        }),
      ];
    }
    case 'list':
      return list(node);
    case 'table':
      return [table(node), new Paragraph({ spacing: { before: 0, after: 120 }, children: [] })];
    case 'code':
      return codeBlock(node);
    case 'blockquote':
      return node.children.flatMap((c) =>
        c.type === 'paragraph'
          ? [
              new Paragraph({
                indent: { left: 360 },
                border: { left: { style: BorderStyle.SINGLE, size: 18, color: ACCENT, space: 8 } },
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F6F7' },
                spacing: { before: 80, after: 160 },
                children: inline(c.children),
              }),
            ]
          : block(c, ctx),
      );
    case 'thematicBreak':
      return [
        new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BFC7CC', space: 1 } },
          children: [],
        }),
      ];
    case 'html':
      return [];
    default:
      return [];
  }
}

// ───────────────────────────── documento ─────────────────────────────
const children = [];
CHAPTERS.forEach((file, i) => {
  const md = expandIncludes(readFileSync(path.join(DIR, file), 'utf8'));
  const tree = parse(md);
  if (i === 0) {
    // Frontespizio: tutto fino al "Sommario", poi il sommario e l'indice su pagine proprie.
    const idx = tree.children.findIndex((n) => n.type === 'heading' && plain(n) === 'Sommario');
    tree.children.slice(0, idx).forEach((n) => children.push(...block(n, { cover: true })));
    children.push(new Paragraph({ children: [new PageBreak()] }));
    tree.children
      .slice(idx)
      .forEach((n) =>
        children.push(
          ...(n.type === 'heading'
            ? [new Paragraph({ heading: HeadingLevel.HEADING_1, children: inline(n.children) })]
            : block(n)),
        ),
      );
    children.push(
      new Paragraph({ pageBreakBefore: true, heading: HeadingLevel.HEADING_1, children: [new TextRun('Indice')] }),
      new TableOfContents('Indice', { hyperlink: true, headingStyleRange: '1-3' }),
      new Paragraph({
        spacing: { before: 240 },
        children: [
          new TextRun({
            text: "Se l'indice è vuoto: in Word, clic destro sull'indice → Aggiorna campo.",
            italics: true,
            size: 18,
            color: '6B777D',
          }),
        ],
      }),
    );
    return;
  }
  tree.children.forEach((n) => children.push(...block(n)));
});

const heading = (size, before, after) => ({
  run: { font: FONT, size, bold: true, color: '17303A' },
  paragraph: { spacing: { before, after }, keepNext: true, keepLines: true },
});

const doc = new Document({
  creator: 'AI Business Agent — Project Work PW 26',
  title: "Integrazione di un AI agent nel sistema informativo di un'impresa",
  description: 'Elaborato del Project Work (traccia PW 26)',
  features: { updateFields: true },
  styles: {
    default: {
      document: { run: { font: FONT, size: 22 }, paragraph: { spacing: { line: 276 } } },
      title: {
        run: { font: FONT, size: 44, bold: true, color: '17303A' },
        paragraph: { spacing: { before: 0, after: 240 } },
      },
      heading1: heading(34, 0, 240),
      heading2: heading(28, 360, 160),
      heading3: heading(24, 280, 120),
      heading4: heading(22, 240, 100),
    },
  },
  numbering: {
    config: [
      {
        reference: 'punti',
        levels: [0, 1, 2].map((level) => ({
          level,
          format: LevelFormat.BULLET,
          text: ['•', '–', '·'][level],
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
        })),
      },
      {
        reference: 'numeri',
        levels: [0, 1, 2].map((level) => ({
          level,
          format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level],
          text: `%${level + 1}.`,
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
        })),
      },
    ],
  },
  sections: [
    {
      properties: {
        page: { size: { width: 11906, height: 16838 }, margin: { top: 1417, bottom: 1417, left: 1418, right: 1418 } },
      },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '6B777D' })],
            }),
          ],
        }),
      },
      children,
    },
  ],
});

writeFileSync(OUT, await Packer.toBuffer(doc));
console.log(`✅ ${OUT}`);
