// Diagrammi disegnati per la stampa dell'elaborato (FASE 15, revisione): SVG con posizioni scelte a mano,
// così le linee non si incrociano e il testo resta leggibile su A4 senza ruotare la pagina.
// Il CONTENUTO è lo stesso dei sorgenti allineati al codice, che restano la fonte:
//   architettura      ← docs/diagrams/architettura.mmd
//   stato-run         ← docs/diagrams/stato-run.mmd
//   classi-mcp        ← docs/elaborato/diagrammi/classi-mcp-sintesi.mmd   (da docs/diagrams/classi-mcp.mmd)
//   classi-harness    ← docs/elaborato/diagrammi/classi-harness-sintesi.mmd (da docs/diagrams/classi-harness.mmd)
//   use-case-attori, use-case-tool ← docs/diagrams/use-case.puml (diviso in due viste)
// Usato da scripts/render-diagrams.mjs, che salva gli SVG in docs/elaborato/diagrammi/ e i PNG in docs/elaborato/img/.

const F = 'Arial, Helvetica, sans-serif';
const MONO = "Consolas, 'Courier New', monospace";
const INK = '#1f2937';
const LINE = '#374151';
const MUTED = '#4b5563';
const ACC = '#1d4ed8';
const ACC_BG = '#eaf1fd';
const SOFT = '#f5f6f8';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const textWidth = (s, size, bold = false) => String(s).length * size * (bold ? 0.58 : 0.53);

const DEFS = `<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${LINE}"/></marker>
  <marker id="open" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0.5 L10,5 L0,9.5" fill="none" stroke="${LINE}" stroke-width="1.3"/></marker>
  <marker id="tri" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="15" markerHeight="15" markerUnits="userSpaceOnUse" orient="auto"><path d="M0.5,0.5 L10,5 L0.5,9.5 z" fill="#fff" stroke="${LINE}" stroke-width="0.9"/></marker>
  <marker id="diamond" viewBox="0 0 16 10" refX="0" refY="5" markerWidth="18" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto"><path d="M0.5,5 L8,0.5 L15.5,5 L8,9.5 z" fill="#fff" stroke="${LINE}" stroke-width="1"/></marker>
</defs>`;

function svg(w, h, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${DEFS}<rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;
}

/** Una riga di testo. */
function T(x, y, s, o = {}) {
  const { size = 13, weight = 400, anchor = 'middle', italic = false, fill = INK, family = F } = o;
  return `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"${italic ? ' font-style="italic"' : ''} fill="${fill}">${esc(s)}</text>`;
}

/** Più righe centrate verticalmente su yc. Ogni riga è una stringa o {t, bold, italic, size, mono}. */
function lines(x, yc, arr, o = {}) {
  const size = o.size ?? 13;
  const lh = o.lh ?? size * 1.32;
  const top = yc - ((arr.length - 1) * lh) / 2 + size * 0.36;
  return arr
    .map((l, i) => {
      const it = typeof l === 'string' ? { t: l } : l;
      return T(x, top + i * lh, it.t, {
        size: it.size ?? size,
        weight: it.bold ? 700 : 400,
        italic: it.italic,
        anchor: o.anchor ?? 'middle',
        fill: it.fill ?? o.fill ?? INK,
        family: it.mono ? MONO : F,
      });
    })
    .join('');
}

/** Etichetta di una freccia, con fondo bianco per non sovrapporsi alle linee. */
function label(x, y, arr, o = {}) {
  const size = o.size ?? 12;
  const anchor = o.anchor ?? 'middle';
  const lh = size * 1.3;
  const items = (Array.isArray(arr) ? arr : [arr]).map((l) => (typeof l === 'string' ? { t: l } : l));
  let out = '';
  items.forEach((it, i) => {
    const w = textWidth(it.t, size) + 6;
    const by = y + i * lh;
    const bx = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w + 3 : x - 3;
    out += `<rect x="${bx}" y="${by - size + 1}" width="${w}" height="${size + 4}" fill="#fff"/>`;
    out += T(x, by, it.t, { size, anchor, italic: it.italic, fill: MUTED, family: it.mono ? MONO : F });
  });
  return out;
}

function rect(x, y, w, h, o = {}) {
  const { fill = '#fff', stroke = LINE, dash = false, rx = 6, sw = 1.2 } = o;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash ? ' stroke-dasharray="5 4"' : ''}/>`;
}

/** Riquadro con testo centrato. */
function box(x, y, w, h, arr, o = {}) {
  const accent = o.accent;
  return (
    rect(x, y, w, h, { fill: accent ? ACC_BG : o.fill ?? '#fff', stroke: accent ? ACC : LINE, dash: o.dash, sw: accent ? 1.6 : 1.2 }) +
    lines(x + w / 2, y + h / 2, arr, { size: o.size ?? 13 })
  );
}

/** Linea spezzata ortogonale con marcatori. end/start: 'arrow' | 'open' | 'tri' | 'diamond' | null. */
function edge(points, o = {}) {
  const { dash = false, end = 'arrow', start = null, sw = 1.3 } = o;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  return `<path d="${d}" fill="none" stroke="${LINE}" stroke-width="${sw}"${dash ? ' stroke-dasharray="6 4"' : ''}${end ? ` marker-end="url(#${end})"` : ''}${start ? ` marker-start="url(#${start})"` : ''}/>`;
}

/** Classe UML: intestazione (stereotipo, nome), attributi, metodi. Restituisce SVG e geometria. */
function cls(x, y, w, o) {
  const { stereo, name, abstract = false, attrs = [], methods = [], accent = false, empty = false } = o;
  const headH = 8 + (stereo ? 15 : 0) + 18 + 6;
  const compH = (n) => (n ? 8 + n * 17 + 4 : 10);
  const showAttrs = attrs.length > 0 || empty;
  const aH = showAttrs ? compH(attrs.length) : 0;
  const mH = methods.length || empty ? compH(methods.length) : 0;
  const h = headH + aH + mH;
  let s = rect(x, y, w, h, { fill: accent ? ACC_BG : '#fff', stroke: accent ? ACC : LINE, rx: 3, sw: accent ? 1.6 : 1.2 });
  let ty = y + 8;
  if (stereo) {
    s += T(x + w / 2, ty + 11, stereo, { size: 11.5, fill: MUTED });
    ty += 15;
  }
  s += T(x + w / 2, ty + 14, name, { size: 14, weight: 700, italic: abstract });
  let cy = y + headH;
  const sep = (yy) => `<line x1="${x}" y1="${yy}" x2="${x + w}" y2="${yy}" stroke="${accent ? ACC : LINE}" stroke-width="1"/>`;
  if (showAttrs) {
    s += sep(cy);
    attrs.forEach((a, i) => (s += T(x + 10, cy + 8 + 13 + i * 17, a, { size: 12.5, anchor: 'start', family: MONO })));
    cy += aH;
  }
  if (mH) {
    s += sep(cy);
    methods.forEach((m, i) => {
      const italic = m.endsWith('*');
      s += T(x + 10, cy + 8 + 13 + i * 17, italic ? m.slice(0, -1) : m, { size: 12.5, anchor: 'start', italic, family: MONO });
    });
  }
  return { svg: s, x, y, w, h, cx: x + w / 2, bottom: y + h, right: x + w };
}

/** Caso d'uso. */
function uc(cx, cy, rx, ry, arr, o = {}) {
  const accent = o.accent;
  return (
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${accent ? ACC_BG : '#fff'}" stroke="${accent ? ACC : LINE}" stroke-width="${accent ? 1.6 : 1.2}"/>` +
    lines(cx, cy, arr, { size: o.size ?? 12.5 })
  );
}

/** Punto sul bordo dell'ellisse nella direzione di (px, py). */
function onEllipse(cx, cy, rx, ry, px, py) {
  const dx = px - cx;
  const dy = py - cy;
  const k = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
  return [Math.round((cx + dx * k) * 10) / 10, Math.round((cy + dy * k) * 10) / 10];
}

/** Attore UML (omino) con nome sotto e, se c'è, stereotipo sopra. */
function actor(cx, cy, names, stereo) {
  const c = `stroke="${LINE}" stroke-width="1.5" fill="none"`;
  let s = `<circle cx="${cx}" cy="${cy - 30}" r="9" ${c} fill="#fff"/>`;
  s += `<line x1="${cx}" y1="${cy - 21}" x2="${cx}" y2="${cy + 2}" ${c}/>`;
  s += `<line x1="${cx - 15}" y1="${cy - 12}" x2="${cx + 15}" y2="${cy - 12}" ${c}/>`;
  s += `<line x1="${cx}" y1="${cy + 2}" x2="${cx - 11}" y2="${cy + 20}" ${c}/>`;
  s += `<line x1="${cx}" y1="${cy + 2}" x2="${cx + 11}" y2="${cy + 20}" ${c}/>`;
  if (stereo) s += T(cx, cy - 46, stereo, { size: 11.5, fill: MUTED });
  names.forEach((n, i) => (s += T(cx, cy + 38 + i * 14, n, { size: 12.5, weight: i === 0 ? 700 : 400 })));
  return s;
}

/** Cilindro (base dati). */
function cylinder(x, y, w, h, arr) {
  const rx = w / 2;
  const ry = 10;
  const body = `<path d="M${x},${y + ry} A${rx},${ry} 0 0 1 ${x + w},${y + ry} V${y + h - ry} A${rx},${ry} 0 0 1 ${x},${y + h - ry} Z" fill="${SOFT}" stroke="${LINE}" stroke-width="1.2"/>`;
  const top = `<ellipse cx="${x + rx}" cy="${y + ry}" rx="${rx}" ry="${ry}" fill="${SOFT}" stroke="${LINE}" stroke-width="1.2"/>`;
  return body + top + lines(x + rx, y + ry + (h - ry) / 2, arr);
}
/** Y del bordo superiore visibile del cilindro alla coordinata x. */
const cylTop = (x, y, w, px) => {
  const rx = w / 2;
  const t = (px - (x + rx)) / rx;
  return Math.round((y + 10 - 10 * Math.sqrt(Math.max(0, 1 - t * t))) * 10) / 10;
};

// ───────────────────────────── Architettura ─────────────────────────────
function architettura() {
  const W = 760;
  const H = 830;
  const db = { x: 36, y: 740, w: 556, h: 72 };
  let s = '';
  // Riquadro Vercel
  s += rect(20, 112, 580, 600, { fill: '#fafafa', stroke: '#9ca3af', dash: true, rx: 10 });
  // Nome del riquadro nello spazio libero a sinistra, dove nessuna freccia lo attraversa.
  s += lines(66, 452, [{ t: 'Vercel', bold: true }, 'progetto ai-business-agent', 'regione fra1'], { anchor: 'start', size: 12, fill: MUTED });

  // Utente
  s += box(240, 14, 200, 46, [{ t: 'Operatore / docente', bold: true }, 'nel browser'], { fill: SOFT });
  s += edge([[290, 60], [290, 92], [126, 92], [126, 150]]);
  s += label(208, 85, 'pagine e Server Actions');
  s += edge([[380, 60], [380, 150]]);
  s += label(388, 104, '/api/agent · /api/confirmations (SSE)', { anchor: 'start' });

  // Riga 1
  s += box(36, 150, 180, 86, [{ t: 'Interfaccia web', bold: true }, 'Next.js 16: gestionale,', 'assistente, log,', 'documentazione'], { size: 12.5 });
  s += box(240, 150, 200, 60, [{ t: 'AgentApiService', bold: true }, 'quote, budget, decisioni']);

  // Riga 2
  s += box(76, 268, 140, 70, [{ t: 'Test Center', bold: true }, '18 scenari', 'in sandbox'], { size: 12.5 });
  s += box(240, 262, 200, 88, [{ t: 'Agent Harness', bold: true }, 'AgentLoop · BudgetGuard', 'condizioni di arresto,', 'conferme, log dei passi'], { accent: true, size: 12.5 });
  s += edge([[216, 303], [240, 303]]);
  s += edge([[340, 210], [340, 262]]);

  // Fornitori dei modelli (fuori da Vercel)
  s += box(630, 248, 120, 74, [{ t: 'Fornitori AI', bold: true }, 'Anthropic', 'OpenAI · Gemini'], { dash: true, fill: SOFT, size: 12.5 });
  s += box(630, 340, 120, 56, [{ t: 'Ollama', bold: true }, 'qwen3.5:4b'], { dash: true, fill: SOFT, size: 12.5 });
  s += edge([[440, 285], [630, 285]]);
  s += label(535, 278, 'ModelProvider');
  s += edge([[440, 318], [612, 318], [612, 368], [630, 368]], { dash: true });
  s += label(526, 311, 'solo in locale');

  // Riga 3
  s += box(240, 395, 200, 56, [{ t: 'McpToolGateway', bold: true }, 'client MCP (Streamable HTTP)'], { size: 12.5 });
  s += edge([[340, 350], [340, 395]]);
  s += box(462, 392, 130, 70, [{ t: 'Cron giornaliero', bold: true }, 'pulizia e scadenze', '/api/cron/cleanup'], { size: 12 });

  // Riga 4
  s += box(240, 500, 200, 82, [{ t: 'Server MCP · /api/mcp', bold: true }, '10 tool (7 R, 3 W)', 'scritture solo con conferma', 'umana · token JWT'], { accent: true, size: 12.5 });
  s += edge([[340, 451], [340, 500]]);
  s += label(332, 480, 'HTTP + JWT', { anchor: 'end' });

  // Riga 5
  s += box(36, 625, 404, 60, [{ t: 'Business Services', bold: true }, 'prodotti, magazzino, clienti, ordini, vendite']);
  s += edge([[52, 236], [52, 625]]);
  s += edge([[340, 582], [340, 625]]);

  // Base dati e corsie verso il basso
  s += cylinder(db.x, db.y, db.w, db.h, [{ t: 'PostgreSQL 18', bold: true }, 'Neon in produzione · Docker in locale']);
  s += edge([[238, 685], [238, cylTop(db.x, db.y, db.w, 238)]]);
  s += edge([[440, 340], [452, 340], [452, cylTop(db.x, db.y, db.w, 452)]]);
  s += label(460, 556, ['run, passi,', 'consumi AI'], { anchor: 'start' });
  s += edge([[575, 462], [575, cylTop(db.x, db.y, db.w, 575)]]);
  return svg(W, H, s);
}

// ───────────────────────────── Stati di un'esecuzione ─────────────────────────────
function statoRun() {
  const W = 760;
  const H = 660;
  const st = (x, y, w, t, accent) =>
    rect(x, y, w, 44, { fill: accent ? ACC_BG : SOFT, stroke: accent ? ACC : LINE, rx: 14, sw: accent ? 1.6 : 1.2 }) +
    T(x + w / 2, y + 27, t, { size: 13.5, weight: 700, family: MONO });
  const fin = (cx, cy) =>
    `<circle cx="${cx}" cy="${cy}" r="9" fill="#fff" stroke="${LINE}" stroke-width="1.5"/><circle cx="${cx}" cy="${cy}" r="5" fill="${INK}"/>`;
  let s = '';
  s += `<circle cx="380" cy="24" r="7" fill="${INK}"/>`;
  s += edge([[380, 31], [380, 90]]);
  s += label(388, 66, 'start() con client_request_id', { anchor: 'start' });

  s += st(290, 90, 180, 'running', true);
  s += st(20, 90, 160, 'completed');
  s += st(580, 90, 160, 'failed');
  s += edge([[290, 112], [180, 112]]);
  s += label(235, 89, ['risposta senza', 'tool call']);
  s += edge([[470, 112], [580, 112]]);
  s += label(525, 89, ['internal_error', '(eccezione)']);
  s += edge([[100, 134], [100, 170]]) + fin(100, 180);
  s += edge([[660, 134], [660, 170]]) + fin(660, 180);

  s += st(60, 250, 240, 'awaiting_confirmation');
  s += st(460, 250, 240, 'interrupted');
  s += edge([[320, 134], [320, 180], [150, 180], [150, 250]]);
  s += label(235, 155, ['tool di scrittura:', 'anteprima del server']);
  s += edge([[260, 250], [260, 210], [350, 210], [350, 134]]);
  s += label(305, 231, 'resume()');
  s += edge([[440, 134], [440, 180], [610, 180], [610, 250]]);
  s += label(525, 155, ['markInterrupted()', '(cron, lease scaduto)']);
  s += edge([[500, 250], [500, 210], [410, 210], [410, 134]]);
  s += label(455, 231, 'recover()');

  s += st(290, 400, 180, 'stopped');
  s += edge([[380, 134], [380, 400]]);
  s += label(388, 346, 'condizione di arresto', { anchor: 'start' });
  s += edge([[180, 294], [180, 422], [290, 422]]);
  s += label(172, 345, ['confirmation_expired', 'o cancelled_by_user'], { anchor: 'end' });
  s += edge([[580, 294], [580, 422], [470, 422]]);
  s += label(588, 360, 'cancelled_by_user', { anchor: 'start' });
  s += edge([[380, 444], [380, 478]]) + fin(380, 488);

  // Nota con i motivi di arresto
  const reasons = [
    'max_iterations', 'run_timeout', 'budget_exceeded', 'token_limit',
    'consecutive_tool_errors', 'loop_detected', 'tools_unavailable', 'provider_error',
    'output_truncated', 'confirmation_expired', 'cancelled_by_user',
  ];
  s += rect(60, 520, 640, 126, { fill: '#fffbeb', stroke: '#c9a94b', rx: 4 });
  s += T(80, 544, 'Valori di stop_reason quando lo stato è stopped', { size: 12.5, weight: 700, anchor: 'start' });
  reasons.forEach((r, i) => {
    const col = Math.floor(i / 4);
    const row = i % 4;
    s += T(80 + col * 215, 570 + row * 20, r, { size: 12.5, anchor: 'start', family: MONO });
  });
  return svg(W, H, s);
}

// ───────────────────────────── Classi del server MCP ─────────────────────────────
function classiMcp() {
  const W = 760;
  const H = 930;
  let s = '';
  const server = cls(270, 16, 220, { stereo: '«module»', name: 'server.ts', methods: ['+createMcpHttpHandler()', '+safeExecute()'] });
  const reg = cls(290, 160, 180, { name: 'ToolRegistry', methods: ['+all()', '+get(name)'] });
  const tool = cls(260, 290, 240, {
    stereo: '«abstract»', name: 'NovaDeskTool', abstract: true, accent: true,
    attrs: ['+name', '+inputSchema', '+outputSchema', '+effects'], methods: ['+run()*'],
  });
  const read = cls(50, 520, 170, { name: 'ReadTool', methods: ['+run()'] });
  const write = cls(540, 520, 170, { name: 'WriteTool', attrs: ['+operation'], methods: ['+run()'] });
  const op = cls(290, 650, 180, { stereo: '«interface»', name: 'WriteOperation', methods: ['+buildPreview()', '+commit()'] });
  const exec = cls(540, 650, 170, { stereo: '«module»', name: 'write-executor.ts', methods: ['+executeWriteTool()'], accent: true });
  // Pacchetto dei servizi
  const pkY = 780;
  s += rect(36, pkY, 92, 20, { rx: 2, fill: SOFT }) + T(82, pkY + 14, 'services', { size: 12, weight: 700 });
  s += rect(36, pkY + 20, 708, 110, { rx: 2, fill: '#fcfcfd' });
  const inv = cls(56, 820, 200, { name: 'InventoryService', methods: ['+checkStock()', '+adjustStock()'] });
  const ord = cls(290, 820, 200, { name: 'OrderService', methods: ['+createOrder()', '+cancelOrder()'] });
  const conf = cls(524, 820, 200, { name: 'ConfirmationService', methods: ['+createPending()', '+decide()'] });

  s += edge([[380, server.bottom], [380, reg.y]], { dash: true, end: 'open' });
  s += label(388, 140, 'registra', { anchor: 'start' });
  s += edge([[380, reg.bottom], [380, tool.y]], { start: 'diamond', end: null });
  s += label(390, tool.y - 8, '10', { anchor: 'start' });
  // Generalizzazione ad albero
  s += edge([[read.cx, read.y], [read.cx, 486], [write.cx, 486], [write.cx, write.y]], { end: null });
  s += edge([[380, 486], [380, tool.bottom]], { end: 'tri' });
  // WriteTool
  s += edge([[write.x, 595], [380, 595], [380, op.y]], { end: 'open' });
  s += label(460, 588, 'operation');
  s += edge([[write.cx, write.bottom], [write.cx, exec.y]], { dash: true, end: 'open' });
  s += label(633, 634, 'delega', { anchor: 'start' });
  s += edge([[exec.x, 690], [op.right, 690]], { dash: true, end: 'open' });
  s += edge([[exec.cx, exec.bottom], [exec.cx, conf.y]], { dash: true, end: 'open' });
  // Dipendenze verso i servizi
  s += edge([[read.cx, read.bottom], [read.cx, pkY + 20]], { dash: true, end: 'open' });
  s += edge([[380, op.bottom], [380, pkY + 20]], { dash: true, end: 'open' });

  s += [server, reg, tool, read, write, op, exec, inv, ord, conf].map((c) => c.svg).join('');
  void inv;
  void ord;
  return svg(W, H, s);
}

// ───────────────────────────── Classi dell'harness ─────────────────────────────
function classiHarness() {
  const W = 760;
  const H = 640;
  let s = '';
  const harness = cls(280, 16, 200, { name: 'AgentHarness', methods: ['+startRun()', '+resume()', '+recover()', '+cancel()'] });
  const loop = cls(250, 180, 260, {
    name: 'AgentLoop', accent: true,
    methods: ['+drive(lc)', '+finish(...)', '-resolvePendingToolCalls()', '-resolveWriteCall()', '-checkStopBeforeModel()', '-callModel()'],
  });
  const store = cls(20, 150, 190, { name: 'RunStore', methods: ['+loadMessages()', '+recordStep()', '+acquireLease()'] });
  const budget = cls(20, 290, 190, { name: 'BudgetGuard', methods: ['+reserve()', '+settle()'] });
  const catalog = cls(550, 150, 190, { name: 'ToolCatalog', methods: ['+has(name)', '+isWrite(name)'] });
  const validator = cls(550, 270, 190, { name: 'ParameterValidator', methods: ['+validate(tool, args)'] });
  const gateway = cls(60, 410, 220, { name: 'McpToolGateway', methods: ['+discover()', '+call(name, args)'] });
  const provider = cls(440, 410, 260, { stereo: '«interface»', name: 'ModelProvider', methods: ['+generate(request, signal)'], accent: true });
  const py = 572;
  const provs = [
    cls(25, py, 160, { name: 'AnthropicProvider', empty: true }),
    cls(205, py, 200, { name: 'OpenAICompatibleProvider', empty: true }),
    cls(425, py, 150, { name: 'OllamaProvider', empty: true }),
    cls(595, py, 140, { name: 'MockProvider', empty: true }),
  ];

  s += edge([[380, harness.bottom], [380, loop.y]], { dash: true, end: 'open' });
  s += label(388, 158, 'crea', { anchor: 'start' });
  s += edge([[loop.x, 205], [store.right, 205]], { end: 'open' });
  s += edge([[loop.x, 315], [budget.right, 315]], { end: 'open' });
  s += edge([[loop.right, 200], [catalog.x, 200]], { dash: true, end: 'open' });
  s += edge([[loop.right, 300], [validator.x, 300]], { dash: true, end: 'open' });
  s += edge([[330, loop.bottom], [330, 375], [gateway.cx, 375], [gateway.cx, gateway.y]], { end: 'open' });
  s += label(250, 392, 'MCP via HTTP');
  s += edge([[430, loop.bottom], [430, 375], [provider.cx, 375], [provider.cx, provider.y]], { end: 'open' });
  // Realizzazione dell'interfaccia (tratteggiata, triangolo vuoto)
  const busY = 540;
  s += edge([[provs[0].cx, py], [provs[0].cx, busY], [provs[3].cx, busY], [provs[3].cx, py]], { dash: true, end: null });
  s += edge([[provs[1].cx, py], [provs[1].cx, busY]], { dash: true, end: null });
  s += edge([[provs[2].cx, py], [provs[2].cx, busY]], { dash: true, end: null });
  s += edge([[provider.cx, busY], [provider.cx, provider.bottom]], { dash: true, end: 'tri' });

  s += [harness, loop, store, budget, catalog, validator, gateway, provider, ...provs].map((c) => c.svg).join('');
  return svg(W, H, s);
}

// ───────────────────────────── Casi d'uso: attori ─────────────────────────────
function useCaseAttori() {
  const W = 760;
  const H = 800;
  const A = { cx: 255, rx: 118, ry: 27 };
  let s = '';
  s += rect(125, 20, 515, 765, { fill: '#fcfcfd', rx: 4 });
  s += T(140, 42, 'AI Business Agent', { size: 13, weight: 700, anchor: 'start' });

  const op = [
    [85, ["Chiedere all'assistente", 'in linguaggio naturale']],
    [175, ['Eseguire gli scenari', 'del Test Center']],
    [255, ['Approvare o rifiutare una', 'scrittura (anteprima del server)']],
    [335, ['Gestire ordini e magazzino', 'dalle pagine del gestionale']],
    [410, ['Entrare con il codice demo', '(sessione isolata)']],
    [475, ['Consultare log, chiamate MCP', 'e consumi AI']],
    [540, ['Consultare documentazione', 'e diagrammi']],
    [605, ['Ripristinare la propria demo']],
  ];
  const adm = [
    [685, ['Gestire impostazioni globali,', 'limiti, budget e costi reali']],
    [750, ["Consultare l'audit"]],
  ];
  const left = A.cx - A.rx;
  // Attori a sinistra
  s += actor(52, 560, ['Operatore', 'di back-office', '(docente con', 'codice demo)']);
  s += actor(52, 720, ['Amministratore']);
  s += edge([[52, 679], [52, 650]], { end: 'tri' });
  for (const [y] of op) s += edge([[78, 548], [left, y]], { end: null });
  for (const [y] of adm) s += edge([[78, 708], [left, y]], { end: null });
  for (const [y, t] of [...op, ...adm]) s += uc(A.cx, y, A.rx, A.ry, t);

  // include interni alla colonna
  s += edge([[A.cx, 175 - A.ry], [A.cx, 85 + A.ry]], { dash: true, end: 'open' });
  s += label(A.cx + 8, 134, '«include»', { anchor: 'start' });
  s += edge([[A.cx, 335 - A.ry], [A.cx, 255 + A.ry]], { dash: true, end: 'open' });
  s += label(A.cx + 8, 299, '«include»', { anchor: 'start' });

  // Colonna destra: tool MCP e pulizia
  const tool = { cx: 505, cy: 175, rx: 105, ry: 27 };
  s += uc(tool.cx, tool.cy, tool.rx, tool.ry, [{ t: 'Invocare un tool MCP', bold: true }, '(dettaglio nella figura seguente)'], { accent: true, size: 12 });
  const from = onEllipse(A.cx, 85, A.rx, A.ry, tool.cx, tool.cy);
  const to = onEllipse(tool.cx, tool.cy, tool.rx, tool.ry, A.cx, 85);
  s += edge([from, to], { dash: true, end: 'open' });
  s += label((from[0] + to[0]) / 2 + 8, (from[1] + to[1]) / 2 - 4, '«include»');
  s += uc(505, 720, 118, 27, ['Pulizia giornaliera', '(sessioni, run, conferme, audit)'], { size: 12 });

  // Attori di sistema a destra
  s += actor(705, 90, ['Modello', 'linguistico'], '«sistema»');
  s += edge([[683, 80], [A.cx + A.rx, 85]], { end: null });
  s += actor(705, 720, ['Vercel Cron'], '«sistema»');
  s += edge([[683, 712], [505 + 118, 720]], { end: null });
  return svg(W, H, s);
}

// ───────────────────────────── Casi d'uso: tool MCP ─────────────────────────────
function useCaseTool() {
  const W = 760;
  const H = 540;
  let s = '';
  s += rect(20, 20, 720, 505, { fill: '#fcfcfd', rx: 4 });
  s += T(36, 42, "AI Business Agent · casi d'uso dei tool MCP", { size: 13, weight: 700, anchor: 'start' });
  const hub = { cx: 380, cy: 240, rx: 125, ry: 30 };
  const reads = [
    [115, ['Cercare prodotti e', 'verificare disponibilità']],
    [295, ['Consultare clienti', 'e storico']],
    [475, ['Consultare ordini']],
    [655, ['Analizzare le vendite']],
  ];
  const writes = [
    [160, ['Creare un ordine']],
    [380, ['Annullare un ordine']],
    [600, ['Rettificare il magazzino']],
  ];
  const appr = { cx: 380, cy: 478, rx: 175, ry: 30 };
  const R = { y: 110, rx: 82, ry: 31 };
  const Wr = { y: 370, rx: 100, ry: 28 };

  for (const [x] of reads) {
    const a = onEllipse(x, R.y, R.rx, R.ry, hub.cx, hub.cy);
    const b = onEllipse(hub.cx, hub.cy, hub.rx, hub.ry, x, R.y);
    s += edge([a, b], { dash: true, end: 'open' });
    s += label((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 4, '«extend»', { size: 11.5 });
  }
  for (const [x] of writes) {
    const a = onEllipse(x, Wr.y, Wr.rx, Wr.ry, hub.cx, hub.cy);
    const b = onEllipse(hub.cx, hub.cy, hub.rx, hub.ry, x, Wr.y);
    s += edge([a, b], { dash: true, end: 'open' });
    s += label((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 4, '«extend»', { size: 11.5 });
    const c = onEllipse(x, Wr.y, Wr.rx, Wr.ry, appr.cx, appr.cy);
    const d = onEllipse(appr.cx, appr.cy, appr.rx, appr.ry, x, Wr.y);
    s += edge([c, d], { dash: true, end: 'open' });
    s += label((c[0] + d[0]) / 2, (c[1] + d[1]) / 2 + 4, '«include»', { size: 11.5 });
  }
  for (const [x, t] of reads) s += uc(x, R.y, R.rx, R.ry, t, { size: 12 });
  s += uc(hub.cx, hub.cy, hub.rx, hub.ry, [{ t: 'Invocare un tool MCP', bold: true }], { accent: true, size: 13 });
  for (const [x, t] of writes) s += uc(x, Wr.y, Wr.rx, Wr.ry, t, { size: 12.5 });
  s += uc(appr.cx, appr.cy, appr.rx, appr.ry, ['Approvare o rifiutare la scrittura', '(anteprima del server, conferma umana)'], { size: 12.5 });
  s += T(36, 185, 'tool di lettura', { size: 11.5, anchor: 'start', italic: true, fill: MUTED });
  s += T(36, 318, 'tool di scrittura', { size: 11.5, anchor: 'start', italic: true, fill: MUTED });
  return svg(W, H, s);
}

export const PRINT_DIAGRAMS = {
  architettura,
  'stato-run': statoRun,
  'classi-mcp-sintesi': classiMcp,
  'classi-harness-sintesi': classiHarness,
  'use-case-attori': useCaseAttori,
  'use-case-tool': useCaseTool,
};
