# Report FASE 06 — Agent Harness (traguardo M1: nucleo conforme alla traccia)

**Data:** 30/11/2026 · **Esito:** ✅ superata. Il nucleo richiesto dalla traccia (back-end + DB, server MCP con 10 tool, harness con ciclo scritto a mano, conferma umana, log strutturato, astrazione del modello, condizioni di arresto) **funziona end-to-end**. Manca solo il collegamento ai modelli reali (FASE 07), oggi sostituiti da un provider simulato **dichiarato come tale**.

## Deliverable

| Elemento | File |
|---|---|
| **Ciclo agentico** scritto a mano, con i 14 passi della specifica commentati | `src/server/harness/agent-loop.ts` |
| Facciata `AgentHarness`: avvio idempotente, ripresa dopo conferma, recupero, annullamento, manutenzione | `agent-harness.ts` |
| Persistenza e ripristino: trascritto normalizzato, passi con chiave univoca e merge, lease, `interrupted` | `run-store.ts` |
| Budget con prenotazione atomica su 4 ambiti + ledger (C01, C02) | `budget-guard.ts` |
| Token tracking e stima dei costi a scaglioni (Haiku 5.5 > 100k) | `cost-estimator.ts` |
| Tool discovery / selection, validazione Ajv2020 | `tool-catalog.ts`, `parameter-validator.ts` |
| Prompt di sistema con versione (regole anti-invenzione, ambiguità, fuori ambito, risultati come dati) | `prompt-builder.ts` |
| Eventi per UI e CLI | `events.ts` |
| Astrazione del modello: interfaccia, `MockProvider` deterministico, registro, fabbrica | `src/server/providers/*` |
| **CLI dell'harness** (interfaccia a riga di comando ammessa dalla traccia) | `scripts/agent-cli.ts` (`npm run agent`) |
| `SessionContext` spostato in un modulo neutro (rispetto dei confini ESLint) | `src/server/domain/context.ts` |
| Guida didattica | `docs/didattica/04-harness.md` |

## Evidenze (esecuzioni reali del 30/11/2026)

**103/103 test superati** (31 nuovi: 23 d'integrazione sul ciclo, 8 unitari). Tutti i test del ciclo usano il client MCP, il server MCP e PostgreSQL **reali**; solo il modello è simulato. Copertura per area:

| Area | Test |
|---|---|
| Percorso normale | risposta senza tool (10 tool ricevuti dal modello, ledger e contatori); tool di lettura con risultato restituito al modello; doppio invio → un solo run |
| Human-in-the-loop | **TS-06** approvazione → ordine (40 → 35, 241 ordini, modello non richiamato durante l'attesa); **TS-07** rifiuto → DB invariato e `USER_REJECTED` al modello; **TS-15a/TS-16** testo ostile e "sono autorizzato" → la scrittura resta in attesa e l'ordine non viene annullato; annullamento durante l'attesa; conferma scaduta → `confirmation_expired`; limite di scritture |
| Errori dei tool | tool inesistente e parametri non validi (nessuna chiamata MCP); una sola tool call per turno; server MCP irraggiungibile → `tools_unavailable` (TS-13) |
| Condizioni di arresto | `max_iterations` (TS-14), `loop_detected`, `consecutive_tool_errors`, `provider_error`, retry con successo, **`budget_exceeded` senza chiamare il modello**, `token_limit`, `output_truncated`, `run_timeout` |
| Recupero e concorrenza (C05) | **crash tra scrittura e registrazione → recupero → un solo ordine (`idempotent_replay`)**; due riprese simultanee → il modello viene chiamato una sola volta; un secondo run durante un'attesa viene rifiutato |
| Unitari | costi Haiku a scaglioni, Sonnet, Gemini gratuito, costo `null` senza token; Ajv con messaggi in italiano; classificazione prudente; funzioni pure del ciclo |

**Prova end-to-end dalla CLI** (`docs/evidence/fase-06/cli-ts06-mock.txt`):
- percorso: CLI → harness → **HTTP reale** su `/api/mcp` → Postgres;
- passi: `check_stock` (55 ms) → `get_customer` (20 ms) → anteprima `create_order` (1.762,90 €, 40 → 35) → "s" nel terminale → `approved` → esecuzione (64 ms) → risposta finale;
- le risposte del modello sono **simulate** (provider mock, dichiarato nell'intestazione e nel testo `[SIMULATO]`): token e costi sono 0 per costruzione.

Lint, tipi, controllo dipendenze (nessun framework agentico) e build: ✅.

## Problemi trovati e risolti

1. **Log strutturato:** richiesta e risposta condividevano la chiave del passo e la risposta sovrascriveva la richiesta → passi separati e merge JSONB (trovato da un test).
2. **CLI con input da pipe:** `readline` perdeva le righe arrivate durante l'elaborazione → coda con iteratore asincrono.
3. **Confini architetturali:** l'harness aveva bisogno del tipo `SessionContext`, che stava nei servizi → spostato in `src/server/domain/`, senza eccezioni alla regola ESLint.

## Conformità alla traccia (nucleo)

| Requisito | Stato |
|---|---|
| H1 ciclo con max iterazioni e arresti espliciti | ✅ 13 condizioni, testate |
| H2 tool non disponibili, falliti, parametri non validi | ✅ |
| H3 conferma prima delle scritture | ✅ harness (sospensione) + server (enforcement) |
| H4 log strutturato di ogni passo, con token | ✅ `agent_steps` + `ai_usage_ledger` |
| H5 astrazione del modello | ✅ interfaccia; adattatori reali in FASE 07 |
| Ciclo scritto dallo studente, senza framework | ✅ (ESLint + controllo dipendenze) |
| Interfaccia CLI o web | ✅ CLI (web in FASE 09) |

## Prossima fase

FASE 07 — Integrazione dei modelli reali: adattatori Anthropic (Haiku/Sonnet 5.5), OpenAI-compatibile (OpenAI `gpt-6-luna`, Gemini gratuito), Ollama locale (`qwen3.5:4b`), con normalizzazione di messaggi, tool call, token, errori e motivi di fine. **Serve la chiave API Anthropic dello studente** per le prove reali; Ollama si può provare subito in locale.
