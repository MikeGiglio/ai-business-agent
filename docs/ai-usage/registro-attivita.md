# Registro delle attività svolte con assistenti AI

La traccia del PW 26 chiede di indicare l'uso di assistenti AI sia per la programmazione sia per la stesura dell'elaborato. Questo registro serve a farlo in modo **trasparente e verificabile**.

**Strumento usato:** Claude Code (app desktop), modello **Claude Opus 5.5** (Anthropic), in modalità agente con accesso alla cartella del progetto.
**Tracciabilità nel codice:** ogni commit prodotto con l'assistente termina con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
**Ruolo dello studente:**
- definisce requisiti e decisioni;
- approva il piano e le correzioni;
- fornisce accessi e chiavi;
- verifica e studia il codice (guida in `docs/didattica/`);
- scrive l'elaborato finale.

| Data | Fase | Attività svolta con l'assistente | Input / decisione dello studente | Output prodotto | Verifica umana richiesta |
|---|---|---|---|---|---|
| 30/11/2026 | 00 | Analisi della traccia PW 26 e stesura del Master Plan v1.0 (21 sezioni), con verifica web di versioni, limiti di Vercel e Neon, prezzi indicativi | Traccia in PDF; requisiti dettagliati dello studente; richiesta di non scrivere codice | Master Plan v1.0 (in chat) | Lettura e approvazione del piano ✅ (approvato con 10 correzioni) |
| 30/11/2026 | 01 | Verifica dei prerequisiti della macchina (Node, Docker, Ollama, GPU) e delle versioni reali dei pacchetti (`npm view`) | Cartella di lavoro `Desktop\PW` | `docs/01-architettura/verifiche-tecniche.md` | Controllare che le versioni scelte siano accettabili |
| 30/11/2026 | 01 | Verifica di ID, stato e prezzi dei modelli **solo su documentazione ufficiale** (Anthropic, OpenAI, Google), tramite sotto-agenti di lettura web | Provider scelti: Haiku 5.5, Sonnet 5.5, OpenAI, Gemini, Ollama | Tabelle con fonti in `verifiche-tecniche.md` | Ricontrollare i prezzi prima del deploy |
| 30/11/2026 | 01 | Verifica del nome "NovaDesk S.r.l." (ricerca web) | Nome proposto | Nessuna corrispondenza esatta; avvertenza "impresa fittizia" | — |
| 30/11/2026 | 01 | Prove tecniche A–F: MCP v2 in Next 16, `_meta`, autenticazione, transazioni concorrenti, budget atomico, tool calling Ollama | Autorizzazione a procedere in autonomia | `spikes/` con codice e output reali (`spike-*-result.json`) | Rieseguire almeno uno spike per comprenderlo |
| 30/11/2026 | 01 | Integrazione delle 10 correzioni obbligatorie nella progettazione (v1.1): DB, harness, HITL, sicurezza, ADR, scenari, bozze dei diagrammi | Correzioni C01–C10 | `docs/01-architettura/*`, `docs/adr/README.md`, `docs/diagrams/*`, matrice | Leggere `harness-e-hitl.md` e `database.md` |
| 30/11/2026 | 02 | Scaffold del repository: Next 16, TS 6 strict, Tailwind 4, shadcn, ESLint con divieti e confini, Vitest, Docker Compose, validazione env, CI, README | Autorizzazione a procedere | Codice di configurazione, test di confine, report FASE 02 | Verificare `npm run check` sulla propria macchina |
| 30/11/2026 | 03 | Schema Drizzle (26 tabelle, FK composte, trigger), migrazioni, catalogo fittizio, generatore deterministico, seed, test di integrazione su Postgres reale, ER generato dallo schema | Correzioni C01, C03, C04, C06 | `src/server/db/**`, `drizzle/`, `tests/**`, `docs/diagrams/er.mmd`, guida didattica 01 | Studiare `docs/didattica/01-database.md` ed eseguire l'esercizio |
| 30/11/2026 | 04 | Business Services (prodotti, magazzino, clienti, ordini, vendite, sessioni demo), sicurezza di base (HMAC, scrypt, rate limit, CSRF), API demo/admin/cron, 30 nuovi test, prova delle API in locale, migrazione correttiva dell'audit | Autorizzazione a procedere | `src/server/services/**`, `src/server/security/**`, `src/app/api/**`, guida didattica 02 | Impostare la propria password admin (`npm run admin:hash`); studiare il flusso di `createOrder` |
| 30/11/2026 | 05 | Server MCP (10 tool a classi, JWT, rate limit, `safeExecute`), conferma lato server con impronta e replay idempotente, client `McpToolGateway`, 16 test MCP, documentazione dei tool generata dal codice, prova HTTP reale | Autorizzazione a procedere | `src/server/mcp-server/**`, `src/server/mcp-client/**`, `src/server/confirmation/**`, `docs/tools/README.md`, guida didattica 03 | Leggere `write-executor.ts` con la guida 03 e rieseguire `npm run mcp:smoke` |
| 30/11/2026 | 06 | Agent Harness scritto a mano (ciclo, persistenza e lease, budget atomico, costi, validazione Ajv, 13 condizioni di arresto, sospensione e ripresa, recupero dopo crash), astrazione dei provider con Mock, CLI; 31 nuovi test; prova CLI su HTTP reale | Autorizzazione a procedere | `src/server/harness/**`, `src/server/providers/**`, `scripts/agent-cli.ts`, guida didattica 04 | **Studio obbligatorio:** `agent-loop.ts` con la guida 04 (snippet richiesto dalla traccia); provare la CLI rispondendo N |
| 30/11/2026 | 07 | Adattatori Anthropic, OpenAI/Gemini (compatibile) e Ollama; verifica di disponibilità dei modelli; prove REALI con Ollama `qwen3.5:4b`; prompt v1 → v2 guidato dalle evidenze | Autorizzazione a procedere | `src/server/providers/**`, `docs/evidence/fase-07/*` | Fornire `ANTHROPIC_API_KEY` per le prove sul modello principale |
| 30/11/2026 | 08 | API web dell'assistente (servizio applicativo, 12 route, streaming SSE, conferma + ripresa, quote, limiti solo abbassabili, health per componente, cron), interruttore dei fornitori, prompt v3 guidato dalle evidenze, 17 nuovi test, prova HTTP reale con Ollama (4 esecuzioni salvate, comprese le 2 fallite per comportamento del modello), revisione di sicurezza con sotto-agente in sola lettura e correzione dei 6 punti segnalati (una corsa reale confermata da test), guide didattiche 05 e 06 | "Continua senza chiave" | `src/server/agent-api/**`, `src/app/api/**`, `scripts/api-smoke.ts`, `docs/evidence/fase-08/*` | Leggere la guida 06; rieseguire `npm run api:smoke` |

## Cosa l'assistente **non** ha fatto

- Non ha inventato risultati: gli output delle prove sono quelli reali.
- Non ha creato account, acquistato servizi o modificato altri progetti. Container Docker di altri progetti presenti sulla macchina: non toccati. Il container di prova `aba-spike-pg` è stato rimosso dopo l'uso.
- Trasparenza (FASE 04): durante una prova, alcune richieste HTTP di test sono finite per errore su un **altro server di sviluppo** già attivo sulla porta 3000. Le risposte erano pagine HTML 404, nessun dato è stato modificato e il processo non è stato toccato. Da allora il progetto usa la porta dedicata 3210.
