# Guida 03 — Server MCP, client MCP e conferma lato server

## 1. A cosa servono

- Il **server MCP** (`/api/mcp`) espone le funzioni del gestionale come **10 tool** standard, descritti da schemi JSON. Qualsiasi client MCP li può scoprire e invocare: il nostro harness, ma in linea di principio anche altri.
- Il **client MCP** (`McpToolGateway`) è l'unico modo in cui l'harness accede ai dati (ADR-004).

## 2. File da guardare

| File | Cosa fa |
|---|---|
| `src/app/api/mcp/route.ts` | La route Next.js: collega l'endpoint HTTP al server |
| `src/server/mcp-server/server.ts` | Verifica del token, rate limit, creazione dell'`McpServer`, `safeExecute`, registro delle esecuzioni |
| `src/server/mcp-server/tool.ts` | Le classi `NovaDeskTool`, `ReadTool`, `WriteTool` |
| `src/server/mcp-server/tools/*.ts` | I 10 tool, con descrizioni e schemi di uscita |
| `src/server/mcp-server/write-executor.ts` | **Il cuore della conferma lato server** (da studiare bene) |
| `src/server/confirmation/*.ts` | Hash degli argomenti, impronta, token, servizio delle conferme |
| `src/server/mcp-client/mcp-tool-gateway.ts` | Il client usato dall'harness |
| `docs/tools/README.md` | Documentazione dei tool, **generata dal codice** (`npm run docs:tools`) |
| `tests/integration/mcp/mcp-server.test.ts` | 16 test attraverso il protocollo MCP reale |

## 3. Il percorso di una chiamata

1. L'harness chiama `gateway.call('check_stock', {...})`.
2. Il client MCP invia una richiesta HTTP `POST /api/mcp` con JSON-RPC `tools/call` e l'intestazione `Authorization: Bearer <JWT>`.
3. `createMcpHttpHandler` verifica il JWT (firma, scadenza, destinatario). Dal token ricava **sessione, utente, run e permessi**. Il modello non può scegliere la sessione.
4. Applica il rate limit (chiamate al minuto per sessione).
5. L'SDK crea un `McpServer` **nuovo per questa sola richiesta** (protocollo senza stato) e **valida gli argomenti** con lo schema Zod del tool.
6. `safeExecute` esegue il tool, che chiama un Business Service. Ogni eccezione imprevista diventa `INTERNAL_ERROR` con un messaggio generico.
7. Il risultato torna come `structuredContent` (verificato rispetto allo schema di uscita) e una riga viene scritta in `mcp_tool_executions`.

## 4. La conferma lato server, spiegata semplice

Un tool di scrittura si chiama **due volte**.

**Prima volta — modalità `preview`:**
1. Il server calcola l'anteprima sui dati reali (prezzi, totali, giacenze prima e dopo).
2. Crea una riga in `pending_confirmations` con:
   - l'**hash degli argomenti** (lega la conferma all'operazione esatta);
   - l'**impronta dei dati letti** (lega la conferma ai valori visti nell'anteprima);
   - una scadenza di 10 minuti.
3. **Non scrive nulla.**

**L'utente clicca "Approva"** → `ConfirmationService.decide`:
1. ricalcola l'impronta: se i dati sono cambiati, la conferma diventa `invalidated`;
2. altrimenti diventa `approved` e il server calcola il **token** come HMAC dell'id della conferma con il segreto del server. Nel DB si salva solo il suo hash.

**Seconda volta — modalità `execute`, con token in `_meta`** → in **una sola transazione**:
1. blocca la conferma;
2. se è già `consumed` con lo stesso token → restituisce l'esito salvato (**replay idempotente**);
3. verifica stato, scadenza, sessione, utente, tool, hash degli argomenti;
4. rilegge i dati **bloccando le righe**: se l'impronta è cambiata → `CONFIRMATION_STALE`, niente scrittura;
5. scrive (dentro un savepoint), salva l'esito nella conferma e fa `COMMIT`.

### Perché un HMAC e non un numero casuale salvato?
Se la funzione serverless cadesse subito dopo l'approvazione, l'harness deve poter **riprovare** (correzione C05). Con l'HMAC può ricalcolare il token dall'id della conferma, perché conosce il segreto del server. Il modello invece non conosce il segreto e non vede mai il token. Il token da solo comunque non basta: serve lo stato `approved`, che solo il clic dell'utente imposta.

## 5. Scoperte reali di questa fase

- Il client MCP v2 parla di default il protocollo 2025: la versione `2026-07-28` va fissata (spike A, applicato nel gateway).
- Gli errori di validazione dell'SDK arrivano come risultato `isError` con testo `Input validation error…`: il gateway li traduce in `VALIDATION_ERROR`.
- Gli schemi `oneOf` (es. "items **oppure** filter") non vanno bene come radice dello schema di un tool: MCP vuole un oggetto. Per questo `check_stock` e `get_customer` usano un oggetto con campi facoltativi e un controllo "uno solo".

## 6. Domande probabili all'esame

- **"Che differenza c'è tra un'API REST e MCP?"** → MCP standardizza come un agente **scopre** i tool (`tools/list`, con descrizioni e schemi JSON leggibili dal modello) e li **invoca** (`tools/call`). Qualsiasi client MCP può usare lo stesso server senza codice su misura.
- **"Se qualcuno chiama `/api/mcp` direttamente, può creare un ordine?"** → No. Senza una conferma approvata dall'utente, con token valido e dati invariati, il server risponde `CONFIRMATION_REQUIRED`. Lo verificano un test automatico e la prova reale (`docs/evidence/fase-05/mcp-smoke.json`).
- **"Cosa succede se la rete cade dopo la scrittura?"** → L'harness rimanda la stessa chiamata con lo stesso token e riceve l'esito salvato, senza un secondo ordine (test "replay idempotente").

## 7. Esercizio

1. Avvia il server di sviluppo:
   ```powershell
   npm run dev
   ```
2. In un altro terminale lancia la prova end-to-end:
   ```powershell
   npm run mcp:smoke
   ```
3. Guarda la sezione `create_order_without_confirmation` del risultato e spiega perché l'ordine non è stato creato.
