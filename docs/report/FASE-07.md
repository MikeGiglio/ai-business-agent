# Report FASE 07 — Integrazione dei modelli AI

**Data:** 30/11/2026 · **Esito:** 🟡 **parzialmente superata.**
- Adattatori dei 4 fornitori implementati e testati.
- Ciclo completo verificato con un **modello reale locale** (Ollama `qwen3.5:4b`).
- Le chiamate reali ad Anthropic (modello principale), OpenAI e Gemini **richiedono le chiavi API dello studente**: senza chiave, i relativi modelli risultano "non configurati" in modo controllato (C07).

## Deliverable

| Elemento | File |
|---|---|
| Adattatore Anthropic (Messages API, ciclo manuale, `disable_parallel_tool_use`, nessuna `temperature`, contenuto dell'assistente restituito tale e quale, prompt caching su system + tool, errori tipizzati) | `src/server/providers/anthropic-provider.ts` |
| Adattatore OpenAI-compatibile (OpenAI `gpt-6-luna` con `reasoning_effort`, Gemini con endpoint compatibile e schemi ripuliti) | `openai-compatible-provider.ts` |
| Adattatore Ollama (locale o Cloud, `num_ctx`, `think: false`, token da `prompt_eval_count`/`eval_count`) | `ollama-provider.ts` |
| Fabbrica: unico punto che conosce i fornitori; chiave mancante → errore chiaro, nessun crash (C07) | `factory.ts` |
| Verifica di disponibilità dalle API "models" dei fornitori, salvata in `ai_models` (C06) | `availability.ts`, `scripts/check-models.ts` (`npm run models:check`) |
| Prompt di sistema **v2** (regola 9, nata dalla prova reale) | `src/server/harness/prompt-builder.ts` |

## Evidenze reali (30/11/2026)

**Test automatici: 111/111.** Gli 8 nuovi test unitari verificano le **conversioni** degli adattatori con input scritti a mano; non sono risposte reali dei modelli.

**Prova con il modello locale reale** (CLI → harness → HTTP `/api/mcp` → PostgreSQL; RTX 5070 8 GB):

| Scenario | Prompt | Esito | Note | Evidenza |
|---|---|---|---|---|
| TS-02 disponibilità | v1 | ✅ | `check_stock` corretto, risposta "40 unità". 14,2 s alla prima chiamata (caricamento del modello), poi circa 1 s | `cli-ollama-qwen35-4b-prompt-v1.txt` |
| TS-06 ordine | v1 | ⚠️ | Il modello ha chiesto la conferma **in chat** invece di proporre `create_order`: doppia conferma. Il sistema ha comunque bloccato la scrittura fino alla conferma vera. Nella prova la risposta alla conferma non era "s", quindi rifiuto e **nessuna scrittura** (comportamento corretto) | idem |
| TS-06 ordine | **v2** | ✅ | `check_stock` → `get_customer` → anteprima → "s" → `ORD-2026-01001`, giacenza 35, risposta corretta (4 iterazioni, 11.960 token in / 326 out) | `cli-ollama-qwen35-4b-prompt-v2.txt` |
| TS-12 fuori ambito | v2 | ❌ | Il modello da 4B ha **scritto la poesia** nonostante la regola 3 | idem |
| TS-11 ambiguo | v2 | 🟡 | Chiede chiarimento senza scrivere, ma afferma "molti clienti" **senza aver interrogato** `get_customer` | idem |

Costo stimato: 0 $, perché il modello locale ha prezzo 0 nel catalogo. I token sono quelli **reali** restituiti da Ollama.

**Disponibilità dei modelli** (`npm run models:check`, `docs/evidence/fase-07/models-check.json`):
- Ollama `qwen3.5:4b`: disponibile;
- Anthropic, OpenAI, Gemini: "unknown", chiavi non configurate.

## Analisi (materiale per l'elaborato)

1. La **sicurezza non dipende dal modello**: anche quando il modello si comporta male (doppia conferma, fuori ambito), nessuna scrittura avviene senza la conferma dell'utente.
2. I **modelli piccoli locali** gestiscono bene i flussi guidati dai tool, ma rispettano meno le regole del prompt (ambito, nessuna invenzione). È il compromesso costo/qualità da discutere con i dati del Test Center (FASE 11).
3. **Miglioramento del prompt guidato dalle evidenze:** v1 → v2, entrambe le versioni registrate.

## Cosa manca per chiudere la FASE 07

1. **`ANTHROPIC_API_KEY`** (obbligatoria, modello principale Haiku 5.5): prova reale degli scenari, verifica del comportamento dei blocchi di ragionamento nel ciclo, conferma dei campi di usage.
2. Facoltative: `GEMINI_API_KEY` (piano gratuito) e `OPENAI_API_KEY`, per il confronto tra fornitori.
