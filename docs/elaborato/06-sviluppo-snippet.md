# 6. Processo di sviluppo e snippet commentati

## 6.1 Metodo: fasi con criteri di chiusura

Il progetto è stato sviluppato in **15 fasi**, ognuna chiusa da un tag Git (`fase-01` … `fase-15`) e da un report in `docs/report/FASE-XX.md`. Una fase si chiudeva solo dopo dieci passi:

1. verifica dei prerequisiti;
2. implementazione;
3. test automatici;
4. correzioni;
5. controllo di sicurezza e di conformità;
6. aggiornamento della documentazione;
7. aggiornamento della matrice dei requisiti;
8. aggiornamento del registro d'uso dell'AI;
9. commit e tag;
10. report della fase.

Regola: **non si passa alla fase successiva con errori bloccanti**.

| Fase | Contenuto | Esito principale |
|---|---|---|
| 00–01 | Analisi della traccia, piano tecnico, prove tecniche (*spike*) | 6 prove: MCP in Next.js, metadati `_meta`, autenticazione, transazioni concorrenti, budget atomico, tool call con Ollama |
| 02 | Repository, controlli automatici | Lint con il divieto dei framework agentici, controllo delle dipendenze |
| 03 | Base dati e dati sintetici | 26 tabelle, chiavi esterne composte, generatore deterministico |
| 04 | Business Services | Logica di dominio condivisa da gestionale e server MCP |
| 05 | Server MCP | 10 tool, conferma lato server, involucro degli errori |
| 06 | Harness | Ciclo, arresto, validazione, conferma, log (traguardo: nucleo conforme alla traccia) |
| 07 | Modelli | Adattatori Anthropic, OpenAI/Gemini, Ollama; prima prova reale con Ollama |
| 08 | Conferma e sicurezza via web | API con streaming, conferma via HTTP, idempotenza |
| 09 | Interfaccia | 14 sezioni in italiano, tema chiaro e scuro, versione per telefono |
| 10 | Log | Sezione log, esportazione JSON, costi reali |
| 11 | Test Center | 18 scenari, 3 ripetizioni con un modello reale |
| 12 | Pubblicazione | Vercel, Neon, repository privato |
| 13 | Documentazione | Diagrammi allineati al codice, guida all'installazione |
| 14 | Audit | PostgreSQL 18 ovunque, installazione da zero, revisione di sicurezza |
| 15 | Elaborato | Questo documento, stima dei costi |

Durante lo sviluppo sono stati scritti tre tipi di test:
- **56 test unitari**: validatori, impronte, costi, condizioni di arresto, adattatori con risposte registrate, ciclo con il modello simulato;
- **116 test di integrazione** su una vera base dati PostgreSQL: transazioni, concorrenza, isolamento tra sessioni, budget, idempotenza, conferme invalidate, server MCP via HTTP;
- **15 test end-to-end** dell'interfaccia con Playwright.

Il repository contiene anche una configurazione di integrazione continua (GitHub Actions) con gli stessi controlli. Il codice applicativo conta circa 18.000 righe di TypeScript, i test circa 3.400.

## 6.2 Difficoltà incontrate

- **Tool call con un modello piccolo.** Il modello locale da 4 miliardi di parametri tende a chiedere conferma *in chat* invece di proporre il tool di scrittura (capitolo 8). Si è scelto di **non** aggirare il problema nel codice, per esempio forzando la tool call: il comportamento è documentato come limite del modello.
- **Descrizioni dei tool come interfaccia.** Tre correzioni sono nate da esecuzioni reali:
  - la ricerca "monitor 27 pollici" non trovava nulla perché richiedeva tutte le parole: ora le parole vuote vengono ignorate e, se non trova risultati, la ricerca si allarga e lo dichiara;
  - la descrizione del filtro `low_stock` è stata chiarita;
  - due asserzioni dei test erano troppo rigide sul formato dei numeri.
- **Sistemi senza stato.** Il server MCP non conserva nulla tra una richiesta e l'altra e le funzioni serverless possono essere interrotte. Per questo tutto lo stato dell'agente vive nella base dati e il ciclo riparte sempre dal trascritto (paragrafo 5.1).
- **Evidenze non falsificabili.** Ogni esito di test è salvato con la copia del log, il commit e il modello, e le tabelle sono generate da script: nessun risultato è scritto a mano.

## 6.3 Snippet 1 — Il ciclo agentico

Il metodo `AgentLoop.drive` (file `src/server/harness/agent-loop.ts`) è il cuore dell'harness. È riportato quasi per intero; i numeri tra parentesi quadre sono quelli dei passi del paragrafo 5.2.

```ts
async drive(lc: LoopContext): Promise<RunOutcome> {
  // [2] TOOL DISCOVERY: i tool si leggono dal server MCP a ogni invocazione (mai elencati nel codice dell'harness).
  let catalog: ToolCatalog;
  try {
    catalog = new ToolCatalog(await lc.gateway.discover());
    await this.deps.store.recordStep(lc.run, { /* passo "run_started" con l'elenco dei tool */ });
  } catch (e) {
    await this.recordError(lc, 'discover', e);
    return this.finish(lc, 'stopped', 'tools_unavailable',
      'Il server dei tool (MCP) non è raggiungibile: riprova tra poco.');
  }
  const validator = new ParameterValidator(catalog.tools);
  const scopes = await this.deps.budget.scopesFor(lc.ctx, lc.run.id, lc.budgetLimits);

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
      if (response.stopReason === 'max_tokens') {
        return this.finish(lc, 'stopped', 'output_truncated',
          text || 'La risposta è stata interrotta perché troppo lunga.');
      }
      return this.finish(lc, 'completed', 'completed', text);
    }
    // Altrimenti si torna in cima: la tool call è ora "in sospeso" e verrà risolta al giro successivo.
  }
}
```

**Commento.**

1. **La scoperta dei tool avviene a ogni invocazione.** L'harness non contiene l'elenco dei tool: lo chiede al server con `tools/list`. Aggiungere un tool al server lo rende disponibile all'agente senza toccare l'harness. Se il server non risponde, l'esecuzione si ferma con un motivo esplicito (`tools_unavailable`) invece di proseguire alla cieca.
2. **Il ciclo è "guidato dal trascritto".** Non esiste una variabile che ricordi "ora devo eseguire il tool X". A ogni giro il ciclo rilegge la conversazione salvata e guarda l'ultimo messaggio del modello:
   - se contiene una tool call senza risultato, la risolve;
   - altrimenti chiama il modello.

   Così, dopo una sospensione per conferma o dopo un'interruzione, basta richiamare `drive`: il ciclo trova da solo il punto in cui era rimasto.
3. **Le condizioni di arresto si controllano prima di spendere.** `checkStopBeforeModel` controlla iterazioni, tempo e token *prima* della chiamata al modello. Il budget viene prenotato dentro `callModel`, sempre prima della chiamata.
4. **Ogni uscita passa da `finish`.** `finish` salva lo stato finale, il motivo e il testo per l'utente: non c'è un'uscita che lasci un'esecuzione "a metà" nella base dati.
5. **`resolvePendingToolCalls` contiene tutti i controlli sulla tool call**, in quest'ordine:
   1. una sola tool call per turno;
   2. tool esistente;
   3. parametri validi (Ajv sullo schema del server);
   4. chiamate ripetute;
   5. lettura o scrittura.

   Le scritture passano da `resolveWriteCall`. Il passaggio chiave di quel metodo è questo:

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
    await this.recordToolResultStep(lc, stepKey, iteration, call, result, this.deps.now() - started);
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

Il modello vede solo l'esito. Il token di conferma è calcolato dall'harness con un segreto che il modello non conosce, e la decisione viene letta dalla base dati, dove può scriverla solo la richiesta HTTP dell'operatore autenticato.

## 6.4 Snippet 2 — Un tool di scrittura: `create_order`

La **definizione** del tool (`src/server/mcp-server/tools/write-tools.ts`) dichiara tutto ciò che serve al modello e alla documentazione:

```ts
export const createOrderTool = new WriteTool(
  {
    name: 'create_order',
    title: 'Crea ordine',
    description:
      'Crea un nuovo ordine per un cliente esistente (codice CUS-xxxxx) con una o più righe (SKU e quantità). ' +
      'Prima verifica il cliente e la disponibilità con get_customer e check_stock.' +
      CONFIRMATION_NOTE,              // "Operazione di SCRITTURA: … procederà solo dopo la conferma esplicita."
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

L'**esecuzione** confermata (`src/server/mcp-server/write-executor.ts`) avviene in un'unica transazione. Questa è la parte essenziale:

```ts
const outcome = await deps.db.transaction(async (tx) => {
  // 1. Blocca la conferma: due esecuzioni simultanee della stessa conferma si mettono in fila.
  const [c] = await tx.select().from(pendingConfirmations)
    .where(and(eq(pendingConfirmations.id, confirmationId),
               eq(pendingConfirmations.sessionId, tctx.session.sessionId)))   // solo la propria sessione
    .for('update');
  if (!c || c.tokenHash === null || c.tokenHash !== tokenHash(token)) {
    return err('confirmation_invalid', 'CONFIRMATION_INVALID', 'Conferma non valida per questa sessione');
  }
  // 2. Già eseguita con lo stesso token? Si restituisce l'esito salvato: nessuna seconda scrittura (C05).
  if (c.status === 'consumed' && c.result) {
    return { outcome: 'idempotent_replay', isError: false, confirmationId,
             data: { ...c.result, idempotent_replay: true }, summary: 'Operazione già eseguita in precedenza…' };
  }
  // 3. Stato, scadenza, utente, tool e hash canonico degli argomenti devono corrispondere.
  if (c.status !== 'approved') return err(/* CONFIRMATION_INVALID */);
  if (c.expiresAt <= new Date()) { /* stato 'expired' */ return err(/* CONFIRMATION_EXPIRED */); }
  if (c.userId !== tctx.session.userId || c.toolName !== tool.name
      || c.argumentsHash !== argumentsHash(tool.name, parsed)) return err(/* CONFIRMATION_INVALID */);

  // 4. C04: si rileggono i dati con le righe BLOCCATE. Se differiscono dall'anteprima approvata, niente scrittura.
  const fresh = await op.buildPreview(tx, tctx.session, parsed, true);
  if (previewFingerprint(fresh.snapshot) !== c.previewFingerprint) {
    await tx.update(pendingConfirmations)
      .set({ status: 'invalidated', invalidatedReason: 'Dati cambiati tra anteprima ed esecuzione' })
      .where(eq(pendingConfirmations.id, c.id));
    return err('confirmation_stale', 'CONFIRMATION_STALE', "I dati sono cambiati dopo l'anteprima: serve una nuova conferma");
  }

  // 5. Registro dell'esecuzione, poi la scrittura in un savepoint; l'esito viene salvato nella conferma.
  await tx.insert(mcpToolExecutions).values({ /* id, sessione, esecuzione, tool, argomenti, conferma */ });
  const result = await tx.transaction((sp) =>
    op.commit(sp, tctx.session, parsed, { actor: 'agent', confirmationId: c.id, toolExecutionId: executionId }));
  await tx.update(pendingConfirmations)
    .set({ status: 'consumed', consumedAt: new Date(), result })
    .where(eq(pendingConfirmations.id, c.id));
  return { outcome: 'success', isError: false, confirmationId: c.id, executionId, data: result, summary: 'Operazione eseguita.' };
});
```

**Commento.**

1. **Il controllo è nel server, non solo nell'harness.** Chi chiamasse `create_order` direttamente via MCP, senza conferma, riceverebbe `CONFIRMATION_REQUIRED` prima ancora di arrivare a questa transazione. Chi avesse un identificativo di conferma ma non il token riceverebbe `CONFIRMATION_INVALID`. Il token è un HMAC con un segreto del server: non si può indovinare.
2. **Il blocco `FOR UPDATE` sulla conferma** mette in fila due esecuzioni simultanee della stessa conferma, per esempio un doppio clic o una ripresa dopo un'interruzione. La seconda trova lo stato `consumed` e riceve l'esito salvato: l'ordine viene creato una sola volta.
3. **L'impronta ricalcolata con le righe bloccate** (punto 4) è la correzione C04. Se tra l'anteprima e l'esecuzione la giacenza, il prezzo o lo stato del cliente sono cambiati, l'operatore ha approvato qualcosa che non esiste più: la conferma viene invalidata e non si scrive nulla. Lo scenario TS-18 e due test di integrazione lo verificano.
4. **Il savepoint** isola la scrittura: se fallisce per una regola di business, si annulla solo lei, la conferma diventa `failed` con il motivo, e il resto della transazione può registrarlo.
5. **Tracciabilità:** la riga in `mcp_tool_executions` è inserita *prima* della scrittura, perché i movimenti di magazzino la referenziano. Ogni pezzo uscito dal magazzino porta quindi con sé il tool, l'esecuzione dell'agente e la conferma dell'operatore che l'hanno prodotto.

## 6.5 Uso di assistenti AI

La traccia chiede di indicare l'uso di assistenti AI per la programmazione e per la stesura dell'elaborato.

**Strumento.** Claude Code (Anthropic), modello Claude Opus 5.5, in modalità agente con accesso alla cartella del progetto.

**Programmazione.** L'assistente ha scritto la maggior parte del codice, dei test, degli script e della documentazione tecnica, su indicazione dello studente e fase per fase:
- **ruolo dello studente:** ha definito requisiti e vincoli, approvato il piano e le correzioni architetturali (C01–C10), preso le decisioni che comportavano costi o accessi (account Vercel, Neon, GitHub, chiavi), verificato il funzionamento;
- **tracciabilità:** ogni commit prodotto con l'assistente termina con `Co-Authored-By: Claude Opus 5.5`;
- **registro:** `docs/ai-usage/registro-attivita.md` elenca, per ogni fase, cosa ha fatto l'assistente, quale decisione ha preso lo studente, cosa è stato prodotto e cosa resta da verificare. Il registro riporta anche gli errori dell'assistente, per esempio uno script che aveva alterato dei file prima di un commit, poi ripristinati.

**Revisione indipendente.** Nella FASE 14 il codice è stato riletto da un sotto-agente revisore di sicurezza, in sola lettura. Ogni rilievo è stato ricontrollato sul codice prima di correggerlo.

**Studio.** Per poter spiegare il codice, l'assistente ha preparato la cartella `docs/didattica/`: 11 guide, una per componente, con domande d'esame ed esercizi.

**Stesura dell'elaborato.** Questa versione è stata redatta con l'assistente a partire da documenti, codice e dati reali del progetto. Le tabelle dei risultati sono generate da script sulle esecuzioni salvate. Lo studente rivede e integra il testo, compila le parti che richiedono una sua misura (paragrafo 8.4) e ne è responsabile.

**Cosa l'assistente non ha fatto:**
- non ha inventato risultati, log o tempi: dove manca una misura, il testo lo dice;
- non ha inserito credenziali nel sito di produzione;
- non ha attivato servizi a pagamento.
