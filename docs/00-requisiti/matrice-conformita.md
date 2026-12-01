# Matrice di conformità ai requisiti

Documento **vivo**: si aggiorna alla fine di ogni fase. Ogni riga dice dove il requisito è implementato, come è verificato e dove è documentato.

**Legenda stato:** ⏳ pianificato · 🔧 in corso · 🧪 verificato con prova tecnica · ✅ implementato e testato · ⚠️ attenzione / da chiarire

Ultimo aggiornamento: **FASE 15 — 01/12/2026**

## A. Requisiti obbligatori della traccia (R)

| ID | Requisito (fonte) | Implementazione prevista | Verifica | Documentazione | Stato |
|---|---|---|---|---|---|
| R01 | A0 Impresa, processo, compiti dell'agente | NovaDesk S.r.l. (fittizia, nome verificato); processo "evasione ordini e gestione magazzino" in back-office | Scenari 1–9 | Elaborato cap. 1–2, pagina Presentazione | ✅ elaborato cap. 1: impresa, processo di evasione ordini e magazzino, compiti dell'agente, motivazioni (FASE 15) |
| R02 | A1 Back-end + DB relazionale + dati sintetici | Next.js lato server, Business Services, PostgreSQL 18.7 (Neon in produzione e Docker in locale, allineati in FASE 14), Drizzle 0.45, seed deterministico | Test servizi e integrità seed | `database.md`, ER | ✅ DB, seed e Business Services (56 test); in produzione su Neon con 26 tabelle e dati fittizi (FASE 12); stessa versione 18.7 anche in locale e in CI, 172 test Vitest verdi sulla 18 (FASE 14) |
| R03 | A2/O2 Server MCP a oggetti con schemi | `@modelcontextprotocol/server` 2.4.0, tool come classi TS, schemi Zod → JSON Schema 2020-12 | Integration `tools/list` | `tool-mcp.md`, classi UML | ✅ 16 test MCP + prova HTTP reale |
| R04 | ≥ 4 tool, ≥ 1 di scrittura | 10 tool: 7 lettura, 3 scrittura | Test per tool | `docs/tools/README.md` (generato) | ✅ |
| R05 | A3 Harness con interfaccia CLI o web connesso a MCP | Web (AI Assistant) + CLI; client MCP Streamable HTTP | E2E web, smoke CLI | README, sequenza | ✅ CLI + interfaccia web (Assistente AI con streaming, timeline e conferma) provata nel browser con Ollama |
| R06 | H1 Max iterazioni + arresto esplicito | `StopConditionEvaluator`, 13 condizioni | Unit + scenario 14 | `harness-e-hitl.md`, guida 04 | ✅ 13 condizioni testate |
| R07 | H2 Tool assenti / falliti / parametri non validi | Ajv 2020 (harness) + Zod (server) + involucro errori | Unit + scenari 10, 13 | `harness-e-hitl.md` §5 | ✅ harness + server |
| R08 | H3 Conferma umana prima delle scritture | Controllo nell'harness + blocco nel server con token monouso in `_meta` | Scenari 6, 7, 15, 18 | `harness-e-hitl.md` §7 | ✅ sospensione + enforcement (TS-06/07/15/16) + API `POST /api/confirmations/:id` (cookie, Origin, idempotente, token mai al browser) |
| R09 | H4 Log strutturato di ogni passo | `agent_steps`, `ai_usage_ledger`, `mcp_tool_executions` | Test: ogni run ha i passi attesi | Log dell'agente, guida 08 | ✅ tre registri collegati dal correlationId; dettaglio di ogni run (passi, chiamate MCP, consumi, conferme, limiti); 7 test del servizio dei log |
| R10 | H5 Astrazione del modello | `ModelProvider` + adattatori Anthropic, OpenAI-compatibile, Ollama, Mock | Stessi scenari su ≥ 2 provider | Classi UML | 🔧 4 adattatori ✅; prova reale Ollama ✅; Anthropic in attesa della chiave |
| R11 | Ciclo scritto dallo studente, niente framework | `agent-loop.ts`; ESLint e CI bloccano le dipendenze vietate | Controllo CI | Elaborato, guida 04 | ✅ |
| R12 | Modelli locali / gratuiti (raccomandazione) | Ollama `qwen3.5:4b` locale; `gemini-3.8-flash` gratuito | Scenari ripetuti su entrambi | Analisi costi | 🔧 Ollama reale ✅ (TS-02, TS-06, CLI e API web); Gemini in attesa della chiave |
| R13 | Niente dati reali | Seme fisso, email solo `@example.com/.org`, nome impresa verificato | CHECK SQL + test | `database.md` | ✅ vincolo email nel DB + test |
| R14 | D1 Contesto e motivazioni | — | — | Elaborato | ✅ `docs/elaborato/01-contesto.md` (FASE 15) |
| R15 | D2 Casi d'uso UML | PlantUML | — | `docs/diagrams/use-case.puml` | ✅ allineato al software (FASE 13): 19 casi d'uso, ognuno legato a una pagina, un'API o un tool reale; attori operatore, amministratore, modello, Vercel Cron; SVG esportato con `npm run docs:plantuml` (server pubblico PlantUML, scelta dello studente) e mostrato nella pagina Architettura |
| R16 | D2 Classi UML MCP + harness | Mermaid `classDiagram` allineato al codice | Revisione FASE 14 | `docs/diagrams/` | ✅ `classi-mcp.mmd` (19 classi) e `classi-harness.mmd` (22 classi) ricavati dal codice e ricontrollati sui sorgenti (FASE 13); disegnati nella pagina Architettura (test end-to-end); il revisore di sicurezza della FASE 14 ha ripercorso gli stessi moduli senza trovare differenze |
| R17 | D2 Sequenza UML del ciclo | Mermaid `sequenceDiagram` (scenario 6) | Confronto con log reale | `docs/diagrams/sequenza-ciclo.mmd` | ✅ nomi dei metodi reali; confrontata con un'esecuzione vera di TS-06 (iterazioni, anteprima, ripresa, scrittura) |
| R18 | D2 Schema ER | Mermaid `erDiagram` allineato alle migrazioni | Controllo FASE 14 | `docs/diagrams/er.mmd` | ✅ generato dallo schema (`npm run docs:er`); rigenerato in FASE 14: nessuna differenza (26 tabelle, 39 relazioni) |
| R19 | D3 Documentazione tool | Generata dal registro tool | Generata dal registro | `docs/tools/README.md` | ✅ rigenerata in FASE 13: mancavano `relaxed_match` e `hint` aggiunti in FASE 11 |
| R20 | D4 Git + README | GitHub (privato) | Installazione pulita FASE 14 | README | ✅ repository GitHub **privato** `MikeGiglio/ai-business-agent` con storia completa e tag di fase; README con avvio locale e pubblicazione; **installazione pulita** da una cartella nuova seguendo solo la guida (FASE 14): dipendenze, database vuoto, 171 test, build, end-to-end; guida corretta dove non coincideva |
| R21 | D5 Snippet commentati | `agent-loop.ts`, `write-tools.ts` + `write-executor.ts` | — | Elaborato, `docs/didattica` | ✅ elaborato §6.3 (ciclo `AgentLoop.drive` e `resolveWriteCall`) e §6.4 (tool `create_order` ed esecuzione confermata), codice copiato dai sorgenti e commentato (FASE 15) |
| R22 | D5 Dichiarazione AI | Registro attività + trailer `Co-Authored-By` nei commit | — | `docs/ai-usage/` | ✅ dichiarazione nell'elaborato §6.5 (codice ed elaborato), registro per fase, trailer in ogni commit (FASE 15) |
| R23 | D6 ≥ 10 scenari | 15 + 3 scenari nel Test Center | Esecuzioni reali | Report test | ✅ 18 scenari in codice con asserzioni oggettive, eseguiti 3 volte con un modello reale (Ollama qwen3.5:4b): 47/54 superati alla revisione attuale; tabelle generate dai dati in `docs/evidence/fase-11/` |
| R24 | D6 Anomalie | Scenari 7, 11, 12, 13 | idem | idem | ✅ anomalie e sicurezza: TS-07, TS-10…TS-18 (conferma negata, parametri non validi, ambiguità, fuori ambito, guasto simulato, limite di iterazioni, aggiramento della conferma, prompt injection, isolamento, scadenza); nessuna scrittura non autorizzata in 116 esecuzioni (verifica salvata) |
| R25 | D6 Log + screenshot | Export JSON + Playwright | — | `docs/evidence/` | ✅ JSON per ogni esecuzione con copia del log (Test Center e `npm run scenarios`), 18 schermate end-to-end (Playwright, 13 test) in `docs/evidence/fase-11/e2e/`, schermate della FASE 09 |
| R26 | D7 Errori dell'agente | Fallimenti dai test ripetuti | — | Elaborato | ✅ errori reali classificati nel report FASE 11: conferma chiesta in chat (TS-06/07), chiarimento senza ricerca (TS-11), poesia (TS-12), allucinazione di dati (TS-14); più 2 difetti di asserzione e 1 del tool trovati e corretti; esposti nell'elaborato §8.1 (FASE 15) |
| R27 | D7 Costi per scenario | `ai_usage_ledger` + listino in `ai_models` | `npm run costs:projection` | Elaborato §8.2 | 🔧 token **misurati** per scenario (55 esecuzioni reali) × listini dei 5 modelli cloud, con proiezione mensile (`docs/evidence/fase-15/stima-costi.md`); il consumo **misurato** con Haiku 5.5 richiede la chiave Anthropic |
| R28 | D7 Benefici | Tempi manuale vs agente | Prova cronometrata | Elaborato | ⏳ tempi dell'agente misurati per ogni scenario; la prova cronometrata "a mano" va fatta dallo studente (non si inventano tempi umani): scheda in `docs/elaborato/prova-cronometrata.md`, tabella da compilare nell'elaborato §8.4 |

## B. Correzioni architetturali obbligatorie richieste dallo studente (C)

| ID | Correzione | Soluzione progettata | Verifica | Doc | Stato |
|---|---|---|---|---|---|
| C01 | Storico consumi AI indipendente da cancellazione/scadenza/reset delle sessioni | `ai_usage_ledger` solo-aggiunta **senza FK a cascata** verso sessioni e run; contatori di budget globali e per codice d'accesso fuori dalla sessione | Test: cancello sessione → il ledger resta invariato | `database.md` §6 | ✅ test integrazione |
| C02 | Prenotazione atomica del budget | `budget_counters` + `budget_reservations`, `UPDATE … WHERE spent+reserved+x <= limit` in transazione su tutti gli ambiti | Test concorrente (10 richieste) | `harness-e-hitl.md` §8 | ✅ BudgetGuard + test budget_exceeded |
| C03 | Nessun riferimento tra sessioni diverse | `session_id` in ogni tabella di sessione + **FK composte** `(session_id, x_id)` | Test: insert incrociato → errore 23503 | `database.md` §4 | ✅ 3 test integrazione |
| C04 | Conferma invalidata se cambiano i dati dell'anteprima | `preview_fingerprint` dai valori e dalle `version` delle righe; ricalcolo all'approvazione e dentro la transazione di scrittura | Test: modifico lo stock dopo l'anteprima → `CONFIRMATION_STALE` | `harness-e-hitl.md` §7.3 | ✅ 2 test (approvazione ed esecuzione) |
| C05 | Idempotenza e recupero delle esecuzioni interrotte | `client_request_id`, lease sul run, diario dei passi con chiave univoca, scrittura idempotente per `confirmation_id` con risultato salvato, stato `interrupted` + ripresa | Test: crash simulato a metà scrittura, nuova chiamata → stesso risultato, nessun duplicato | `harness-e-hitl.md` §9 | ✅ test crash e concorrenza |
| C06 | Modelli configurabili dinamicamente e verificati | Tabella `ai_models` (id, prezzi, fonte, data verifica, opzioni), verifica disponibilità via API `models` dei provider | Test admin + verifica reale | `verifiche-tecniche.md` §2 | 🔧 tabella `ai_models` + seed verificato |
| C07 | Provider giù ≠ app giù | SDK caricati solo nell'harness, chiavi opzionali, interruttore per provider, health separata | Smoke test senza chiavi AI | `sicurezza.md` §4 | ✅ `ProviderCircuitBreaker` (4 test), `/api/health` per componente, modello senza chiave → 409 chiaro; prova API reale senza chiavi cloud; pagina "Stato del sistema" con controlli reali (DB, MCP via HTTP, modelli); verificato anche online (FASE 12): gestionale, MCP e documentazione funzionano senza alcuna chiave AI |
| C08 | Niente framework agentici | Regola ESLint `no-restricted-imports` + controllo dipendenze in CI | `tests/unit/eslint-boundaries.test.ts`, `npm run check:deps` | ADR-003 | ✅ |
| C09 | Evidenze solo da esecuzioni reali | Tabelle dell'elaborato generate dall'export DB; spike con output salvato | Revisione FASE 14 | `docs/evidence/` | 🔧 spike, CLI (FASE 07) e API web (FASE 08) reali; mock vietato nella chat web; Test Center: esiti solo da esecuzioni reali, salvati con log, commit e modello, tabelle generate dal DB; FASE 14: dati locali portati sulla 18 senza perdite (116 esecuzioni), gli script di prova non riscrivono più le evidenze delle fasi chiuse |
| C10 | Documentazione didattica | `docs/didattica/` con guida per componente, domande d'esame, esercizi | Revisione dello studente | `docs/didattica/` | 🔧 11 guide (00–10), una per componente, ciascuna con domande d'esame ed esercizio; resta la revisione dello studente |

## C. Requisiti aggiuntivi dello studente (U)

| ID | Requisito | Fase | Stato |
|---|---|---|---|
| U01 | Applicazione online su Vercel, nessuna installazione per il docente | 12 | ✅ https://ai-business-agent-lime.vercel.app (team MG Production, `fra1`); health, MCP, accesso demo e 12 sezioni verificati dal vero; assistente AI in attesa della chiave Anthropic |
| U02 | Codice demo dedicato, nessun account esterno per il docente | 04, 12 | ✅ online: accesso reale dello studente dal telefono con il codice demo (codice salvato solo come hash, 50 sessioni massime) |
| U03 | Sessioni demo isolate + ripristino della propria sessione | 03, 04 | ✅ test integrazione |
| U04 | Budget mensile configurabile (iniziale 10 $) | 08 | 🔧 prenotazione atomica + `GET /api/agent/budget`; l'operatore può solo abbassare il budget del run (pagina Settings in FASE 09) |
| U05 | Neon PostgreSQL dedicato solo al progetto | 12 | ✅ `ai-business-agent-db` (piano gratuito, `fra1`) creato dal Marketplace di Vercel e collegato solo a questo progetto |
| U06 | Repository GitHub privato | 02, 12 | ✅ privato; storia controllata per segreti prima del primo push |
| U07 | Interfaccia in italiano, aspetto SaaS professionale | 09 | ✅ 14 sezioni in italiano, stile "framed sheet" (skill design-taste-frontend); ispettore: 0 errori su 11 pagine a 1440/768/390 |
| U08 | Sidebar comprimibile, tema chiaro/scuro, responsive | 09 | ✅ barra laterale comprimibile (preferenza in cookie), tema chiaro/scuro/sistema, telefono con menu a pannello e tabelle ridotte |
| U09 | Dashboard (prodotti, clienti, ordini, ricavi, magazzino, attività agente) | 09 | ✅ Panoramica: ordini da evadere, scorte da riordinare, conferme in attesa, ricavi, grafico mensile, attività dell'agente |
| U10 | AI Assistant: conversazioni, timeline, chiamate MCP in tempo reale, token, costi, tempi | 09 | ✅ conversazioni, chat, timeline dei passi in tempo reale (SSE), token, costo stimato, durata, scelta del modello |
| U11 | Finestra di conferma delle scritture | 08, 09 | ✅ finestra con anteprima del server, conto alla rovescia, Approva/Rifiuta, chat bloccata; provata dal vero (approvazione e rifiuto) |
| U12 | Products, Inventory, Customers, Orders (creazione e annullamento manuali) | 09 | ✅ elenchi con filtri e ricerca; dettaglio ordine e cliente; nuovo ordine, annullamento e rettifica di magazzino manuali con anteprima del server e audit |
| U13 | Pagina MCP Tools (schemi, R/W, esempi, effetti) | 09 | ✅ pagina letta dal registro dei tool del server: descrizione, R/W, effetti, schema JSON, esempio, chiamate della sessione |
| U14 | Agent Logs | 10 | ✅ esecuzioni con filtri, dettaglio, esportazione JSON; chiamate MCP; consumi AI; stato del sistema; audit (admin) |
| U15 | Test Center interattivo (riesecuzione) | 11 | ✅ esecuzione dall'interfaccia (singola o «Esegui tutti»), scelta del modello, esiti per scenario e per modello, dettaglio con asserzioni e download del log; revisioni delle definizioni tracciate |
| U16 | Diagrammi consultabili nella piattaforma | 09, 13 | ✅ 6 diagrammi Mermaid disegnati dai sorgenti (architettura, classi MCP, classi harness, sequenza, stati, ER) con pulsante «Ingrandisci» per quelli larghi; test end-to-end che li disegna tutti; casi d'uso come immagine SVG da PlantUML |
| U17 | Documentazione integrata | 09, 13, 15 | ✅ i documenti di docs/ letti dal repository (requisiti, architettura, ADR, guide, report, registro AI, elaborato), con lista consentita dei percorsi |
| U18 | Settings: provider/modello, iterazioni, consumi; impostazioni sensibili solo admin | 08, 09 | ✅ preferenze modello e iterazioni (solo più basse), stato dei modelli, budget residuo, ripristino demo; impostazioni globali solo admin (con tetto dal server e audit) |
| U19 | Provider: Haiku 5.5 principale, Sonnet 5.5 avanzato, OpenAI/Gemini/Ollama alternativi | 07 | 🔧 ID verificati |
| U20 | Modalità locale documentata (PostgreSQL + Ollama) | 02, 13 | ✅ `docs/01-architettura/installazione.md`: prerequisiti, Docker, Ollama, test, problemi frequenti |
| U21 | Rate limiting, limiti di token e iterazioni | 04, 08 | ✅ run per sessione (ora/giorno, doppio invio non conteggiato), chiamate MCP al minuto, limiti di token e iterazioni |
| U22 | Nessun segreto nel repository o nel browser | 02, 14 | ✅ `.gitignore`, `.vercelignore`, env lato server validato (Zod), gitleaks in CI; segreti di produzione generati da `npm run prod:env` senza mai mostrarli, su Vercel come *Secret*; FASE 14: i valori reali dei 12 segreti locali cercati nella storia git e nei file per il browser (0 trovati), i 6 di produzione nei file scaricati dal sito (0 trovati) |
| U23 | Commit descrittivi, report e registro AI per fase | tutte | ✅ 15 fasi con tag, report e righe di registro |
