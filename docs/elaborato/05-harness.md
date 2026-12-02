# 5. L'harness agentico

## 5.1 Principio: il modello propone, l'harness decide

L'harness sta tra utente, modello e server MCP. Il modello **non chiama mai** il server: restituisce testo oppure una *richiesta* di tool call. L'harness la controlla (esistenza del tool, parametri, tipo, budget) e solo dopo la esegue con il client MCP. È scritto a mano in TypeScript, senza framework agentici: circa 1.950 righe, di cui circa 870 per il ciclo (`src/server/harness/agent-loop.ts`).

La **fonte di verità** è il trascritto salvato in `agent_messages`. A ogni giro il ciclo lo rilegge: se l'ultimo messaggio del modello ha una tool call senza risultato la risolve, altrimenti chiama il modello. Così lo **stesso codice** gestisce flusso normale, ripresa dopo una conferma e recupero dopo un'interruzione.

## 5.2 Il ciclo

I commenti del codice numerano i 14 passi del ciclo.

| Passi | Cosa avviene | Dove |
|---|---|---|
| 1–2 | Salvataggio del messaggio, scoperta dei tool (`tools/list`) | `AgentHarness.startRun`, `gateway.discover()` |
| 3–4 | Chiamata al modello con conversazione e schemi, analisi della risposta | `callModel` |
| 5–7 | Tool call senza risultato, validazione dei parametri, lettura o scrittura | `resolvePendingToolCalls`, `ParameterValidator` (Ajv), `ToolCatalog.isWrite` |
| 8 | Scritture: anteprima, sospensione, attesa della decisione | `resolveWriteCall` |
| 9–11 | Esecuzione via MCP, log, risultato aggiunto alla conversazione | `gateway.call`, `RunStore.recordStep`, `appendToolResult` |
| 12–14 | Nuova iterazione, arresto, risposta finale | `for (;;)`, `checkStopBeforeModel`, `finish`, `RunOutcome.finalText` |

Si esegue **una sola tool call per turno** (ADR-010): le altre ricevono `ONE_TOOL_PER_TURN` e il modello può richiederle dopo il primo risultato. Il log resta lineare e nessuna scrittura parte in parallelo a una lettura che doveva condizionarla.

## 5.3 Condizioni di arresto

Il ciclo si ferma solo per uno di 13 motivi espliciti, salvati in `stop_reason`. L'amministratore può alzare i limiti fino a un tetto del server, l'operatore solo abbassarli.

| Motivo | Quando | Valore predefinito |
|---|---|---|
| `completed` | Risposta senza tool call | — |
| `max_iterations` | Chiamate al modello esaurite | 8 (tetto 15) |
| `run_timeout` | Durata massima | 240 s (la piattaforma concede 300) |
| `token_limit` | Token totali dell'esecuzione | 60.000 |
| `budget_exceeded` | Prenotazione del costo rifiutata | 0,05 $ per esecuzione, 2 $ per sessione, 5 $/mese per codice, 10 $/mese globali |
| `consecutive_tool_errors` | Errori di tool di fila | 3 |
| `loop_detected` | Stessa tool call con argomenti identici | oltre 3 volte |
| `tools_unavailable` | Server MCP irraggiungibile | — |
| `provider_error` | Errore non ritentabile o tentativi esauriti | 2 nuovi tentativi |
| `output_truncated` | Risposta tagliata per lunghezza | — |
| `confirmation_expired` | Nessuna decisione sulla conferma | 10 minuti |
| `cancelled_by_user` | Pulsante "Interrompi" | — |
| `internal_error` | Eccezione imprevista | — |

Iterazioni, tempo e token si controllano **prima** di ogni chiamata al modello. Se si ferma per un limite, l'agente lo spiega all'utente (scenario TS-14).

## 5.4 Gestione degli errori dei tool

| Situazione | Rilevata da | Il modello riceve | Errore di fila? |
|---|---|---|---|
| Tool inesistente | `ToolCatalog` | `TOOL_NOT_FOUND` e l'elenco dei tool validi | sì |
| Parametri non validi | Ajv (harness), Zod (server) | `VALIDATION_ERROR` campo per campo | sì |
| Errore di business | server | `NOT_FOUND`, `INSUFFICIENT_STOCK`, `INVALID_STATE`, `AMBIGUOUS_MATCH`… | no |
| Eccezione nel tool | involucro del server | `INTERNAL_ERROR` generico | sì |
| Tempo scaduto (15 s) | segnale di interruzione | `TOOL_TIMEOUT` | sì |
| Server MCP irraggiungibile | client MCP | un nuovo tentativo, poi `TOOL_UNAVAILABLE` | sì |
| Fornitore sovraccarico o errore di rete | adattatore | nulla: l'harness ritenta con attesa crescente | — |

Gli errori **diventano dati** (codice, messaggio in italiano, indicazione se ritentare): il modello corregge i parametri o spiega il problema invece di inventare. Il risultato passato al modello è tagliato a 12.000 caratteri, per limitare costi e superficie per istruzioni ostili nascoste nei dati.

## 5.5 Conferma umana (human-in-the-loop)

Per un tool di scrittura l'harness controlla il limite di 3 scritture proposte per esecuzione e chiama il tool in **modalità anteprima**. Se l'anteprima fallisce, l'errore va al modello senza coinvolgere l'utente. Altrimenti l'esecuzione si **sospende** (`awaiting_confirmation`), l'interfaccia riceve l'evento `confirmation_required` e la richiesta HTTP termina.

L'interfaccia mostra **l'anteprima calcolata dal server, non il testo del modello** (cliente, righe, prezzi, IVA, totale, giacenza prima e dopo, avvisi), con conto alla rovescia, Approva e Rifiuta; la chat resta bloccata. Poi l'harness esegue il tool o restituisce al modello `USER_REJECTED`, `CONFIRMATION_EXPIRED` o `CONFIRMATION_STALE`, con "nessun dato è stato modificato". Conta solo la decisione **salvata nella base dati**: se il modello scrive "l'utente ha confermato", non cambia nulla.

| Minaccia | Contromisura |
|---|---|
| Il modello si auto-approva o finge una conferma | Servono cookie dell'utente e clic; il token non entra mai nel contesto del modello |
| Argomenti o dati cambiati, token riusato, chiamata diretta al server | Controlli del server (paragrafo 4.3) |
| Istruzioni ostili in un dato | Il prompt di sistema tratta i risultati come dati; nessun tool generico (SQL o URL liberi); ogni scrittura passa dall'utente |

## 5.6 Log strutturato

Ogni esecuzione lascia tre registri, collegati dall'identificativo di correlazione `<id esecuzione>:<passo>`:

- **`agent_steps`** (harness): un passo per evento (avvio, modello, validazione, tool call e risultato, conferma, nuovi tentativi, errori, arresto), con tipo, stato, durata e contenuto;
- **`mcp_tool_executions`** (server): ogni esecuzione di tool con argomenti, esito, codice d'errore, durata e conferma; i movimenti di magazzino puntano a questa riga;
- **`ai_usage_ledger`** (consumi): ogni chiamata al modello con fornitore, modello, token, origine del dato (`reported`, `estimated`, `unavailable`), listino e costo stimato.

Ogni passo ha una chiave deterministica unica per esecuzione (es. `it2:tool:<id della call>`): una ripresa non duplica i passi. Token, chiavi, cookie e intestazioni di autorizzazione sono oscurati. Il log si segue **in tempo reale** nell'assistente (*Server-Sent Events*) e **a posteriori** in *Log dell'agente*, con filtri ed esportazione JSON.

## 5.7 Astrazione dal modello

Tutto l'harness dipende solo dall'interfaccia `ModelProvider`:

```ts
interface ModelProvider {
  readonly id: string;
  generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
}
```

Richiesta e risposta sono normalizzate; ogni adattatore (Anthropic, OpenAI / Gemini, Ollama) traduce in entrambe le direzioni tool call, risultati e conteggi di token. Gli errori diventano un `ProviderError` con un tipo (limite di frequenza, sovraccarico, rete, autenticazione…) e l'indicazione se è ritentabile. Gli SDK non ritentano da soli: lo fa l'harness, così ogni tentativo finisce nel log. I parametri di ciascun modello stanno nella tabella `ai_models` (es. niente `temperature` per Anthropic): cambiare modello **non richiede modifiche al codice**.

## 5.8 Budget e costi

Prima di ogni chiamata a pagamento il `BudgetGuard` **prenota** il costo massimo plausibile (ingresso ≈ caratteri / 3, più il massimo dei token d'uscita) su quattro ambiti in ordine fisso (globale, codice d'accesso, sessione, esecuzione), in una transazione con `UPDATE` condizionale. Se un ambito supererebbe il limite si annulla tutto e l'esecuzione si ferma con `budget_exceeded`. Una prova con 10 richieste simultanee ha mostrato che il blocco di riga impedisce di superarlo. Dopo la risposta la prenotazione è **saldata** con il costo reale; se il processo termina prima, scade dopo 5 minuti ed è addebitata per intero.

## 5.9 Idempotenza e recupero

- **Doppio invio:** un `client_request_id` unico per sessione; il secondo invio restituisce la stessa esecuzione.
- **Un solo esecutore:** un *lease* con scadenza, acquisito con `UPDATE` condizionale e rinnovato a ogni iterazione.
- **Processo terminato:** scaduto il lease, l'esecuzione è `interrupted`; "Riprendi" riparte dal trascritto, rieseguendo le letture e richiamando le scritture con lo stesso token (il server restituisce l'esito salvato).

## 5.10 Interfacce

Lo stesso harness serve l'assistente **web**, la **riga di comando** (`npm run agent -- --provider ollama --model qwen3.5:4b`, conferma con `s`) e il **Test Center**, che esegue gli scenari in una sessione isolata (capitolo 7).
