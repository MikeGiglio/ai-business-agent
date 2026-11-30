# Guida 04 — L'Agent Harness (il cuore del Project Work)

> È la parte che la traccia chiede di **scrivere a mano** e di **analizzare nell'elaborato** (snippet obbligatorio). Studiala con il codice aperto accanto: `src/server/harness/agent-loop.ts`.

## 1. Che cos'è, in una frase

L'harness è il programma che **governa** il modello linguistico:
- gli dà la domanda e l'elenco dei tool;
- legge cosa propone;
- **decide** se e come eseguire;
- registra tutto;
- si ferma quando una regola esplicita lo dice.

## 2. Le classi (diagramma delle classi richiesto dalla traccia)

| Classe | Ruolo | File |
|---|---|---|
| `AgentHarness` | Facciata: `startRun`, `resume`, `recover`, `cancel`, `describe`, `maintenance` | `agent-harness.ts` |
| `AgentLoop` | **Il ciclo** | `agent-loop.ts` |
| `RunStore` | Persistenza: run, trascritto, passi (log), lease | `run-store.ts` |
| `BudgetGuard` | Prenotazione atomica del budget + ledger dei consumi | `budget-guard.ts` |
| `CostEstimator` | Token e costi stimati (anche a scaglioni) | `cost-estimator.ts` |
| `ToolCatalog` | Tool scoperti via MCP, lettura/scrittura | `tool-catalog.ts` |
| `ParameterValidator` | Validazione Ajv contro gli schemi del server | `parameter-validator.ts` |
| `McpToolGateway` | Client MCP (l'unico accesso ai dati) | `../mcp-client/` |
| `ModelProvider` (interfaccia) | Astrazione del modello: `MockProvider` (FASE 06), Anthropic/OpenAI/Gemini/Ollama (FASE 07) | `../providers/` |
| `RunEventSink` | Eventi verso UI e CLI | `events.ts` |

## 3. Il ciclo, passo per passo (`AgentLoop.drive`)

```
drive(lc):
  [2] catalog = discover() via MCP           → se fallisce: stop "tools_unavailable"
  ripeti per sempre:
     trascritto = leggi i messaggi dal DB
     [5] c'è una tool call senza risultato nell'ultimo messaggio dell'assistente?
         sì → resolvePendingToolCalls(...)   → può: continuare, SOSPENDERE (conferma), FERMARSI
              poi ricomincia il giro
     [13] controlli prima di spendere: iterazioni, tempo, token
     [3]  prenota il budget (C02) → se non c'è capienza: stop "budget_exceeded" (il modello NON viene chiamato)
          chiama il modello (con retry solo per errori ritentabili)
          salda il budget, scrivi il ledger, aggiorna token e costo
     [4]  nessuna tool call nella risposta? → stop "completed" (o "output_truncated") [14]
          altrimenti torna in cima: la tool call ora è "in sospeso" e verrà risolta
```

**Idea chiave:** il ciclo **non si ricorda nulla in memoria**. A ogni giro rilegge il trascritto dal database e capisce da solo a che punto è. Per questo **lo stesso codice** gestisce:
1. il flusso normale;
2. la ripresa dopo che l'utente ha approvato o rifiutato;
3. il **recupero dopo un crash** della funzione serverless (C05).

## 4. Come si risolve una tool call (`resolvePendingToolCalls`)

1. **Una alla volta (ADR-010).** Se il modello ne chiede due, la seconda riceve `ONE_TOOL_PER_TURN`.
2. **Esiste?** Altrimenti → `TOOL_NOT_FOUND`, con l'elenco dei tool veri.
3. **[6] Parametri validi?** Si usa Ajv sullo schema pubblicato dal server. Se non lo sono → `VALIDATION_ERROR` con i dettagli, **senza chiamare MCP**.
4. **Ciclo infinito?** Stessa chiamata con stessi argomenti oltre il limite → stop `loop_detected`.
5. **[7] Lettura o scrittura?**
   - **Lettura** → [9] `gateway.call(...)` → [10] passo registrato → [11] risultato nel trascritto.
   - **Scrittura** → [8] `resolveWriteCall`:
     - nessuna conferma ancora → chiamata in **anteprima** → il server crea la conferma → il run va in **`awaiting_confirmation`** e la richiesta HTTP **finisce**. Nessun processo resta in attesa: si rispetta il limite di 300 s di Vercel;
     - conferma `pending` → resta sospeso;
     - `approved` → esecuzione con il token **ricalcolato dall'harness** (il modello non lo vede mai);
     - `rejected` / `expired` / `invalidated` → il modello riceve `USER_REJECTED` / `CONFIRMATION_EXPIRED` / `CONFIRMATION_STALE`, **nessuna scrittura**.
6. **Errori consecutivi:** dopo 3 guasti di fila → stop `consecutive_tool_errors`. Un rifiuto dell'utente o un "prodotto non trovato" **non** contano come guasti.

## 5. Le 13 condizioni di arresto e dove sono nel codice

| Motivo | Dove | Test |
|---|---|---|
| `completed` | `drive` (risposta senza tool) | "risposta senza tool" |
| `max_iterations` | `checkStopBeforeModel` | "max_iterations (TS-14)" |
| `run_timeout` | `checkStopBeforeModel` / timeout del modello | "run_timeout" |
| `budget_exceeded` | `callModel` (prenotazione rifiutata) | "budget_exceeded" |
| `token_limit` | `checkStopBeforeModel` | "token_limit" |
| `consecutive_tool_errors` | `afterResult` | "consecutive_tool_errors" |
| `loop_detected` | `resolvePendingToolCalls` | "loop_detected" |
| `tools_unavailable` | `drive` (discovery fallita) | "server MCP irraggiungibile" |
| `provider_error` | `callModel` | "provider_error…" |
| `output_truncated` | `drive` | "output_truncated" |
| `confirmation_expired` | `AgentHarness.maintenance` | "conferma scaduta senza risposta" |
| `cancelled_by_user` | `AgentHarness.cancel` | "annullamento durante l'attesa" |
| `internal_error` | `AgentHarness.execute` (catch) | — |

## 6. Il log strutturato (requisito H4)

Ogni passo è una riga in `agent_steps` con:
- una **chiave univoca** (es. `it3:model`, `it3:tool:<id>`, `it3:tool:<id>:result`);
- tipo, stato (`started → completed/failed`), durata e dati (richiesta al modello, risposta, tool, parametri, risultato, token, costo).

Quando un passo si completa, i suoi dati vengono **uniti** a quelli già salvati (merge JSONB): la richiesta non si perde. La chiave univoca rende idempotente la registrazione: se dopo un crash si registra di nuovo lo stesso passo, non nasce un duplicato.

## 7. Errore reale trovato in questa fase

Nella prima versione richiesta e risposta del modello usavano **la stessa chiave di passo**, e la risposta sovrascriveva la richiesta nel log. L'ha scoperto un test automatico ("tool di lettura… il ciclo prosegue"). Correzione:
- la risposta è un passo separato (`…:response`, `…:result`);
- il passo di richiesta passa a `completed` unendo i dati.

## 8. Domande probabili all'esame

- **"Dove avete implementato il ciclo e perché senza framework?"** → In `agent-loop.ts`, metodo `drive`. I framework lo vietano per traccia; scriverlo a mano rende visibile ogni controllo (validazione, conferma, budget, arresto).
- **"Cosa succede mentre l'utente decide se confermare?"** → Niente: il run è salvato in `awaiting_confirmation`, nessun processo è attivo e il modello non viene richiamato. Il clic su "Approva" avvia una nuova richiesta che riprende dal trascritto.
- **"E se la funzione serverless muore a metà?"** → Il lease scade, il run diventa `interrupted` e `recover` riparte dal trascritto. Se una scrittura era già avvenuta, il server restituisce l'esito salvato: **nessun ordine duplicato** (test "crash dopo la scrittura…").
- **"Come fate a cambiare modello?"** → L'harness usa solo l'interfaccia `ModelProvider`. Il modello si sceglie nel catalogo `ai_models`, senza toccare il ciclo.
- **"Il modello può superare il budget con richieste in parallelo?"** → No: la prenotazione avviene con un `UPDATE` condizionale in transazione su tutti gli ambiti (test e spike E).

## 9. Esercizio

1. Avvia il server di sviluppo:
   ```powershell
   npm run dev
   ```
2. In un altro terminale lancia la CLI con le risposte simulate:
   ```powershell
   npm run agent -- --provider mock --script tests/fixtures/mock-scripts/ts06.json
   ```
3. Scrivi una richiesta qualsiasi. Alla domanda di conferma rispondi **N**: verifica nel log che il modello riceve `USER_REJECTED` e che il magazzino non cambia.
4. Confronta con `docs/evidence/fase-06/cli-ts06-mock.txt`, dove la risposta è **s**.
