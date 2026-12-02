# 6. Processo di sviluppo e snippet commentati

## 6.1 Metodo: fasi con criteri di chiusura

Il progetto è stato sviluppato in **15 fasi**, ognuna chiusa da test, correzioni, controllo di sicurezza, documentazione, un tag Git (`fase-01` … `fase-15`) e un report (`docs/report/FASE-XX.md`). **Non si passa alla fase successiva con errori bloccanti**.

| Fase | Contenuto ed esito principale |
|---|---|
| 00–01 | Analisi, piano tecnico, 6 prove tecniche: MCP in Next.js, `_meta`, autenticazione, transazioni concorrenti, budget atomico, tool call con Ollama |
| 02–03 | Repository e lint con il divieto dei framework agentici; base dati con 26 tabelle, chiavi esterne composte, dati sintetici deterministici |
| 04–05 | Business Services condivisi da gestionale e server MCP; server MCP con 10 tool e conferma lato server |
| 06–07 | Harness (ciclo, arresto, validazione, conferma, log); adattatori Anthropic, OpenAI/Gemini, Ollama |
| 08–10 | API con streaming, conferma via HTTP, idempotenza; interfaccia con 14 sezioni, tema scuro, telefono; log, esportazione JSON, costi reali |
| 11 | Test Center: 18 scenari, 3 ripetizioni |
| 12–13 | Pubblicazione (Vercel, Neon); diagrammi e guida all'installazione |
| 14–15 | Audit (PostgreSQL 18, installazione da zero, revisione di sicurezza); elaborato e stima dei costi |

Il codice applicativo conta circa 18.000 righe di TypeScript, i test (paragrafo 7.6) circa 3.400.

## 6.2 Difficoltà incontrate

- **Modello piccolo.** Il modello locale da 4 miliardi di parametri tende a chiedere conferma *in chat* invece di proporre il tool di scrittura: limite documentato, non aggirato nel codice (capitolo 8).
- **Sistemi senza stato.** Server MCP e funzioni serverless non conservano nulla tra le richieste: lo stato dell'agente vive nella base dati (paragrafo 5.1).

## 6.3 Snippet 1 — Il ciclo agentico

`AgentLoop.drive` (`src/server/harness/agent-loop.ts`) è il cuore dell'harness; tra parentesi quadre i passi del paragrafo 5.2.

```ts
async drive(lc: LoopContext): Promise<RunOutcome> {
  // [2] TOOL DISCOVERY: i tool si leggono dal server MCP a ogni invocazione (mai elencati nel codice dell'harness).
  let catalog: ToolCatalog;
  try {
    catalog = new ToolCatalog(await lc.gateway.discover());
    /* … */
  } catch (e) {
    /* … */
    return this.finish(lc, 'stopped', 'tools_unavailable',
      'Il server dei tool (MCP) non è raggiungibile: riprova tra poco.');
  }
  /* … */

  // [12] Il ciclo prosegue finché una condizione esplicita non lo ferma o non lo sospende.
  for (;;) {
    const transcript = await this.deps.store.loadMessages(lc.run.conversationId);

    // [5] C'è una tool call ancora senza risultato nell'ultimo messaggio dell'assistente?
    const pending = AgentLoop.unresolvedToolCalls(transcript);
    if (pending.length > 0) {
      const r = await this.resolvePendingToolCalls(lc, catalog, validator, transcript, pending);
      if (r.type !== 'continue') return r.outcome;   // sospeso per conferma, oppure fermato
      continue;
    }

    // [13] Condizioni di arresto da controllare PRIMA di spendere una nuova chiamata al modello.
    const stop = this.checkStopBeforeModel(lc);
    if (stop) return this.finish(lc, 'stopped', stop.reason, stop.message);

    // [3]-[4] Chiamata al modello (con prenotazione del budget).
    const response = await this.callModel(lc, catalog, transcript, scopes);
    if ('stop' in response) return response.stop;

    const toolCalls = response.content.filter((b) => b.type === 'tool_call');
    const text = AgentLoop.textOf(response.content);
    if (toolCalls.length === 0) {
      // [13]-[14] Il modello ha risposto senza chiedere tool: il compito è concluso.
      /* … */
      return this.finish(lc, 'completed', 'completed', text);
    }
    /* … */
  }
}
```

**Commento.** I tool non sono elencati nell'harness: si chiedono al server con `tools/list` a ogni invocazione. Il ciclo è **guidato dal trascritto**: a ogni giro rilegge la conversazione salvata e risolve la tool call in sospeso oppure chiama il modello, quindi dopo una sospensione o un'interruzione basta richiamare `drive`. Arresto e prenotazione del budget precedono sempre la chiamata al modello; ogni uscita passa da `finish`, che salva stato, motivo e testo. `resolvePendingToolCalls` controlla: una tool call per turno, tool esistente, parametri validi (Ajv), chiamate ripetute, lettura o scrittura. Le scritture passano da `resolveWriteCall`:

```ts
// La conferma esiste: si agisce in base alla DECISIONE registrata nel database (mai in base al testo del modello).
switch (confirmation.status) {
  case 'approved':
  case 'consumed': {
    // [9] Il token NON viene dal modello: lo ricalcola l'harness con il segreto del server.
    const result = await lc.gateway.call(call.name, call.arguments, {
      mode: 'execute',
      confirmationId: confirmation.id,
      confirmationToken: confirmationToken(this.deps.tokenSecret, confirmation.id),
      correlationId, toolCallId: call.id, timeoutMs: lc.limits.toolCallTimeoutMs,
    });
    /* … */
    return this.afterResult(lc, call, result);
  }
  case 'rejected':
    return this.decidedResult(lc, call, stepKey, 'rejected', {
      code: 'USER_REJECTED',
      message: "L'utente ha rifiutato l'operazione: nessun dato è stato modificato.",
    });
  // … 'pending' (ancora in attesa o scaduta), 'expired', 'invalidated', 'failed'
}
```

Il token lo calcola l'harness con un segreto ignoto al modello; la decisione la scrive nella base dati solo la richiesta HTTP dell'operatore autenticato.

## 6.4 Snippet 2 — Un tool di scrittura: `create_order`

La definizione del tool (`src/server/mcp-server/tools/write-tools.ts`):

```ts
export const createOrderTool = new WriteTool(
  {
    name: 'create_order',
    /* … titolo e descrizione per il modello, con la nota sulla conferma obbligatoria */
    inputSchema: createOrderInput,    // Zod → JSON Schema 2020-12 pubblicato in tools/list
    outputSchema: createOrderOutput,  // anteprima oppure esito
    effects: "In una transazione: inserisce l'ordine (stato confirmed) e le righe con il prezzo corrente, " +
      'scala la giacenza dei prodotti, registra un movimento di magazzino "sale" per riga. Idempotente per conferma.',
    example: { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 5 }] },
  },
  WRITE_OPERATIONS.create_order,      // buildPreview() + commit(): logica di dominio in OrderService
  executeWriteTool as never,          // protocollo di conferma comune ai 3 tool di scrittura
);
```

Il tool descrive sé stesso (schemi, effetti, esempio) e delega il resto: la logica a `OrderService`, la conferma a `executeWriteTool` (`write-executor.ts`), che esegue l'operazione confermata in un'unica transazione:

```ts
const outcome = await deps.db.transaction(async (tx) => {
  // 1. Blocca la conferma: due esecuzioni simultanee della stessa conferma si mettono in fila.
  const [c] = await tx.select().from(pendingConfirmations)
    .where(and(eq(pendingConfirmations.id, confirmationId),
               eq(pendingConfirmations.sessionId, tctx.session.sessionId)))   // solo la propria sessione
    .for('update');
  /* … */
  // 2. Già eseguita con lo stesso token? Si restituisce l'esito salvato: nessuna seconda scrittura (C05).
  if (c.status === 'consumed' && c.result) {
    /* … */
  }
  // 3. Stato, scadenza, utente, tool e hash canonico degli argomenti devono corrispondere.
  /* … */

  // 4. C04: si rileggono i dati con le righe BLOCCATE. Se differiscono dall'anteprima approvata, niente scrittura.
  const fresh = await op.buildPreview(tx, tctx.session, parsed, true);
  if (previewFingerprint(fresh.snapshot) !== c.previewFingerprint) {
    /* … */
    return err('confirmation_stale', 'CONFIRMATION_STALE', "I dati sono cambiati dopo l'anteprima: serve una nuova conferma");
  }

  // 5. Registro dell'esecuzione, poi la scrittura in un savepoint; l'esito viene salvato nella conferma.
  await tx.insert(mcpToolExecutions).values({ /* id, sessione, esecuzione, tool, argomenti, conferma */ });
  const result = await tx.transaction((sp) =>
    op.commit(sp, tctx.session, parsed, { actor: 'agent', confirmationId: c.id, toolExecutionId: executionId }));
  /* … */
  return { outcome: 'success', isError: false, confirmationId: c.id, executionId, data: result, summary: 'Operazione eseguita.' };
});
```

**Commento.** Il controllo è anche nel server: una chiamata MCP diretta senza conferma riceve `CONFIRMATION_REQUIRED`; senza il token (un HMAC con un segreto del server), `CONFIRMATION_INVALID`. `FOR UPDATE` mette in fila due esecuzioni della stessa conferma: la seconda riceve l'esito salvato e l'ordine nasce una sola volta. Il punto 4 (C04) invalida la conferma se giacenza, prezzo o stato del cliente sono cambiati dopo l'anteprima; lo verificano due test di integrazione. Il savepoint annulla solo la scrittura fallita (conferma `failed`). La riga in `mcp_tool_executions` precede la scrittura perché i movimenti di magazzino la referenziano: ogni pezzo uscito è collegato a tool, esecuzione e conferma.

## 6.5 Uso di assistenti AI

**Strumento.** Claude Code (Anthropic), modello Claude Opus 5.5, in modalità agente con accesso alla cartella del progetto.

**Programmazione.** L'assistente ha scritto la maggior parte del codice, dei test, degli script e della documentazione tecnica, su indicazione dello studente e fase per fase:
- **ruolo dello studente:** ha definito requisiti e vincoli, approvato il piano e le correzioni architetturali (C01–C10), preso le decisioni che comportavano costi o accessi (account Vercel, Neon, GitHub, chiavi), verificato il funzionamento;
- **tracciabilità:** ogni commit prodotto con l'assistente termina con `Co-Authored-By: Claude Opus 5.5`;
- **registro:** `docs/ai-usage/registro-attivita.md` elenca, per ogni fase, cosa ha fatto l'assistente, quale decisione ha preso lo studente, cosa è stato prodotto e cosa resta da verificare. Riporta anche gli errori dell'assistente, per esempio uno script che aveva alterato dei file prima di un commit, poi ripristinati.

**Revisione indipendente.** Nella FASE 14 il codice è stato riletto da un sotto-agente revisore di sicurezza, in sola lettura. Ogni rilievo è stato ricontrollato sul codice prima di correggerlo.

**Studio.** Per poter spiegare il codice, l'assistente ha preparato la cartella `docs/didattica/`: 11 guide, una per componente, con domande d'esame ed esercizi.

**Stesura dell'elaborato.** Questa versione è stata redatta con l'assistente a partire da documenti, codice e dati reali del progetto. Le tabelle dei risultati sono generate da script sulle esecuzioni salvate. Lo studente rivede e integra il testo, compila le parti che richiedono una sua misura (paragrafo 8.4) e ne è responsabile.

**Cosa l'assistente non ha fatto:**
- non ha inventato risultati, log o tempi: dove manca una misura, il testo lo dice;
- non ha inserito credenziali nel sito di produzione;
- non ha attivato servizi a pagamento.
