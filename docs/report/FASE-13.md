# Report FASE 13 — Documentazione e diagrammi

**Data:** 01/12/2026 · **Esito:** ✅ **superata**.

## Deliverable

| Elemento | File |
|---|---|
| **Diagramma delle classi del server MCP**: 19 classi (tool astratti, `ReadTool`/`WriteTool`, registro, server senza stato, esecutore delle scritture, conferme, Business Services con i soli metodi che i tool chiamano) | `docs/diagrams/classi-mcp.mmd` |
| **Diagramma delle classi dell'harness**: 22 classi (`AgentHarness`, `AgentLoop`, `RunStore`, `BudgetGuard`, `CostEstimator`, `ParameterValidator`, `ToolCatalog`, `McpToolGateway`, interfaccia `ModelProvider` con 5 adattatori, interruttore dei fornitori) | `docs/diagrams/classi-harness.mmd` |
| **Sequenza del ciclo** con i nomi dei metodi reali, confrontata con un'esecuzione vera di TS-06 | `docs/diagrams/sequenza-ciclo.mmd` |
| **Stati di un'esecuzione** allineati all'enum `run_status` e alle transizioni del codice | `docs/diagrams/stato-run.mmd` |
| **Architettura** con la pubblicazione reale (Vercel `fra1`, Neon, cron, Test Center, Ollama solo in locale) | `docs/diagrams/architettura.mmd` |
| **Casi d'uso**: 19, ognuno legato a una pagina, un'API o un tool esistente | `docs/diagrams/use-case.puml` |
| **Guida all'installazione da zero**: prerequisiti, configurazione, Docker, Ollama, test, problemi frequenti | `docs/01-architettura/installazione.md` |
| Pagina Architettura: mostra tutti i diagrammi; quelli molto larghi hanno il pulsante **«Ingrandisci»**, che li porta a grandezza naturale con scorrimento orizzontale | `src/app/(app)/architettura/page.tsx`, `src/components/app/mermaid-diagram.tsx` |
| Documentazione dei tool rigenerata dal codice | `docs/tools/README.md` |
| Correzione del nome del file dei segreti di produzione: da `.env.production.local` a `.env.deploy.local` | `scripts/prod-env.ts`, `scripts/_env.ts` |

## Come sono stati verificati i diagrammi

- **Classi.** Le ha scritte un sotto-agente leggendo i sorgenti. Poi ho ricontrollato a campione sul codice classi, metodi e firme: `AgentHarness`, `CostEstimator`, `ToolCatalog`, gli adattatori, `ProviderCircuitBreaker`, `ToolRegistry`, `WRITE_OPERATIONS` e i servizi. Dove il codice non ha una classe, il diagramma lo dice invece di inventarla:
  - le condizioni di arresto sono il metodo `AgentLoop.checkStopBeforeModel`;
  - i 10 tool sono istanze di `ReadTool` e `WriteTool`, non sottoclassi;
  - i moduli fatti di funzioni (`server.ts`, `write-executor.ts`, `hashing.ts`, `factory.ts`) sono marcati `<<module>>`.
- **Sequenza.** Confrontata con il log salvato di un TS-06 superato (`docs/evidence/fase-11/esecuzioni/tornata2/TS-06-…-3359c4e2.json`), con lo stesso ordine dei passi:
  1. `check_stock`;
  2. `create_order` in anteprima, poi la conferma;
  3. `resume`, che rifà `discover` perché il server MCP è senza stato, poi `execute`;
  4. la risposta finale.
  Il ricontrollo ha trovato un errore mio, poi corretto: il metodo si chiama `startRun`, non `start`.
- **Stati.** Verificati sull'enum e sulle chiamate a `finish()`: `failed` nasce **solo** da un'eccezione imprevista (`internal_error`). Due correzioni rispetto alla bozza:
  - l'utente può interrompere un'esecuzione anche mentre aspetta la conferma o è interrotta;
  - la bozza indicava come causa di `failed` anche gli errori 401/403 di MCP: il codice non ha un percorso dedicato per questi casi, quindi il diagramma riporta solo `internal_error`.
- **Disegno.** Un nuovo test end-to-end apre la pagina Architettura e controlla che **tutti i 6 diagrammi Mermaid diventino un disegno**, senza errori, e che «Ingrandisci» allarghi il diagramma. Schermate in `docs/evidence/fase-13/`.

## Test automatici

- **170/170 Vitest:** 56 unitari e 114 di integrazione. Nuovo il test sulla larghezza naturale dei diagrammi.
- **14/14 end-to-end:** nuovo il test della pagina Architettura.
- `npm run check` e `npm run build` verdi.

## Problemi trovati e corretti

1. **Segreti di produzione caricati in locale (introdotto nella FASE 12).**
   - Cosa succedeva: `.env.production.local` è un nome che Next.js carica **da solo** con `next build` e `next start`. Così, lanciando la build di produzione in locale, i segreti di produzione sostituivano quelli di sviluppo.
   - Come si è visto: i test end-to-end non riuscivano più a entrare, perché il server usava un altro codice demo.
   - Effetti: il server locale ha creato nel database **locale** un codice d'accesso con l'hash del codice di produzione, poi eliminato (0 sessioni create). Nessun dato è uscito dal PC; il database di produzione e Vercel non sono stati toccati. Le variabili del database stanno in `.env.vercel.local`, che Next.js non carica, quindi la build locale ha sempre usato il database locale.
   - Correzione: il file si chiama ora `.env.deploy.local`, un nome che Next.js non legge. Script, README e guida 10 sono aggiornati; il report della FASE 12 ha una nota.
2. **Documentazione dei tool non aggiornata.** `docs/tools/README.md` non riportava i campi `relaxed_match` e `hint` aggiunti alla ricerca prodotti nella FASE 11. Rigenerata con `npm run docs:tools`.
3. **Evidenze della FASE 11 riscritte dai test.** I test end-to-end salvavano le schermate direttamente in `docs/evidence/fase-11/e2e/`, quindi ogni nuova esecuzione le riscriveva. Le 5 schermate cambiate sono state ripristinate dal tag `fase-12`. Ora le schermate vanno in `.playwright/shots` (ignorata da git); per salvarle come evidenze di una fase si usa `E2E_SHOTS=docs/evidence/fase-XX/e2e`.
4. **Diagrammi larghi illeggibili.** La pagina stringeva ogni diagramma alla larghezza dello schermo e quelli delle classi diventavano minuscoli. Il diagramma MCP ora è disposto dall'alto in basso; per gli altri c'è «Ingrandisci».

## Limiti noti

1. **Casi d'uso: esportazione con un servizio esterno.** Sul PC non c'è uno strumento PlantUML (né Java né Graphviz). Lo studente ha scelto il server pubblico di PlantUML invece di scaricare l'immagine Docker. `npm run docs:plantuml` (`scripts/export-plantuml.ts`) invia **solo il testo del diagramma** (nomi di casi d'uso e attori di un'impresa fittizia) a www.plantuml.com e salva `docs/diagrams/use-case.svg`. Il file non contiene script, e la pagina lo mostra comunque come `<img>`, che non può eseguirne. Questo aggiornamento è arrivato dopo il tag `fase-13`, nel commit successivo.
2. **Le note su più righe** nei diagrammi delle classi vengono mostrate su una riga sola dalla versione di Mermaid in uso. Il contenuto resta leggibile.
3. **Snippet commentati (R21)** e **testo dell'elaborato**: FASE 15.
