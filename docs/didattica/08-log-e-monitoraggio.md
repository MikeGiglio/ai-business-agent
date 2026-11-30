# Guida 08 — Log e monitoraggio

> Requisito H4 della traccia (**log strutturato di ogni passo**) e requisito R25 (log ed evidenze). File da aprire: `src/server/logs/log-service.ts` e `src/app/(app)/log-agente/`.

## 1. Tre registri, un filo che li lega

| Registro | Chi lo scrive | Cosa contiene | Si cancella? |
|---|---|---|---|
| `agent_steps` | L'**harness** | Ogni passo del ciclo: richiesta e risposta del modello, tool call, validazione, conferma, arresto | Con la sessione |
| `mcp_tool_executions` | Il **server MCP** | Ogni chiamata ricevuta: tool, argomenti, esito, durata. Anche quelle di client esterni | Con la sessione |
| `ai_usage_ledger` | Il **BudgetGuard** | Ogni chiamata al modello: token, costo stimato, latenza, esito | **Mai** (correzione C01) |

Il filo è il **correlationId** `<run_id>:<passo>`. L'harness lo manda nel `_meta` della chiamata MCP e il server lo salva. Così, dal dettaglio di un'esecuzione, si vede quale passo dell'harness ha generato quale chiamata MCP.

A parte c'è `audit_logs`, che non riguarda il singolo run: chi ha fatto cosa (accessi, impostazioni, scritture manuali). È in sola aggiunta: il database rifiuta modifiche e cancellazioni. Fa eccezione la pulizia delle righe oltre i 90 giorni, che il cron esegue con un'autorizzazione valida solo dentro la propria transazione.

## 2. Cosa si vede nella sezione "Log dell'agente"

1. **Esecuzioni:** un run per riga, con esito e regola d'arresto (le 13 condizioni), modello, versione del prompt, token, costo e durata. Si filtra per esito e modello e si cerca nel testo.
2. **Dettaglio di un'esecuzione:**
   - la timeline dei passi, più i dati tecnici in JSON;
   - le chiamate MCP con il loro esito;
   - le chiamate al modello dal ledger;
   - le conferme;
   - i limiti applicati (copiati nel run all'avvio).
3. **Esporta JSON:** un documento autodescritto (`ai-business-agent/run-export@1`) per le evidenze dell'elaborato. Lo stesso si ottiene da riga di comando:
   ```powershell
   npm run logs:export -- --latest 5 --out docs/evidence/fase-10
   ```
4. **Chiamate MCP:** il registro del server, filtrabile per esito e per strumento.
5. **Consumi AI:**
   - token e costi stimati della sessione;
   - per l'amministratore, anche il totale del mese di tutta l'app e il confronto **stimato/reale**.
6. **Stato del sistema:** database, server MCP (chiamato davvero via HTTP) e modelli, controllati a ogni apertura.
7. **Audit:** solo per l'amministratore.

## 3. Costo stimato e costo reale

- **Stimato:** token restituiti dal fornitore × listino in `ai_models`. Lo calcola l'app a ogni chiamata.
- **Reale:** quello fatturato, letto sulla console del fornitore. L'amministratore lo registra in `ai_cost_reconciliations` e la pagina mostra la differenza.

Nell'elaborato si confrontano i due valori (requisito D7).

## 4. Cosa non finisce nei log mostrati

- **Token di conferma, chiavi e cookie: mai.** Il logger li oscura per nome del campo.
- **Messaggi d'errore grezzi dei fornitori:** nel database restano, verso il browser e nelle esportazioni si mostrano solo i codici (revisione di sicurezza della FASE 08).
- **Blocchi "opachi" del fornitore** (ragionamento firmato): esclusi dall'esportazione.

## 5. Scoperte reali di questa fase

- **Un difetto del logger.** La regola che oscura i campi sensibili cercava "token" e quindi nascondeva anche i **conteggi** (`inputTokens`). Correzione: si oscura "token" al singolare (un segreto), non "tokens" al plurale (un numero). C'è un test dedicato.
- **La pulizia dell'audit a 90 giorni mancava**, anche se il database era già pronto a consentirla. Ora la fa il cron. Il test verifica che senza il job nessuno possa cancellare, e che l'autorizzazione non valga oltre la transazione del job.
- **Anonimizzazione vista dal vero.** Eliminando un utente di prova, le sue righe di audit sono rimaste con `actor_user_id` vuoto, come previsto dalla migrazione 0003.
- **Un'ambiguità di un tool, emersa da una risposta reale.** Alla domanda "Quali prodotti sono sotto il punto di riordino?" il modello ha usato `check_stock` con il filtro `low_stock` e ha elencato 3 prodotti. Quel filtro però esclude quelli **esauriti**, che sono anch'essi sotto la soglia. La risposta è corretta rispetto al tool, ma incompleta rispetto alla domanda. Da discutere con i test della FASE 11.

## 6. Domande probabili all'esame

- **"Come dimostrate cosa ha fatto l'agente in una certa richiesta?"** → Con il dettaglio dell'esecuzione o il suo export JSON: ogni passo, ogni chiamata MCP (con lo stesso correlationId) e ogni chiamata al modello con token e costo.
- **"Se cancellate le sessioni demo, perdete i dati di costo?"** → No. Il ledger non ha chiavi esterne a cascata verso sessioni e run, quindi resta (C01). La vista "Intera applicazione" include anche le sessioni già cancellate.
- **"Come sapete che il costo stimato è giusto?"** → Non lo si sa a priori: lo si confronta con il costo reale della console, registrato a fine mese.

## 7. Esercizio

1. Fai una domanda all'assistente, poi apri **Log dell'agente → Esecuzioni** e il dettaglio di quel run.
2. Trova nella tabella "Chiamate MCP" lo stesso tool che vedi nella timeline e controlla che l'ora coincida.
3. Premi **Esporta JSON** e cerca nel file la sezione `usage`: i token devono coincidere con quelli della pagina.
