# Verifiche tecniche — FASE 01 (30/11/2026)

Questo documento raccoglie **solo fatti verificati**, con la fonte di ciascuno. Quando un dato non è stato trovato su una fonte ufficiale è scritto esplicitamente.

## 1. Versioni dei pacchetti (`npm view <pacchetto> version`, 30/11/2026)

| Pacchetto | Ultima versione | Scelta | Motivo |
|---|---|---|---|
| `next` / `eslint-config-next` | 16.4.6 | **16.4.6** | Ultima stabile della linea 16 |
| `react`, `react-dom` | 19.3.1 | **19.3.1** | Compatibile con `next@16.4.6` (peer `^19.0.0`) |
| `typescript` | 7.0.2 (`latest`) | **6.0.3** | `typescript-eslint@8.74.0` supporta solo `>=4.8.4 <6.1.0`. TypeScript 7 (compilatore nativo) è troppo recente per l'ecosistema di lint |
| `@modelcontextprotocol/server` / `client` | 2.4.0 | **2.4.0** | Linea stabile v2, protocollo 2026-07-28. Dipendono da `zod ^4.2.0` |
| `@modelcontextprotocol/sdk` (v1) | 1.32.2 | non usata | Solo manutenzione, protocollo 2025 |
| `mcp-handler` | 2.4.0 | non usata (riserva) | L'SDK v2 ha già `createMcpHandler` |
| `zod` | 4.6.7 | **4.6.7** | Richiesto dall'SDK MCP v2 |
| `drizzle-orm` / `drizzle-kit` | 0.45.4 / 0.31.11 (`latest`); 1.0.0-rc.6 (`rc`) | **0.45.4 / 0.31.11** | La 1.0 è ancora release candidate |
| `pg` / `@types/pg` | 8.23.1 | **8.23.1** | Transazioni interattive (spike D) |
| `@vercel/functions` | 3.12.0 | **3.12.0** | Espone `attachDatabasePool` (verificato nei tipi) |
| `@anthropic-ai/sdk` | 1.14.0 | **1.14.0** | Client ufficiale Anthropic |
| `openai` | 7.65.0 | **7.65.0** | Client ufficiale OpenAI (anche per endpoint compatibili) |
| `ollama` | 0.6.4 | **0.6.4** | Client ufficiale Ollama |
| `ajv` | 8.20.0 | **8.20.0** | Validazione JSON Schema 2020-12 nell'harness |
| `jose` | 6.2.18 | **6.2.18** | Token firmati per l'endpoint MCP |
| `vitest` | 5.1.2 | **5.1.2** | Test |
| `@playwright/test` | 1.65.1 | **1.65.1** | E2E UI e screenshot |
| `tailwindcss` | 4.3.5 | **4.3.5** | — |
| `shadcn` (CLI) | 4.23.1 | **4.23.1** | — |
| `eslint` | 10.16.0 | **9.39.5** | `eslint-plugin-react` (incluso in `eslint-config-next`) supporta solo ESLint fino alla 9 (verificato in FASE 02) |
| `@faker-js/faker` | 10.6.0 | **10.6.0** | Dati sintetici con seme fisso |
| `mermaid` | 12.4.0 | **12.4.0** | Diagrammi (casi d'uso solo in beta → PlantUML) |
| `recharts` | 3.11.3 | **3.11.3** | Grafici |
| `@tanstack/react-table` | 9.3.1 | **9.3.1** | Tabelle |
| `next-themes`, `sonner`, `lucide-react`, `react-markdown`, `tsx` | 0.4.6, 2.0.8, 1.84.0, 10.1.0, 4.23.15 | stesse | — |

Ambiente di sviluppo verificato: Node.js **24.11.1**, npm 11.6.2, Git 2.55, Docker 29.8.1, Ollama 0.34.2, GPU NVIDIA RTX 5070 Laptop (8 GB VRAM), 16 GB RAM, Windows 11.
Non installati (servono più avanti): GitHub CLI `gh`, Vercel CLI, `neonctl` (si possono usare con `npx`).

## 2. Modelli AI e prezzi (solo documentazione ufficiale)

### Anthropic — fonti: [models/overview](https://platform.claude.com/docs/en/about-claude/models/overview), [pricing](https://platform.claude.com/docs/en/about-claude/pricing), [model-deprecations](https://platform.claude.com/docs/en/about-claude/model-deprecations), [models/list](https://platform.claude.com/docs/en/api/models/list)

| Modello | ID API | Stato | Ritiro non prima del | Input $/MTok | Output $/MTok | Cache write 5m / 1h | Cache read | Contesto / output max |
|---|---|---|---|---|---|---|---|---|
| Claude Haiku 5.5 (**principale**) | `claude-haiku-5-5` | Active (rilascio 07/10/2026) | 07/10/2027 | **0,10** (prompt ≤ 100k) · 0,50 (> 100k) | **0,50** · 2,50 (> 100k) | 0,125 / 0,20 · (0,625 / 1 oltre 100k) | 0,01 · 0,05 | 1M / 128K |
| Claude Sonnet 5.5 (**avanzato**) | `claude-sonnet-5-5` | Active (rilascio 28/09/2026) | 28/09/2027 | **2** | **10** | 2,50 / 4 | 0,10 | 1M / 128K |

Note ufficiali che incidono sul codice:
- Haiku 5.5 ha **prezzo a scaglioni**: se il prompt totale supera 100.000 token, **tutte** le voci passano alla tariffa alta. Lo stimatore dei costi lo deve gestire.
- **`temperature`, `top_p`, `top_k` restituiscono errore 400** sui modelli attuali: l'adattatore non li invia.
- Haiku 5.5 e Sonnet 5.5 usano il **ragionamento adattivo** (effort predefinito: medium per Haiku, high per Sonnet). Va gestito il passaggio dei blocchi di ragionamento tra un turno e l'altro (verifica in FASE 07).
- Sonnet 5.5 **non supporta** `tool_choice` forzato (`any`/`tool` → 400). Noi usiamo solo `auto`, quindi nessun impatto.
- `disable_parallel_tool_use`: **non trovato** nelle pagine lette → da verificare nei tipi dell'SDK in FASE 07. In ogni caso l'harness esegue **una sola** tool call per turno e risponde alle altre con un errore esplicito.
- `GET /v1/models` esiste e restituisce `lifecycle` (active/deprecated/retired): lo usiamo per la verifica di disponibilità.
- Già ritirati o in ritiro: `claude-sonnet-4-5` (ritiro 30/11/2026), `claude-opus-4-5` (22/01/2027).

### OpenAI — fonti: [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna), [pricing](https://developers.openai.com/api/docs/pricing), [Chat Completions reference](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)

| Modello | ID | Input / cached / output $/MTok | Contesto / output max | Nota |
|---|---|---|---|---|
| GPT-6 Luna (alternativo) | `gpt-6-luna` | 0,10 / 0,01 / 0,50 | 1.050.000 / 128.000 | **Chat Completions supporta il function calling solo con `reasoning_effort: "none"`** (dato ufficiale) |

`tools`, `tool_choice` e `parallel_tool_calls` sono documentati. I nomi dei campi `usage.prompt_tokens`/`completion_tokens` vengono da un riassunto della pagina, non da un testo letto parola per parola: **da verificare in FASE 07** con una chiamata reale.

### Google Gemini — fonti: [models/gemini-3.8-flash](https://aistudio.google.com/docs/models/gemini-3.8-flash), [models/gemini-3.5-flash-lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [pricing](https://aistudio.google.com/docs/pricing), [openai compatibility](https://aistudio.google.com/docs/openai)

| Modello | ID | Piano gratuito | Prezzo a pagamento $/MTok | Contesto |
|---|---|---|---|---|
| Gemini 3.8 Flash (alternativa **gratuita**) | `gemini-3.8-flash` | Sì | 0,75 / 3,75 fino al 31/12/2026; 1,50 / 7,50 dal 01/01/2027 | 1.048.576 / 65.536 |
| Gemini 3.5 Flash-Lite | `gemini-3.5-flash-lite` | Sì | 0,30 / 2,50 | 1.048.576 / 65.536 |

- Endpoint compatibile OpenAI: `https://generativelanguage.googleapis.com/v1beta/openai/` (con tools). Google lo dichiara **ancora in beta**.
- **Nel piano gratuito i contenuti sono usati per migliorare i prodotti Google.** Va bene solo perché i nostri dati sono sintetici; va dichiarato nell'elaborato.
- La pagina della documentazione è passata da `ai.google.dev` a `aistudio.google.com`.

### Ollama (locale) — verificato sulla macchina di sviluppo

| Modello | Capacità dichiarate | Esito spike F |
|---|---|---|
| `qwen3.5:4b` (Q4_K_M, 3,3 GB) | completion, vision, **tools**, thinking | Tool call corretta; 365 token in ingresso, 44 in uscita; 1,0 s a caldo |
| `qwen3.5:2b` | idem | non provato |

## 3. Verifica del nome dell'impresa

Ricerca web del 30/11/2026 su "NovaDesk S.r.l." e "Novadesk": **nessuna impresa o prodotto con questo nome esatto**.
Nomi simili trovati (diversi): *Novadesko* (software finanziario), *Nomadesk* (file sharing), *Novadek Technologies*, *Novade*, *Desk S.r.l.* (Piove di Sacco).
Decisione: si usa **NovaDesk S.r.l.**, con questa avvertenza sempre visibile nell'app e nell'elaborato:
> *NovaDesk S.r.l. è un'impresa interamente fittizia, creata per un Project Work universitario. Dati, persone e ordini sono sintetici. Ogni riferimento a imprese reali è casuale.*

## 4. Spike

Dettagli ed esiti in [`spikes/README.md`](../../spikes/README.md).
