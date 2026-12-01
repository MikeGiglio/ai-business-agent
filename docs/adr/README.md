# Registro delle decisioni architetturali (ADR)

Formato breve: **contesto → decisione → alternative scartate → conseguenze**. Stato: *Accettata* salvo diversa indicazione. Data: 30/11/2026 (FASE 01).

| ID | Titolo |
|---|---|
| ADR-001 | Monolite modulare in un repository e un progetto Vercel |
| ADR-002 | Server MCP v2 senza stato in una Route Handler |
| ADR-003 | Ciclo agentico scritto a mano, nessun framework agentico |
| ADR-004 | L'harness usa MCP via HTTP anche quando è co-locato |
| ADR-005 | Ciclo riprendibile con stato persistito |
| ADR-006 | Conferma umana su due livelli con token in `_meta` |
| ADR-007 | Isolamento per `session_id` con FK composte |
| ADR-008 | Driver `pg` e la stessa versione di PostgreSQL ovunque (17, poi 18 dalla FASE 14) |
| ADR-009 | Formato dei messaggi normalizzato e indipendente dal provider |
| ADR-010 | Una sola tool call per turno |
| ADR-011 | Doppia validazione (Ajv2020 nell'harness, Zod nel server) |
| ADR-012 | Catalogo dei modelli e prezzi nel database |
| ADR-013 | Budget con prenotazione atomica e ledger indipendente |
| ADR-014 | Idempotenza a più livelli e recupero dei run interrotti |
| ADR-015 | Scenari di test nel codice, valutati con asserzioni oggettive |
| ADR-016 | Autenticazione minima su misura |
| ADR-017 | Harness e server MCP scritti a classi |
| ADR-018 | TypeScript 6.0.3 e Drizzle 0.45 (non le ultimissime) |
| ADR-019 | Casi d'uso in PlantUML, altri diagrammi in Mermaid |
| ADR-020 | API web dell'assistente: decisione + ripresa e streaming SSE |
| ADR-021 | Interfaccia: dati dal server, scritture con anteprima, assistente solo via API |
| ADR-022 | Log: tre registri collegati, esportazione, costi reali separati |
| ADR-023 | Test Center: scenari in codice, sandbox, asserzioni oggettive, guasti simulati firmati |
| ADR-024 | Pubblicazione: Vercel nel team MG Production, Neon dal Marketplace, deploy da riga di comando |
| ADR-025 | Content-Security-Policy senza nonce |

---

### ADR-001 — Monolite modulare
**Contesto:** un solo studente, tempi limitati, il docente deve aprire una sola URL. **Decisione:** un repository e un progetto Vercel; moduli separati da regole di import (ESLint). **Scartate:** microservizi; due progetti Vercel (resta la riserva se la chiamata MCP interna desse problemi). **Conseguenze:** deploy semplice; la separazione logica va difesa con regole automatiche.

### ADR-002 — Server MCP v2 senza stato
**Contesto:** su Vercel le funzioni non mantengono connessioni né memoria tra le richieste. La specifica MCP 2026-07-28 ha eliminato le sessioni di protocollo. **Decisione:** `@modelcontextprotocol/server` 2.4.0 con `createMcpHandler(factory, { legacy: 'reject' })` in `app/api/mcp/route.ts`; client con versione fissata a `2026-07-28`. **Scartate:** SDK v1 (solo manutenzione); `mcp-handler` di Vercel (inutile con v2); trasporto stdio (non funziona in serverless). **Conseguenze:** verificato nello spike A; i client 2025 vengono rifiutati, il che è accettabile perché il nostro client è v2.

### ADR-003 — Ciclo agentico scritto a mano
**Contesto:** la traccia vieta i framework agentici. **Decisione:** ciclo in `src/server/harness/agent-loop.ts`; solo SDK MCP e client "nudi" dei provider. ESLint vieta gli import di `langchain`, `@langchain/*`, `langgraph`, `crewai`, `autogen`, `ai` (Vercel AI SDK), `@openai/agents`, `@anthropic-ai/claude-agent-sdk`, `llamaindex`, `@mastra/*`; nessun uso di Tool Runner o connettori MCP ospitati. **Conseguenze:** più codice da scrivere e spiegare, ma è proprio l'oggetto della valutazione.

### ADR-004 — L'harness usa MCP via HTTP
**Contesto:** la traccia e lo studente chiedono una comunicazione MCP reale. **Decisione:** l'harness usa `StreamableHTTPClientTransport` verso `MCP_SERVER_URL` anche sulla stessa deployment. ESLint impedisce a `harness/**` di importare `services/**` e `mcp-server/**`. **Conseguenze:** qualche decina di millisecondi in più (spike A: chiamata da 30 ms in locale); sulle preview protette serve l'header di bypass (spike G).

### ADR-005 — Ciclo riprendibile
**Contesto:** limite di 300 s su Vercel Hobby; l'utente può impiegare minuti a decidere. **Decisione:** lo stato si salva a ogni passo e il run si sospende in attesa della conferma; la decisione arriva con una nuova richiesta che riprende il ciclo. **Scartata:** tenere aperta la richiesta HTTP durante l'attesa. **Conseguenze:** nessuna attesa dentro le funzioni; più stati da gestire (`awaiting_confirmation`, `interrupted`).

### ADR-006 — Conferma su due livelli
**Contesto:** la conferma non deve essere aggirabile né simulabile dal modello. **Decisione:** l'harness sospende prima delle scritture (requisito H3); il server MCP rifiuta qualsiasi scrittura senza un token monouso valido, ricevuto in `_meta` (spike B), legato a sessione, utente, tool, hash degli argomenti e impronta dei dati. **Scartate:** conferma solo nell'harness (aggirabile chiamando MCP direttamente); elicitation/MRTR di MCP (dipende dal client e la traccia assegna la conferma all'harness). **Conseguenze:** sicurezza verificabile con test diretti sull'endpoint.
*Aggiornamento FASE 05:* il token è `HMAC-SHA256(segreto del server, id conferma)` invece di un valore casuale. Il motivo è che l'harness deve poterlo ricalcolare per un retry idempotente dopo un crash (C05). Nel DB c'è solo `sha256(token)`; il modello non lo vede né lo può calcolare; da solo non basta, perché serve anche lo stato `approved`.

### ADR-007 — Isolamento per sessione con FK composte
**Decisione:** `session_id` su tutti i dati che cambiano, FK composte `(session_id, id)`, anagrafiche condivise in sola lettura, ripristino con cancellazione e nuovo seed della sola sessione. **Scartate:** branch Neon per sessione (limite di 10 branch, non riproducibile in locale); uno schema per sessione. **Conseguenze:** il database stesso impedisce i riferimenti tra sessioni (C03).

### ADR-008 — Driver `pg`
**Contesto:** servono transazioni interattive (`FOR UPDATE`), che il driver HTTP di Neon non supporta. **Decisione:** `pg` con pool piccolo (`max 5`), endpoint pooled di Neon, `attachDatabasePool` di `@vercel/functions`; Postgres 17 anche in locale (aggiornamento FASE 14: Neon ha creato la 18.7, quindi anche Docker e CI passano alla 18). **Conseguenze:** spike D superato (nessuna doppia vendita).

### ADR-009 — Messaggi normalizzati
**Decisione:** `agent_messages.content` usa blocchi neutri (`text`, `tool_call`, `tool_result`) più `provider_opaque` per ciò che va restituito tale e quale allo stesso provider. Gli adattatori convertono in entrambe le direzioni. **Conseguenze:** si può cambiare modello senza toccare il ciclo (H5), anche a metà conversazione.

### ADR-010 — Una tool call per turno
**Decisione:** l'harness esegue solo la prima tool call di ogni risposta; le altre ricevono un errore esplicito. Dove l'API lo permette si disattivano le chiamate parallele. **Conseguenze:** log lineari, una sola scrittura alla volta; qualche iterazione in più.

### ADR-011 — Doppia validazione
**Decisione:** l'harness valida gli argomenti con `Ajv2020` sugli schemi **scoperti via MCP** (draft 2020-12, spike A); il server rivalida con Zod. **Conseguenze:** l'harness resta generico e gli errori tornano al modello prima di una chiamata inutile.

### ADR-012 — Modelli e prezzi nel database
**Contesto:** i modelli cambiano e vengono ritirati (es. `claude-sonnet-4-5` ritirato il 30/11/2026). **Decisione:** tabella `ai_models` con ID, prezzi, fonte, data di verifica, opzioni e disponibilità, modificabile dall'admin; il seed iniziale usa i valori verificati sulle fonti ufficiali. **Conseguenze:** nessun deploy per cambiare modello o prezzo; ogni costo nel ledger conserva il listino usato.

### ADR-013 — Budget atomico e ledger indipendente
**Decisione:**
- prenotazione con `UPDATE` condizionale su tutti gli ambiti in una transazione, poi saldo;
- `ai_usage_ledger` solo-aggiunta, senza FK a cascata;
- contatori globali e per codice indipendenti dalle sessioni.

**Conseguenze:** nessuno sforamento con richieste simultanee (spike E); il reset non azzera la spesa (C01, C02).

### ADR-014 — Idempotenza e recupero
**Decisione:**
- `client_request_id` sui run;
- lease sul run;
- `step_key` univoche;
- risultato della scrittura salvato nella conferma e restituito a ogni nuovo invio dello stesso token;
- controllo di idempotenza **prima** dei controlli di business (lezione dello spike D);
- stato `interrupted` con ripresa.

**Conseguenze:** nessun duplicato dopo timeout, connessioni perse o funzioni terminate (C05).

### ADR-015 — Scenari nel codice
**Decisione:** scenari in `tests/scenarios/*.ts`, sincronizzati nel DB con un hash; valutazione con asserzioni oggettive; tabelle dell'elaborato generate dall'export. **Conseguenze:** risultati riproducibili e non trascritti a mano (C09).

### ADR-016 — Autenticazione minima
**Decisione:** sessioni nel DB con cookie casuale; admin con `scrypt` di Node e credenziali nelle variabili d'ambiente; codici demo con hash. **Scartate:** Auth.js, Clerk (dipendenze e dati personali inutili). **Conseguenze:** il docente non crea account.

### ADR-017 — Componenti a classi
**Decisione:** harness, provider, gateway e tool MCP sono classi TypeScript con interfacce esplicite. **Conseguenze:** il diagramma delle classi UML richiesto dalla traccia rispecchia fedelmente il codice.

### ADR-018 — Versioni stabili, non le ultimissime
**Decisione:** TypeScript 6.0.3 (TypeScript 7 non è supportato da `typescript-eslint` 8.74); Drizzle 0.45.4 (la 1.0 è RC). Versioni **esatte** nel `package.json`. **Conseguenze:** stabilità per tutta la durata del Project Work.

### ADR-019 — Diagrammi
**Decisione:** Mermaid 12 per classi, sequenza, ER, stati e flussi; **PlantUML** per i casi d'uso (in Mermaid sono solo beta); sorgenti nel repository e SVG esportati. **Conseguenze:** notazione UML corretta; l'ER usa la notazione a zampa di gallina, che va dichiarata nell'elaborato.

### ADR-020 — API web dell'assistente: decisione + ripresa e streaming SSE
**Decisione:**
- un **servizio applicativo** (`AgentApiService`) tra le route e l'harness: le regole (validazione, limiti, modelli ammessi, quote) sono testabili senza HTTP; le route restano sottili;
- `POST /api/confirmations/:id` **registra la decisione e riprende il run nella stessa richiesta**: il run non può restare "appeso" se il browser non manda una seconda chiamata;
- eventi in tempo reale con **Server-Sent Events** sulla risposta della stessa POST (niente WebSocket, niente servizi esterni); il lavoro prosegue anche se il browser si disconnette (`waitUntil`) e la timeline si ricostruisce da `agent_steps` (`GET /api/agent/runs/:id/events?after=`);
- indirizzo del server MCP preso **solo** da `APP_BASE_URL`, mai dalla richiesta (anti-SSRF / furto del token);
- il provider simulato è **vietato** nella chat web (C09).

**Scartate:** WebSocket (non adatti alle funzioni serverless di Vercel); polling continuo (più richieste, più costi, latenza percepita).

**Conseguenze:** una sola richiesta HTTP per ogni "pezzo" di lavoro dell'agente; robustezza a connessioni perse; la UI della FASE 09 usa solo queste API.

### ADR-021 — Interfaccia: dati dal server, scritture con anteprima, assistente solo via API
**Decisione:**
- le pagine del gestionale sono **Server Components** che leggono i Business Services con la sessione del cookie (niente API intermedie per le letture);
- le scritture manuali passano da **Server Actions** e seguono lo stesso percorso dell'agente: anteprima calcolata dal server → conferma esplicita → transazione → audit;
- l'Assistente AI usa **solo** le API della FASE 08 (streaming SSE, conferme): l'interfaccia non ha scorciatoie verso i dati che l'agente non abbia;
- direzione visiva "framed sheet" scelta con la skill design-taste-frontend (stile assegnato dallo script, non improvvisato) e verificata con il suo ispettore in un browser vero, su build di produzione, a 1440/768/390 px;
- IBM Plex Sans per il testo e IBM Plex Mono **solo** per i codici del dominio (SKU, ORD-…, CUS-…): il "volto" del prodotto.

**Scartate:** una libreria di grafici (bastano poche righe di SVG secondo le regole); componenti "sidebar" già pronti (troppo vincolanti per lo stile scelto).

**Conseguenze:** la stessa regola di sicurezza (nessuna scrittura senza anteprima e conferma) vale per l'utente e per l'agente; l'interfaccia resta coerente e accessibile (tema chiaro/scuro, tastiera, contrasto).

### ADR-022 — Log: tre registri collegati, esportazione, costi reali separati
**Decisione:**
- i log restano **tre registri distinti**, ognuno scritto da chi conosce il fatto:
  - `agent_steps`, dall'harness;
  - `mcp_tool_executions`, dal server MCP, così vale anche per client esterni;
  - `ai_usage_ledger`, dal controllo del budget.

  Li collega il `correlationId`; un servizio in sola lettura (`LogService`) li unisce per la UI e per l'esportazione;
- **esportazione JSON** versionata (`run-export@1`) dalla UI e da riga di comando: le evidenze dell'elaborato vengono dai dati, non da trascrizioni (C09);
- costo **stimato** (calcolato) e costo **reale** (letto dalla console e registrato dall'admin) restano separati e confrontati;
- audit in sola aggiunta con conservazione di 90 giorni eseguita dal cron con un'autorizzazione valida solo nella sua transazione.

**Scartate:** un servizio esterno di logging/osservabilità (costi, dati fuori dal progetto, account in più per il docente).

**Conseguenze:** ogni esecuzione si può ricostruire e dimostrare; nessun dato di costo si perde con le sessioni.

### ADR-023 — Test Center: scenari in codice, sandbox, asserzioni oggettive, guasti simulati firmati
**Decisione:**
- i 18 scenari sono **codice** (`src/server/testing/scenarios.ts`), sincronizzati in `test_scenarios` con l'hash della definizione: richiesta, condizioni, politica di conferma, asserzioni;
- ogni esecuzione crea una **sandbox** nuova e usa il **vero** harness e il server MCP via HTTP: niente scorciatoie rispetto alla chat;
- le asserzioni sono **oggettive**: tool e argomenti, dati prima e dopo, motivo di arresto. Il testo si controlla solo per fatti verificabili;
- la conferma umana è sostituita da una **politica dichiarata**:
  - approva;
  - rifiuta;
  - nessuna decisione;
  - approva dopo la scadenza;
- il **guasto simulato** (TS-13) viaggia nel token MCP firmato e vale solo per le sessioni `test_sandbox`;
- ogni esito si salva con la **copia del log**, il commit e il modello. Le tabelle dell'elaborato si generano dai dati (`npm run scenarios`);
- i test dell'interfaccia (Playwright) usano il Chrome installato e **non chiamano mai un modello**.
- ogni scenario ha una **revisione** che entra nell'impronta: se cambia la logica di un'asserzione, gli esiti precedenti restano consultabili ma escono dalle statistiche (es. TS-03, la cui prima asserzione rifiutava una risposta corretta).

**Scartate:**
- valutare la risposta con un altro modello ("LLM come giudice"): aggiunge costo e un secondo punto non deterministico;
- scenari come semplici test Vitest: non lascerebbero evidenze consultabili nell'app.

**Conseguenze:** risultati riproducibili e verificabili da chiunque acceda all'app; un fallimento resta un fallimento (C09).

### ADR-024 — Pubblicazione: Vercel nel team MG Production, Neon dal Marketplace, deploy da riga di comando
**Contesto:** il docente deve aprire una sola URL senza installare nulla (U01). Il database deve essere dedicato al progetto (U05) e gratuito. I segreti non devono finire nel repository né nel browser (U22). Lo studente ha scelto l'account Vercel `mikegiglio`, il team **MG Production** e "Neon da Vercel".

**Decisione:**
- un progetto Vercel `ai-business-agent` (ADR-001) con funzioni a Francoforte (`fra1`, vicino al database) e un cron giornaliero (`/api/cron/cleanup`, 03:00 UTC: la pulizia di sessioni scadute e audit non ha bisogno di girare più spesso);
- database **Neon** creato dal Marketplace di Vercel, piano gratuito, regione `fra1`, collegato **solo** all'ambiente Production: le variabili `DATABASE_URL` (pooled) e `DATABASE_URL_UNPOOLED` (migrazioni) le scrive l'integrazione;
- l'**indirizzo pubblico** dell'app viene dalle variabili della piattaforma (`VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL` nelle preview), mai dall'header `Host`: è l'indirizzo a cui l'harness chiama il server MCP, quindi non deve essere manipolabile da una richiesta (anti-SSRF, ADR-004);
- i **segreti** li genera `npm run prod:env` sul PC dello studente: vanno in un file ignorato da git e su Vercel come *Secret*, senza mai comparire a schermo. Le chiavi dei fornitori AI le inserisce lo studente con `vercel env add`;
- migrazioni e seed di produzione si lanciano dal PC con l'opzione `--prod` degli script, sull'URL *unpooled*;
- il **deploy** si fa da riga di comando (`vercel deploy --prod`, con il commit in `GIT_SHA`); il repository GitHub resta privato e separato;
- connessione al database con `sslmode=verify-full` esplicito: oggi equivale a `require`, ma non cambierà significato con la prossima versione del driver `pg`.

**Scartate:**
- un database Neon creato a mano fuori da Vercel: più passaggi per lo studente e variabili da copiare a mano;
- deploy automatico da GitHub a ogni push: richiede di autorizzare l'app di Vercel sull'account GitHub. Resta un'opzione;
- un dominio personalizzato: non serve al docente e avrebbe un costo;
- Ollama online: richiederebbe un server con GPU a pagamento. In produzione l'assistente usa solo fornitori cloud con chiave.

**Conseguenze:**
- l'app online funziona anche senza chiavi AI (C07): gestionale, MCP, log, Test Center e documentazione sono consultabili;
- ogni deploy dichiara il commit da cui nasce;
- Neon ha creato PostgreSQL 18.7 mentre in locale c'era la 17 (ADR-008): allineati nella FASE 14 (Docker e CI sulla 18).

### ADR-025 — Content-Security-Policy senza nonce
**Contesto:** la guida di sicurezza prometteva un header CSP, ma l'audit della FASE 14 ha trovato che non veniva inviato. L'app mostra testo scritto da un modello e diagrammi disegnati nel browser: una CSP limita i danni se un giorno un contenuto riuscisse a inserire uno script.

**Decisione:** CSP statica in `next.config.ts`, nella forma "senza nonce" della guida di Next.js 16: `default-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, immagini `self`/`data:`/`blob:`; `'unsafe-inline'` per gli script di avvio di Next.js e per gli stili di Mermaid; `'unsafe-eval'` solo in sviluppo; `upgrade-insecure-requests` solo su Vercel.

**Scartate:**
- CSP con nonce: obbliga a rendere dinamiche tutte le pagine (niente pagine statiche) e richiede un `proxy` che generi il nonce a ogni richiesta. Più costo e complessità per un'app dimostrativa;
- CSP con hash (SRI): in Next.js 16 è ancora sperimentale.

**Conseguenze:**
- il browser può parlare solo con questo sito, non carica plugin, non accetta form verso altri siti e l'app non può essere incorniciata;
- `'unsafe-inline'` negli script lascia aperta la porta a uno script in linea iniettato: la difesa principale contro l'XSS resta il rendering senza HTML grezzo delle risposte del modello (sicurezza.md);
- un test end-to-end controlla che la policy sia inviata e che nessuna pagina la violi, diagrammi Mermaid compresi.
