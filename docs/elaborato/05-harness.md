# 5. L'harness agentico

## 5.1 Principio: il modello propone, l'harness decide

L'harness è il programma che sta tra l'utente, il modello e il server MCP. Il modello **non chiama mai** il server MCP: restituisce del testo oppure una *richiesta* di tool call. L'harness controlla la richiesta (il tool esiste? i parametri sono validi? è una scrittura? c'è budget?) e solo dopo la esegue attraverso il client MCP.

Il ciclo è scritto a mano in TypeScript (`src/server/harness/agent-loop.ts`, circa 870 righe). L'harness nel suo insieme conta circa 1.950 righe, senza alcun framework agentico.

La **fonte di verità** è il trascritto della conversazione salvato nella base dati (`agent_messages`). A ogni giro il ciclo rilegge il trascritto e decide da solo cosa fare:
- se l'ultimo messaggio del modello contiene una tool call senza risultato, la risolve;
- altrimenti chiama il modello.

Grazie a questa scelta lo **stesso codice** gestisce tre situazioni diverse:
- il flusso normale;
- la ripresa dopo una conferma dell'utente;
- il recupero dopo un'interruzione del processo.

## 5.2 Il ciclo

I commenti del codice numerano i 14 passi del ciclo.

| Passo | Cosa avviene | Dove |
|---|---|---|
| 1 | Ricezione della richiesta, salvataggio del messaggio utente | `AgentHarness.startRun` |
| 2 | Scoperta dei tool dal server MCP (`tools/list`) | `AgentLoop.drive` → `gateway.discover()` |
| 3 | Invio a modello di richiesta, conversazione e schemi dei tool | `callModel` |
| 4 | Analisi della risposta: blocchi di testo e tool call | `callModel` |
| 5 | Individuazione della tool call ancora senza risultato | `unresolvedToolCalls`, `resolvePendingToolCalls` |
| 6 | Validazione dei parametri con lo schema pubblicato dal server | `ParameterValidator` (Ajv) |
| 7 | Verifica del tipo di tool: lettura o scrittura | `ToolCatalog.isWrite` |
| 8 | Per le scritture: anteprima, sospensione, attesa della decisione | `resolveWriteCall` |
| 9 | Esecuzione del tool via MCP | `gateway.call` |
| 10 | Registrazione del risultato nel log | `RunStore.recordStep` |
| 11 | Risultato aggiunto alla conversazione, letto dal modello al giro successivo | `appendToolResult` |
| 12 | Nuova iterazione | ciclo `for (;;)` |
| 13 | Arresto: completamento o condizione esplicita | `checkStopBeforeModel`, `finish` |
| 14 | Risposta finale all'utente | `RunOutcome.finalText` |

Si esegue **una sola tool call per turno** (ADR-010). Se il modello ne chiede più di una, le altre ricevono l'errore esplicito `ONE_TOOL_PER_TURN` e il modello può richiederle dopo aver letto il primo risultato. Le ragioni sono due: il log resta lineare, e una scrittura non può mai partire "in parallelo" a una lettura che ne doveva condizionare la decisione.

## 5.3 Condizioni di arresto

Il ciclo non ha un'uscita implicita: si ferma solo per uno di 13 motivi espliciti, salvati nel campo `stop_reason` dell'esecuzione. I limiti sono configurabili; l'amministratore può alzarli fino a un tetto deciso dal server, l'operatore può solo abbassarli.

| Motivo | Quando | Valore predefinito |
|---|---|---|
| `completed` | Il modello risponde senza chiedere tool | — |
| `max_iterations` | Chiamate al modello esaurite | 8 (tetto 15) |
| `run_timeout` | Durata massima della richiesta | 240 s (la piattaforma ne concede 300) |
| `token_limit` | Token totali dell'esecuzione | 60.000 |
| `budget_exceeded` | La prenotazione del costo è rifiutata in uno degli ambiti | 0,05 $ per esecuzione, 2 $ per sessione, 5 $/mese per codice, 10 $/mese globali |
| `consecutive_tool_errors` | Errori di tool di fila | 3 |
| `loop_detected` | Stessa tool call con argomenti identici | oltre 3 volte |
| `tools_unavailable` | Server MCP irraggiungibile | — |
| `provider_error` | Errore non ritentabile del fornitore, o tentativi esauriti | 2 nuovi tentativi |
| `output_truncated` | Risposta tagliata per lunghezza | — |
| `confirmation_expired` | Nessuna decisione sulla conferma | 10 minuti |
| `cancelled_by_user` | Pulsante "Interrompi" | — |
| `internal_error` | Eccezione imprevista (messaggio generico all'utente) | — |

I limiti su iterazioni, tempo e token si controllano **prima** di ogni chiamata al modello: un'esecuzione non spende mai una chiamata che sa già di non poter usare. Quando si ferma per un limite, l'agente lo dice all'utente con un messaggio chiaro. Per esempio: *"Ho raggiunto il limite di 2 passaggi per questa richiesta. Ecco cosa sono riuscito a fare finora; puoi chiedermi di continuare."* (scenario TS-14).

## 5.4 Gestione degli errori dei tool

| Situazione | Chi la rileva | Cosa riceve il modello | Conta tra gli errori di fila |
|---|---|---|---|
| Tool inesistente (inventato dal modello) | `ToolCatalog` | `TOOL_NOT_FOUND` con l'elenco dei tool validi | sì |
| Parametri non validi | Ajv nell'harness, Zod nel server | `VALIDATION_ERROR` con i problemi campo per campo | sì |
| Errore di business | server | `NOT_FOUND`, `INSUFFICIENT_STOCK`, `INVALID_STATE`, `AMBIGUOUS_MATCH`… | no |
| Eccezione dentro il tool | involucro del server | `INTERNAL_ERROR` generico | sì |
| Tempo scaduto | segnale di interruzione (15 s) | `TOOL_TIMEOUT` | sì |
| Server MCP non raggiungibile | client MCP | un nuovo tentativo, poi `TOOL_UNAVAILABLE` | sì |
| Fornitore del modello sovraccarico o in errore di rete | adattatore | nessun messaggio: l'harness ritenta con attesa crescente e registra il tentativo | — |

Gli errori **diventano dati** per il modello: il risultato del tool contiene un codice, un messaggio in italiano e l'indicazione se ha senso ritentare. Il modello può così correggere i parametri o spiegare il problema all'utente invece di inventare una risposta.

Gli errori di business non contano tra gli errori consecutivi, perché sono risposte legittime: "giacenza insufficiente" è un'informazione, non un guasto.

Il risultato di un tool passato al modello è tagliato a 12.000 caratteri. Così si limitano i costi e la superficie per istruzioni ostili nascoste nei dati.

## 5.5 Conferma umana (human-in-the-loop)

Quando il modello chiede un tool di scrittura, l'harness:

1. controlla il limite di scritture proposte per esecuzione (3);
2. chiama il tool in **modalità anteprima**: il server crea la conferma in attesa e restituisce l'anteprima;
3. se l'anteprima fallisce già (per esempio per giacenza insufficiente), passa l'errore al modello e non chiede nulla all'utente;
4. altrimenti **sospende** l'esecuzione (`awaiting_confirmation`), invia all'interfaccia l'evento `confirmation_required` e termina la richiesta HTTP.

L'interfaccia mostra **l'anteprima calcolata dal server, non il testo del modello**: cliente, righe, prezzi, IVA, totale, giacenza prima e dopo, avvisi. C'è un conto alla rovescia e due pulsanti, Approva e Rifiuta; la chat resta bloccata finché non si decide.

Alla decisione l'harness riprende ed esegue il tool, oppure restituisce al modello `USER_REJECTED`, `CONFIRMATION_EXPIRED` o `CONFIRMATION_STALE`, sempre con il messaggio "nessun dato è stato modificato". La decisione letta è **quella salvata nella base dati**, mai il testo della conversazione: se il modello scrive "l'utente ha confermato", non cambia nulla.

| Minaccia | Contromisura |
|---|---|
| Il modello si auto-approva o finge una conferma | L'approvazione richiede il cookie dell'utente e un clic; il token non entra mai nel contesto del modello |
| Argomenti cambiati dopo l'approvazione | Hash canonico di tool e argomenti, verificato all'esecuzione |
| Dati cambiati dopo l'anteprima | Impronta ricalcolata con le righe bloccate |
| Token riusato o doppio clic | Token monouso; un secondo invio restituisce l'esito salvato senza scrivere di nuovo |
| Chiamata diretta al server MCP | Senza token valido: `CONFIRMATION_REQUIRED` |
| Istruzioni ostili dentro un dato | Prompt di sistema: i risultati dei tool sono dati; nessun tool generico (niente SQL o URL liberi); ogni scrittura passa comunque dall'utente |

## 5.6 Log strutturato

Ogni esecuzione lascia tre registri, collegati da un identificativo di correlazione `<id esecuzione>:<passo>`:

- **`agent_steps`, lato harness.** Un passo per ogni evento, con tipo, stato, durata e contenuto:
  - avvio (con l'elenco dei tool scoperti);
  - richiesta al modello (numero di messaggi e di tool, token d'ingresso stimati, importo prenotato);
  - risposta del modello (testo, tool call, token reali, costo);
  - validazione, tool call e risultato (tool, parametri, esito);
  - richiesta e decisione di conferma;
  - nuovi tentativi, errori, arresto.
- **`mcp_tool_executions`, lato server.** Ogni esecuzione di un tool, con argomenti, esito, codice d'errore, durata e conferma collegata. I movimenti di magazzino generati da una scrittura puntano a questa riga.
- **`ai_usage_ledger`, lato consumi.** Ogni chiamata al modello, con fornitore, modello, token d'ingresso e d'uscita, origine del dato (`reported` se dichiarato dal fornitore, `estimated` o `unavailable`), listino applicato e costo stimato.

Ogni passo ha una chiave deterministica (es. `it2:tool:<id della call>`) unica per esecuzione. Riprendere un'esecuzione non duplica i passi.

Estratto del log reale dello scenario TS-06 (`agent_steps`, contenuti abbreviati):

| # | Iter. | Tipo | Durata | Contenuto |
|---|---|---|---|---|
| 1 | 0 | `run_started` | — | 10 tool scoperti, con tipo di accesso |
| 2 | 1 | `model_request` | 1.669 ms | `qwen3.5:4b`, 1 messaggio, 10 tool, 3.830 token stimati |
| 3 | 1 | `model_response` | 1.669 ms | tool call; 2.766 token in, 77 out; costo 0 $ |
| 4 | 1 | `tool_call` | 48 ms | `check_stock` {items: [{sku: MON-0001, quantity: 5}]} |
| 5 | 1 | `tool_result` | 48 ms | disponibili 40, richiesti 5, sufficiente |
| 6–7 | 2 | richiesta e risposta del modello | 2.076 ms | "Procedo ora a creare l'ordine…" + tool call `create_order` |
| 8 | 2 | `tool_call` (anteprima) | 22 ms | `create_order` in modalità `preview` |
| 9 | 2 | `confirmation_requested` | 25 ms | anteprima: 5 × MON-0001 a 289 €, giacenza dopo 35 |
| 10–11 | 2 | ripresa e `confirmation_decided` | — | decisione `approved` |
| 12–13 | 2 | `tool_call` e `tool_result` (esecuzione) | 80 ms | ordine creato |
| 14–15 | 3 | richiesta e risposta del modello | 2.390 ms | risposta finale con numero d'ordine e totali |
| 16 | 3 | `stop` | — | `completed` |

Nell'interfaccia lo stesso log è visibile in due modi:
- **in tempo reale** nell'assistente, come linea temporale delle operazioni trasmessa con *Server-Sent Events*;
- **a posteriori** nella sezione *Log dell'agente*, con filtri, dettaglio di ogni esecuzione ed esportazione in JSON.

Token, chiavi, cookie e intestazioni di autorizzazione vengono oscurati prima di essere scritti.

## 5.7 Astrazione dal modello

Tutto l'harness dipende solo dall'interfaccia `ModelProvider`:

```ts
interface ModelProvider {
  readonly id: string;
  generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
}
```

La richiesta contiene istruzioni di sistema, messaggi, tool, modello, massimo di token d'uscita e opzioni. La risposta contiene blocchi normalizzati (testo, tool call, ed eventuali blocchi opachi propri del fornitore), il motivo di fine, i token e la latenza. Ogni adattatore traduce in entrambe le direzioni:

| Dato | Anthropic | OpenAI / Gemini | Ollama |
|---|---|---|---|
| Tool call | blocchi `tool_use` | `tool_calls`, argomenti come stringa JSON | `tool_calls`, argomenti come oggetto |
| Risultato del tool | blocco `tool_result` | messaggio di ruolo `tool` | messaggio di ruolo `tool` |
| Token | `input_tokens`, `output_tokens` | `prompt_tokens`, `completion_tokens` | `prompt_eval_count`, `eval_count` |

Gli errori di ogni fornitore diventano un `ProviderError` con un tipo (limite di frequenza, sovraccarico, rete, autenticazione, richiesta non valida…) e l'indicazione se è ritentabile. I client degli SDK sono creati senza nuovi tentativi automatici: li fa l'harness, così ogni tentativo finisce nel log.

Il modello da usare si sceglie nell'interfaccia o con un parametro della riga di comando. I parametri specifici di ciascun modello stanno nella tabella `ai_models`, quindi cambiare modello **non richiede modifiche al codice**. Due esempi: per Ollama la dimensione del contesto e la disattivazione del ragionamento; per Anthropic l'assenza di `temperature`, rifiutata dai modelli attuali.

## 5.8 Budget e costi

Prima di ogni chiamata a un modello a pagamento, il `BudgetGuard` **prenota** il costo massimo plausibile della chiamata. La stima è prudente: token d'ingresso ≈ caratteri / 3, e il massimo dei token d'uscita.

La prenotazione avviene in una transazione su quattro ambiti in ordine fisso (globale, codice d'accesso, sessione, esecuzione) con un `UPDATE` condizionale. Se anche un solo ambito supererebbe il limite, si annulla tutto e l'esecuzione si ferma con `budget_exceeded`. Una prova con 10 richieste simultanee ha mostrato che il blocco di riga impedisce di superare il limite.

Dopo la risposta, la prenotazione viene **saldata** con il costo calcolato dai token reali e registrata nel ledger. Se il processo termina prima del saldo, la prenotazione scade dopo 5 minuti e viene addebitata per intero: è la scelta prudente.

## 5.9 Idempotenza e recupero

- **Doppio invio dello stesso messaggio** (doppio clic, rete instabile): ogni invio porta un `client_request_id` generato dal browser e la base dati impone che sia unico per sessione. Il secondo invio restituisce la stessa esecuzione.
- **Un solo esecutore per esecuzione:** un *lease* con scadenza, acquisito con un `UPDATE` condizionale e rinnovato a ogni iterazione.
- **Processo terminato a metà:** il lease scade e l'esecuzione viene segnata `interrupted`. Il pulsante "Riprendi" la fa ripartire dal trascritto:
  - un tool di lettura viene rieseguito;
  - un tool di scrittura viene richiamato con lo stesso token, e il server restituisce l'esito salvato se la scrittura era già avvenuta.

## 5.10 Interfacce

- **Web.** L'assistente AI è nel gestionale: conversazioni, scelta del modello, linea temporale dei passi in tempo reale, token, costo stimato, durata e finestra di conferma.
- **Riga di comando.** `npm run agent -- --provider ollama --model qwen3.5:4b` usa lo stesso harness. Le conferme si danno nel terminale (`s` per approvare).
- **Test Center.** Esegue gli scenari con lo stesso harness in una sessione isolata (capitolo 7).
