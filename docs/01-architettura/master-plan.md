# Master Plan tecnico — AI Business Agent (v1.1)

**Project Work 26 · L-31** · Impresa: **NovaDesk S.r.l.** (fittizia) · Approvato dallo studente il 30/11/2026 (v1.0) · v1.1 integra le correzioni obbligatorie C01–C10 e gli esiti delle prove tecniche.

## Documenti collegati

| Tema | Documento |
|---|---|
| Analisi della traccia | [`../00-requisiti/analisi-traccia.md`](../00-requisiti/analisi-traccia.md) |
| Matrice di conformità (viva) | [`../00-requisiti/matrice-conformita.md`](../00-requisiti/matrice-conformita.md) |
| Database v1.1 | [`database.md`](database.md) |
| Tool MCP | [`tool-mcp.md`](tool-mcp.md) |
| Harness, HITL, budget, recupero | [`harness-e-hitl.md`](harness-e-hitl.md) |
| Sicurezza, isolamento, costi | [`sicurezza.md`](sicurezza.md) |
| Versioni, modelli, prezzi, nome impresa | [`verifiche-tecniche.md`](verifiche-tecniche.md) |
| Decisioni architetturali (ADR) | [`../adr/README.md`](../adr/README.md) |
| Prove tecniche | [`../../spikes/README.md`](../../spikes/README.md) |

## 1. Decisioni definitive dello studente

Nome **AI Business Agent** · stack e architettura approvati · **Neon PostgreSQL dedicato** · **Vercel** · **GitHub privato** (eventualmente pubblico dopo verifica) · TypeScript strict · interfaccia **in italiano** · NovaDesk S.r.l. fittizia (nome verificato) · **Claude Haiku 5.5** principale, **Claude Sonnet 5.5** avanzato, OpenAI, Gemini e Ollama alternativi · budget mensile iniziale **10 $**, configurabile · il docente accede online con un **codice demo**, senza installare nulla e senza account presso provider.

## 2. Modifiche dalla v1.0 alla v1.1

| # | Modifica | Origine |
|---|---|---|
| 1 | `model_usage` diventa **`ai_usage_ledger`**: solo aggiunta, senza FK a cascata. Contatori di budget globali e per codice indipendenti dalle sessioni | C01 |
| 2 | Nuove tabelle `budget_counters` e `budget_reservations`; prenotazione con `UPDATE` condizionale su tutti gli ambiti in una transazione | C02 (spike E) |
| 3 | `session_id` aggiunto anche a `order_items`, `agent_messages`, `agent_steps`; **FK composte** ovunque | C03 |
| 4 | Colonne `version` con trigger; `preview_snapshot` e `preview_fingerprint` nelle conferme; nuovo stato `invalidated`, errore `CONFIRMATION_STALE` | C04 |
| 5 | `client_request_id`, lease sul run, `step_key` univoche, stato `interrupted`, risultato salvato nella conferma (risposta idempotente), controllo di idempotenza **prima** dei controlli di business | C05 (spike D) |
| 6 | Tabella **`ai_models`** (ID, prezzi, fonte, data di verifica, opzioni, disponibilità) al posto del listino nel codice; verifica di disponibilità via API `models` dei provider | C06 |
| 7 | SDK dei provider caricati solo nell'harness; chiavi facoltative; interruttore per provider; health separata | C07 |
| 8 | Regola ESLint + controllo CI contro i framework agentici | C08 |
| 9 | Tabelle dell'elaborato generate dall'export del DB; output delle prove salvati così come sono | C09 |
| 10 | Nuova cartella `docs/didattica/` aggiornata a ogni fase | C10 |
| 11 | Client MCP con versione **fissata a `2026-07-28`**; involucro `safeExecute` nei tool; `Ajv2020`; Ollama con `num_ctx` e `think: false` | Spike A, F |
| 12 | TypeScript **6.0.3** invece di 7.0 (compatibilità con `typescript-eslint`) | Verifica versioni |
| 13 | Modello OpenAI alternativo `gpt-6-luna` (con `reasoning_effort: "none"`); Gemini gratuito `gemini-3.8-flash`; Ollama locale `qwen3.5:4b` | Verifica modelli |
| 14 | Nuova tabella `ai_cost_reconciliations` per i **costi reali** letti dalle console | C01/C09 |

## 3. Architettura

Monolite modulare in un solo repository e un solo progetto Vercel, organizzato a porte e adattatori. I **Business Services** sono il nucleo e hanno **due adattatori di ingresso**: il gestionale web (Server Actions) e il **server MCP**. L'harness parla con i dati **solo tramite MCP su HTTP**. Un ESLint di confine impedisce gli import diretti: `harness/**` non può importare `services/**` né `mcp-server/**`.

```
Utente ─► Web App ─► /api/agent ─► Agent Harness ◄──── risposta / tool_call ────► Modello AI (via ModelProvider)
                                        │  (valida, controlla budget, chiede conferma)
                                        ▼
                                   MCP Client ──HTTP + JWT──► /api/mcp (MCP Server) ─► Business Services ─► PostgreSQL
```

## 4. Deployment

- **Vercel**: Node 24, Fluid compute, regione `fra1`, `maxDuration = 300`.
- **Neon PostgreSQL 17** (poi creato come 18.7, FASE 12): `aws-eu-central-1` (Francoforte), con branch `main` e `preview`.
- **Cron giornaliero**: pulizia delle sessioni, chiusura dei run interrotti, scadenza delle prenotazioni di budget.
- Le chiamate ai provider partono **solo dal server**.
- **Locale**: Docker Postgres 17, portato a 18 in FASE 14 (progetto Compose dedicato, porta `55432`, senza toccare i container di altri progetti) + Ollama.
- Le migrazioni non partono mai durante la build.
- **Preview protette**: la chiamata harness → MCP usa l'header di bypass. Da verificare in FASE 12 (spike G).

## 5. Struttura del repository

```
PW/  (radice del repository)
├─ src/app/            pagine (pubbliche e area gestionale) + api/ (mcp, agent, confirmations, demo, tests, cron, health)
├─ src/components/     ui (shadcn), layout, agent (chat, timeline, finestra di conferma), data-table, charts, diagrams
├─ src/server/         db · services · confirmation · mcp-server · mcp-client · harness · providers · budget · security · logging · testing
├─ src/lib/            utilità e schemi condivisi
├─ src/config/         env.ts (Zod), limiti, costanti, catalogo iniziale dei modelli
├─ drizzle/            migrazioni SQL versionate
├─ seed/               generatore deterministico + dati piantati
├─ scripts/            migrate, seed, agent-cli, run-scenarios, export-evidence, screenshot (TypeScript, funzionano su Windows)
├─ tests/              unit · integration · e2e · scenarios
├─ docs/               requisiti · architettura · adr · diagrams · didattica · ai-usage · report · evidence · tools · elaborato
└─ spikes/             prove tecniche della FASE 01 (non fanno parte dell'app)
```

## 6. Interfaccia (requisiti dello studente)

Piattaforma SaaS **in italiano**, moderna e minimalista:
- sidebar comprimibile, tema chiaro/scuro, responsive (desktop, tablet, mobile);
- obiettivo di accessibilità WCAG 2.2 AA;
- sezioni: Presentazione, Accesso, Overview, AI Assistant, Products, Inventory, Customers, Orders, MCP Tools, Agent Logs, Test Center, Architecture, Documentation, Settings;
- nell'assistente: conversazioni, **timeline delle operazioni**, chiamate MCP in tempo reale, token, costi stimati, tempi di risposta, finestra di conferma con anteprima del server;
- diagrammi Mermaid renderizzati nella piattaforma (casi d'uso in PlantUML → SVG);
- documentazione letta dalla cartella `docs/`.

## 7. Test

| Livello | Strumento | Contenuto |
|---|---|---|
| Unit | Vitest | Validatori, hash canonico, impronte, costi e scaglioni, condizioni di arresto, adattatori (risposte registrate), ciclo con `MockProvider` |
| Integration | Vitest + Postgres reale | Transazioni, concorrenza, FK composte (C03), budget concorrente (C02), idempotenza (C05), conferma obsoleta (C04), ledger dopo la cancellazione di una sessione (C01), MCP via HTTP |
| E2E con modelli reali | Test Center / script | **18 scenari** (15 richiesti + 3 aggiuntivi), asserzioni oggettive, evidenze reali |
| E2E UI | Playwright | Percorsi principali, screenshot delle evidenze, avvio senza chiavi AI (C07) |

L'elenco completo dei 18 scenari è in [`scenari-test.md`](scenari-test.md) e diventerà codice in `tests/scenarios/`.

## 8. Roadmap e regola di avanzamento

FASE 00 ✅ · **FASE 01 (questa)** · 02 Repository · 03 DB e dati · 04 Business Services · 05 MCP · 06 Harness (**traguardo M1: nucleo conforme**) · 07 Modelli · 08 HITL e sicurezza · 09 Frontend · 10 Log · 11 Test Center · 12 Deploy · 13 Documentazione · 14 Audit · 15 Elaborato.

**Ogni fase si chiude con:**
1. verifica dei prerequisiti;
2. implementazione;
3. test;
4. correzioni;
5. controllo di sicurezza e conformità;
6. documentazione;
7. matrice aggiornata;
8. registro AI;
9. commit e tag `fase-XX`;
10. report in `docs/report/FASE-XX.md`.

**Non si passa alla fase successiva con errori bloccanti.**

**Interventi dello studente, raccolti quando servono:**
- accesso a GitHub per creare il repository privato e fare push;
- login Vercel e creazione del progetto;
- creazione del progetto Neon dedicato e stringa di connessione;
- chiavi API (Anthropic obbligatoria, OpenAI/Gemini facoltative);
- limite di spesa sulle console.

Le fasi 02–06 si possono completare in locale nel frattempo.

## 9. Costi

| Voce | Costo |
|---|---|
| Fissi | **0 €** (Vercel Hobby, uso non commerciale; Neon Free: 100 CU-ora/mese, 1 GB; GitHub Free) |
| Stima per scenario, Haiku 5.5 ($0,10 / $0,50 per MTok, prezzi ufficiali) | 10–30k token in ingresso e 0,5–2k in uscita → **circa 0,002–0,004 $** |
| Stima per scenario, Sonnet 5.5 ($2 / $10) | circa 0,03–0,08 $ |
| Ollama locale, Gemini piano gratuito | 0 $ (Gemini gratuito usa i contenuti per migliorare i prodotti Google: accettabile solo con dati sintetici) |
| Sviluppo e test | Stimati sotto i 5 $ di API |
| Budget dell'app | 10 $/mese, con prenotazione atomica |

## 10. Criticità aperte

1. **Rubrica di valutazione non disponibile.** Da chiedere al docente.
2. Blocchi di ragionamento di Anthropic nei cicli con tool: comportamento da verificare con chiamate reali in FASE 07 (serve la chiave).
3. `disable_parallel_tool_use` non trovato nella documentazione: l'harness gestisce comunque **una tool call per turno**.
4. Endpoint OpenAI-compatibile di Gemini dichiarato "beta" da Google.
5. Spike G (chiamata MCP interna su una preview protetta) rimandato al deploy.
6. Lo studente deve studiare e saper spiegare il ciclo: a questo serve `docs/didattica/`.
