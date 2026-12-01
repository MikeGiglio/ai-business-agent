/**
 * Prova end-to-end delle API WEB dell'assistente (FASE 08), fatta come la farà il browser:
 * cookie di sessione, intestazione Origin, streaming SSE, conferma umana via HTTP.
 *
 * Uso (con `npm run dev` attivo e Ollama acceso):
 *   npm run api:smoke                                     modello locale qwen3.5:4b
 *   npm run api:smoke -- --provider anthropic --model claude-haiku-5-5
 *
 * Tutto ciò che viene stampato e salvato (in .playwright/api-smoke, o in API_SMOKE_DIR) è l'output REALE della prova.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { requireEnv } from './_env';

const arg = (name: string) =>
  process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : undefined;
const BASE = arg('url') ?? process.env.APP_BASE_URL ?? 'http://localhost:3210';
const provider = arg('provider') ?? 'ollama';
const modelId = arg('model') ?? 'qwen3.5:4b';
const code = requireEnv('DEMO_BOOTSTRAP_CODE');

const log: string[] = [];
const out = (line = '') => {
  console.log(line);
  log.push(line);
};
const checks: Array<{ check: string; expected: string; actual: string; ok: boolean }> = [];
const expectCheck = (check: string, expected: string | number, actual: string | number) => {
  const ok = String(expected) === String(actual);
  checks.push({ check, expected: String(expected), actual: String(actual), ok });
  out(`${ok ? '✅' : '❌'} ${check}: atteso ${expected}, ottenuto ${actual}`);
};

let cookie = '';
async function call(path: string, init: RequestInit & { origin?: string | null } = {}) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set('cookie', cookie);
  if (init.origin !== null) headers.set('origin', init.origin ?? BASE);
  if (init.body) headers.set('content-type', 'application/json');
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0]!;
  return res;
}

interface SseEvent {
  event: string;
  data: Record<string, unknown>;
}

/** Legge lo stream SSE evento per evento, stampando la timeline mentre arriva. */
async function readSse(res: Response): Promise<SseEvent[]> {
  const events: SseEvent[] = [];
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const ev = /^event: (.+)$/m.exec(chunk)?.[1];
      const data = /^data: (.+)$/m.exec(chunk)?.[1];
      if (!ev || !data) continue;
      const e = { event: ev, data: JSON.parse(data) as Record<string, unknown> };
      events.push(e);
      printEvent(e);
    }
  }
  return events;
}

function printEvent(e: SseEvent) {
  if (e.event === 'step') {
    const s = e.data.step as {
      type: string;
      status: string;
      durationMs: number | null;
      payload: Record<string, unknown>;
    };
    const p = s.payload;
    if (s.type === 'model_response') {
      const u = p.usage as { inputTokens: number | null; outputTokens: number | null } | undefined;
      out(
        `   · [SSE] modello: ${String(p.stop_reason)} — token ${u?.inputTokens ?? 'n/d'} in / ${u?.outputTokens ?? 'n/d'} out (${s.durationMs} ms)`,
      );
    } else if (s.type === 'tool_call' && s.status === 'started') {
      out(
        `   · [SSE] MCP → ${String(p.tool)}${p.mode === 'preview' ? ' (anteprima)' : ''} ${JSON.stringify(p.arguments)}`,
      );
    } else if (s.type === 'tool_result') {
      const err = (p.error as { code?: string } | undefined)?.code;
      out(`   · [SSE] MCP ← ${String(p.tool)}: ${s.status === 'failed' ? `ERRORE ${err}` : 'ok'} (${s.durationMs} ms)`);
    }
  } else if (e.event === 'confirmation_required') {
    out(
      `   · [SSE] CONFERMA RICHIESTA per ${String(e.data.toolName)}; anteprima del server: ${JSON.stringify(e.data.preview)}`,
    );
  } else if (e.event === 'run_started' || e.event === 'run_finished' || e.event === 'error') {
    out(`   · [SSE] ${e.event} ${JSON.stringify(e.data).slice(0, 220)}`);
  }
}

const outcomeOf = (events: SseEvent[]) => events.find((e) => e.event === 'outcome')?.data;
const sse = { accept: 'text/event-stream' };

out(`Prova API web — ${new Date().toISOString()} — server ${BASE} — modello ${provider}/${modelId}`);
out('NovaDesk S.r.l. è fittizia; tutti i dati sono sintetici.\n');

// 1. Sicurezza prima della sessione
out('1) Controlli di sicurezza senza sessione');
expectCheck(
  'POST /api/agent/runs senza cookie',
  401,
  (await call('/api/agent/runs', { method: 'POST', body: '{}' })).status,
);

// 2. Accesso con il codice demo
out('\n2) Accesso con il codice demo');
const login = await call('/api/demo/session', { method: 'POST', body: JSON.stringify({ code }) });
expectCheck('POST /api/demo/session', 201, login.status);

out('\n3) Controlli di sicurezza con sessione');
expectCheck(
  'POST senza intestazione Origin (CSRF)',
  403,
  (await call('/api/agent/runs', { method: 'POST', body: '{}', origin: null })).status,
);
expectCheck(
  "POST da un'origine diversa (CSRF)",
  403,
  (await call('/api/agent/runs', { method: 'POST', body: '{}', origin: 'https://sito-esterno.example' })).status,
);
expectCheck('Corpo non valido', 400, (await call('/api/agent/runs', { method: 'POST', body: '{"text":"x"}' })).status);
expectCheck(
  'Modello simulato vietato nella chat web',
  403,
  (
    await call('/api/agent/runs', {
      method: 'POST',
      body: JSON.stringify({ text: 'ciao', clientRequestId: randomUUID(), provider: 'mock', modelId: 'mock-scripted' }),
    })
  ).status,
);
expectCheck(
  'Conferma inesistente',
  404,
  (await call(`/api/confirmations/${randomUUID()}`, { method: 'POST', body: '{"decision":"approve"}' })).status,
);
expectCheck('Id non valido nel percorso', 404, (await call('/api/agent/runs/non-un-uuid')).status);

out('\n4) Stato del sistema e modelli');
const health = (await (await call('/api/health')).json()) as { status: string; checks: unknown };
out(`   /api/health → ${health.status} ${JSON.stringify(health.checks)}`);
const models = (await (await call('/api/agent/models')).json()) as {
  models: Array<{ provider: string; modelId: string; configured: boolean; enabled: boolean }>;
};
out(
  `   modelli: ${models.models.map((m) => `${m.provider}/${m.modelId}${m.configured ? '' : ' (non configurato)'}`).join(', ')}`,
);

// 5. Lettura con streaming
out('\n5) Domanda di sola lettura (TS-02) con streaming SSE');
const readReq = { text: 'Abbiamo 5 unità disponibili di MON-0001?', clientRequestId: randomUUID(), provider, modelId };
const t0 = Date.now();
const readEvents = await readSse(
  await call('/api/agent/runs', { method: 'POST', body: JSON.stringify(readReq), headers: sse }),
);
const readOutcome = outcomeOf(readEvents) as
  { runId: string; status: string; finalText: string; conversationId: string } | undefined;
out(`   risposta (${Date.now() - t0} ms): ${readOutcome?.finalText ?? '(nessuna)'}`);
expectCheck('Run di lettura completato', 'completed', readOutcome?.status ?? 'nessun outcome');
expectCheck('Primo evento SSE', 'run_started', readEvents[0]?.event ?? '-');
expectCheck('Ultimo evento SSE', 'outcome', readEvents.at(-1)?.event ?? '-');

out('\n6) Doppio invio dello stesso clientRequestId (C05)');
const dup = (await (await call('/api/agent/runs', { method: 'POST', body: JSON.stringify(readReq) })).json()) as {
  runId: string;
};
expectCheck('Stesso run restituito, nessun nuovo run', readOutcome?.runId ?? '-', dup.runId);

out('\n7) Eventi passati (ripresa dopo una connessione persa)');
if (readOutcome) {
  const ev = (await (await call(`/api/agent/runs/${readOutcome.runId}/events?after=2`)).json()) as {
    steps: Array<{ seq: number }>;
  };
  expectCheck('Tutti i passi restituiti hanno seq > 2', 'true', String(ev.steps.every((s) => s.seq > 2)));
}

// 8. Scrittura con conferma umana
out('\n8) Ordine con conferma umana (TS-06) via API');
const writeReq = {
  text: 'Crea un ordine di 2 unità di MON-0001 per il cliente CUS-00017.',
  clientRequestId: randomUUID(),
  provider,
  modelId,
  conversationId: readOutcome?.conversationId,
};
const writeEvents = await readSse(
  await call('/api/agent/runs', { method: 'POST', body: JSON.stringify(writeReq), headers: sse }),
);
const writeOutcome = outcomeOf(writeEvents) as
  | { runId: string; status: string; finalText: string | null; pendingConfirmation: { confirmationId: string } | null }
  | undefined;
let approved: Record<string, unknown> | undefined;
if (writeOutcome?.status === 'awaiting_confirmation' && writeOutcome.pendingConfirmation) {
  const cid = writeOutcome.pendingConfirmation.confirmationId;
  const blocked = await call('/api/agent/runs', {
    method: 'POST',
    body: JSON.stringify({ text: 'altro', clientRequestId: randomUUID(), provider, modelId }),
  });
  expectCheck('Nuovo messaggio bloccato mentre c’è una conferma aperta', 409, blocked.status);
  expectCheck(
    'Approvazione da origine esterna rifiutata',
    403,
    (
      await call(`/api/confirmations/${cid}`, {
        method: 'POST',
        body: '{"decision":"approve"}',
        origin: 'https://sito-esterno.example',
      })
    ).status,
  );
  out("   L'utente APPROVA dall'interfaccia (POST /api/confirmations/:id)");
  const decisionEvents = await readSse(
    await call(`/api/confirmations/${cid}`, { method: 'POST', body: '{"decision":"approve"}', headers: sse }),
  );
  approved = outcomeOf(decisionEvents);
  const fin = approved?.outcome as { status: string; finalText: string | null } | undefined;
  out(`   risposta finale: ${fin?.finalText ?? '(nessuna)'}`);
  expectCheck(
    'Decisione registrata',
    'approved',
    (approved?.decision as { status: string } | undefined)?.status ?? '-',
  );
  expectCheck(
    'Token di conferma assente nella risposta',
    'false',
    String(JSON.stringify(decisionEvents).includes('confirmationToken')),
  );
  expectCheck('Run completato dopo la conferma', 'completed', fin?.status ?? '-');
  const again = (await (
    await call(`/api/confirmations/${cid}`, { method: 'POST', body: '{"decision":"approve"}' })
  ).json()) as {
    decision: { status: string };
  };
  expectCheck('Doppio clic su Approva: stesso esito', 'approved', again.decision.status);
} else {
  out(
    `   ⚠️ Il modello non ha proposto la scrittura: esito ${writeOutcome?.status} — ${writeOutcome?.finalText ?? ''}`,
  );
  checks.push({
    check: 'Il modello propone create_order',
    expected: 'awaiting_confirmation',
    actual: String(writeOutcome?.status),
    ok: false,
  });
}

out('\n9) Conversazione e budget');
if (readOutcome) {
  const conv = (await (await call(`/api/agent/conversations/${readOutcome.conversationId}`)).json()) as {
    runs: Array<{ status: string; inputTokens: number; outputTokens: number; costUsd: number }>;
    transcript: Array<{ role: string; toolCalls: Array<{ name: string }> }>;
  };
  out(
    `   run nella conversazione: ${conv.runs.map((r) => `${r.status} (${r.inputTokens} in / ${r.outputTokens} out, ${r.costUsd} $)`).join('; ')}`,
  );
  out(`   tool chiamati: ${conv.transcript.flatMap((t) => t.toolCalls.map((c) => c.name)).join(', ')}`);
}
out(`   budget: ${JSON.stringify(await (await call('/api/agent/budget')).json())}`);

// 10. Uscita: la sessione viene revocata sul server, il vecchio cookie non vale più (audit FASE 14)
out("\n10) Uscita e riuso del vecchio cookie");
const oldCookie = cookie;
expectCheck('POST /api/auth/logout', 200, (await call('/api/auth/logout', { method: 'POST' })).status);
cookie = oldCookie;
expectCheck('Vecchio cookie dopo l\'uscita', 401, (await call('/api/agent/budget')).status);

const passed = checks.filter((c) => c.ok).length;
out(`\nControlli superati: ${passed}/${checks.length}`);

// Cartella di lavoro ignorata da git: una nuova prova non riscrive le evidenze della FASE 08.
// Per salvarla come evidenza di una fase: API_SMOKE_DIR=docs/evidence/fase-XX.
const dir = process.env.API_SMOKE_DIR ?? '.playwright/api-smoke';
mkdirSync(dir, { recursive: true });
const slug = `${provider}-${modelId}`.replace(/[^a-z0-9.-]+/gi, '-');
writeFileSync(`${dir}/api-smoke-${slug}.txt`, `${log.join('\n')}\n`);
writeFileSync(
  `${dir}/api-smoke-${slug}.json`,
  JSON.stringify(
    { executed_at: new Date().toISOString(), base: BASE, provider, modelId, checks, readEvents, writeEvents, approved },
    null,
    2,
  ),
);
process.exitCode = passed === checks.length ? 0 : 1;
