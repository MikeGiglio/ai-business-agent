# 3. Progettazione: diagrammi UML e schema dei dati

Tutti i diagrammi sono scritti come **testo nel repository** (Mermaid e PlantUML) e sono disegnati anche nella pagina *Architettura* dell'applicazione. Tenerli come testo permette di versionarli insieme al codice e di controllarli in revisione.

Nella FASE 13 ogni diagramma è stato **ricontrollato sui sorgenti**:
- classi, metodi e firme sono quelli del codice;
- dove il codice non ha una classe, il diagramma lo dice invece di inventarla.

Il diagramma di sequenza è stato confrontato passo per passo con il log di un'esecuzione reale.

Su una pagina A4 i diagrammi completi delle classi (19 e 22 elementi con attributi e firme), la sequenza con i nomi dei metodi e lo schema ER con tutte le 26 tabelle non sono leggibili. In questo documento sono quindi riportati in una **vista di sintesi**: stesse classi principali, stesse relazioni e stessi passi, con meno dettagli. Le viste di sintesi sono ricavate dai diagrammi completi, che restano la fonte nel repository (`docs/diagrams/`) e si possono ingrandire nella pagina *Architettura* dell'applicazione.

## 3.1 Casi d'uso

![Diagramma dei casi d'uso](img/use-case.png)

*Figura 3.1 — Casi d'uso (sorgente `docs/diagrams/use-case.puml`, esportato in SVG con PlantUML). Immagine ruotata per stare nella pagina.*

Gli attori sono quattro:
- l'**operatore di back-office**, che nella demo è il docente con il codice d'accesso;
- l'**amministratore**, che specializza l'operatore e in più gestisce impostazioni globali, limiti, budget e audit;
- il **modello linguistico**, attore di sistema che partecipa al caso d'uso "Chiedere all'assistente";
- il **processo pianificato** di Vercel, che esegue la pulizia giornaliera.

I 19 casi d'uso corrispondono ciascuno a una pagina, a un'API o a un tool reale. Il caso centrale è *Chiedere all'assistente in linguaggio naturale*, che include *Invocare un tool MCP*:
- i sette casi di consultazione e i tre di scrittura (creare e annullare un ordine, rettificare il magazzino) **estendono** l'invocazione di un tool;
- i tre di scrittura **includono** *Approvare o rifiutare una scrittura (anteprima del server)*. Lo stesso caso è incluso anche nella gestione manuale di ordini e magazzino, perché anche dalle pagine del gestionale le scritture passano da un'anteprima.

## 3.2 Classi del server MCP

![Diagramma delle classi del server MCP](img/classi-mcp-sintesi.png)

*Figura 3.2 — Classi del server MCP, vista di sintesi (`docs/elaborato/diagrammi/classi-mcp-sintesi.mmd`; immagine ruotata). Il diagramma completo, con 19 elementi, attributi e firme, è `docs/diagrams/classi-mcp.mmd` ed è consultabile ingrandito nella pagina Architettura dell'applicazione.*

Il server MCP è costruito attorno alla classe astratta **`NovaDeskTool`**. Ogni tool ha:
- nome, titolo e descrizione per il modello;
- uno **schema di ingresso** e uno **schema di uscita** (Zod, convertiti in JSON Schema 2020-12);
- la descrizione degli **effetti sui dati**;
- un esempio d'uso;
- il tipo di accesso.

Due sottoclassi concrete specializzano il comportamento:
- **`ReadTool`**: esegue un *handler* che chiama un Business Service e restituisce i dati con un breve riepilogo testuale;
- **`WriteTool`**: contiene un'**operazione di scrittura** (`WriteOperation`) con due metodi:
  - `buildPreview()` legge i dati reali e costruisce l'anteprima con la sua "impronta";
  - `commit()` esegue la scrittura dentro una transazione.

  L'esecuzione è delegata a `executeWriteTool`, che implementa il protocollo di conferma (paragrafo 4.3).

I 10 tool sono **istanze** di queste due classi, non sottoclassi: sette `ReadTool` in `tools/read-tools.ts` e tre `WriteTool` in `tools/write-tools.ts`. Il `ToolRegistry` li raccoglie; il modulo `server.ts` li registra presso il server MCP e avvolge ogni esecuzione in `safeExecute`. Così un'eccezione imprevista diventa un errore generico e non fa trapelare dettagli interni.

`ConfirmationService` gestisce il ciclo di vita delle conferme: creazione, decisione, scadenza. I Business Services (`ProductService`, `InventoryService`, `CustomerService`, `OrderService`, `SalesService`) contengono la logica di dominio e sono gli stessi usati dall'interfaccia manuale.

## 3.3 Classi dell'harness

![Diagramma delle classi dell'harness](img/classi-harness-sintesi.png)

*Figura 3.3 — Classi dell'harness e dei fornitori dei modelli, vista di sintesi (`docs/elaborato/diagrammi/classi-harness-sintesi.mmd`). Il diagramma completo, con 22 elementi, è `docs/diagrams/classi-harness.mmd` (pagina Architettura, pulsante «Ingrandisci»).*

- **`AgentHarness`** è la facciata usata dall'interfaccia web, dalla riga di comando e dal Test Center. Metodi principali: `startRun`, `resume` (dopo una decisione dell'utente), `recover` (dopo un'interruzione) e `cancel`.
- **`AgentLoop`** contiene il ciclo vero e proprio, descritto nel capitolo 5.
- **`RunStore`** salva esecuzioni, messaggi e passi, e gestisce il *lease*: un solo processo alla volta può far avanzare un'esecuzione.
- **`BudgetGuard`** prenota e salda il costo delle chiamate al modello.
- **`CostEstimator`** stima token e costi dal listino.
- **`ParameterValidator`** valida i parametri delle tool call con gli schemi pubblicati dal server.
- **`ToolCatalog`** contiene i tool scoperti e distingue lettura e scrittura.
- **`McpToolGateway`** è il client MCP.

L'astrazione dal modello è l'interfaccia **`ModelProvider`**, con un solo metodo `generate(request, signal)`. Le implementazioni sono cinque:
- `AnthropicProvider`;
- `OpenAICompatibleProvider`, usato sia per OpenAI sia per Google Gemini, che offre un'interfaccia compatibile;
- `OllamaProvider` per i modelli locali;
- `MockProvider`, un modello simulato con risposte scritte in anticipo, usato solo nei test automatici;
- `UnavailableProvider`, restituito quando manca la chiave di un fornitore.

Il `ProviderCircuitBreaker` avvolge un fornitore e, dopo errori ripetuti, lo segnala come degradato per un paio di minuti.

## 3.4 Sequenza di un ciclo agentico completo

![Diagramma di sequenza del ciclo agentico](img/sequenza-sintesi.png)

*Figura 3.4 — Sequenza dello scenario TS-06, "verifica se abbiamo 5 monitor MON-0001 e crea un ordine per il cliente CUS-00017" Vista di sintesi con etichette brevi (`docs/elaborato/diagrammi/sequenza-sintesi.mmd`); il diagramma completo, con i nomi dei metodi, è `docs/diagrams/sequenza-ciclo.mmd`.*

Il diagramma segue un'esecuzione **reale** dello scenario TS-06 (log salvato in `docs/evidence/fase-11/esecuzioni/tornata2/`). I passi sono:

1. L'operatore invia la richiesta e `AgentHarness.startRun` crea l'esecuzione.
2. `AgentLoop` chiede al server MCP l'elenco dei tool (`tools/list`): **10 tool**, letti a ogni esecuzione e mai scritti nel codice dell'harness.
3. **Iterazione 1.** Prima della chiamata il `BudgetGuard` prenota il costo massimo plausibile. Il modello risponde con una tool call `check_stock({items:[{sku:"MON-0001", quantity:5}]})`. L'harness la valida, la esegue via MCP (48 ms) e aggiunge il risultato alla conversazione: 40 pezzi disponibili.
4. **Iterazione 2.** Il modello propone `create_order`. L'harness riconosce un tool di scrittura e lo chiama in **modalità anteprima**. Il server calcola righe, prezzi, IVA e giacenza dopo l'ordine (35), crea una conferma in attesa con scadenza a 10 minuti e restituisce `confirmation_required`. L'esecuzione si **sospende**.
5. L'operatore vede l'anteprima del server e approva (`POST /api/confirmations/:id`). L'harness riprende con `resume`, riscopre i tool perché il server è senza stato e chiama `create_order` in **modalità esecuzione** con il token di conferma. Il server ricontrolla tutto e scrive in una transazione (80 ms).
6. **Iterazione 3.** Il modello riceve l'esito e scrive la risposta finale con numero d'ordine, totale e nuova giacenza. Nessuna tool call: l'esecuzione termina con `completed`.

Nell'esecuzione registrata le tre chiamate al modello sono durate 1,7 s, 2,1 s e 2,4 s; l'esecuzione completa ha consumato 9.098 token d'ingresso e 350 d'uscita.

## 3.5 Stati di un'esecuzione

![Diagramma degli stati di un'esecuzione](img/stato-run.png)

*Figura 3.5 — Stati di un'esecuzione dell'agente (sorgente `docs/diagrams/stato-run.mmd`).*

Un'esecuzione nasce `running`:
- può passare ad `awaiting_confirmation` quando una scrittura attende l'operatore;
- può passare a `interrupted` se il processo che la eseguiva termina, per esempio per il limite di tempo di una funzione serverless. È uno stato **riprendibile**.

Gli stati finali sono tre:
- `completed`;
- `stopped`, con uno dei motivi del paragrafo 5.3;
- `failed`, che nasce **solo** da un'eccezione imprevista (`internal_error`).

La sospensione per conferma non è un arresto, ma una pausa salvata nella base dati: l'esecuzione può riprendere anche da un altro processo.

## 3.6 Schema dei dati

![Schema ER di sintesi](img/er-sintesi.png)

*Figura 3.6 — Schema ER di sintesi: 14 tabelle su 26, solo le colonne chiave (sorgente `docs/elaborato/diagrammi/er-sintesi.mmd`). Lo schema completo, con tutte le colonne, è `docs/diagrams/er.mmd`, generato dallo schema del codice con `npm run docs:er`.*

Le 26 tabelle si dividono in gruppi:

| Gruppo | Tabelle | Ciclo di vita |
|---|---|---|
| Identità e configurazione | `users`, `access_codes`, `demo_sessions`, `app_settings`, `ai_models`, `rate_limit_counters` | permanenti (le sessioni scadono) |
| Anagrafiche condivise | `categories`, `products`, `customers` | dati iniziali, mai cancellati |
| Dati transazionali **per sessione** | `inventory`, `inventory_movements`, `orders`, `order_items` | ripristinabili, cancellati con la sessione |
| Agente **per sessione** | `agent_conversations`, `agent_messages`, `agent_runs`, `agent_steps`, `mcp_tool_executions`, `pending_confirmations` | cancellati con la sessione |
| Consumi e budget | `ai_usage_ledger`, `budget_counters`, `budget_reservations`, `ai_cost_reconciliations` | **mai cancellati** da ripristino o scadenza |
| Test e audit | `test_scenarios`, `test_executions`, `audit_logs` | storico conservato |

Tre scelte di progetto meritano attenzione:

1. **Isolamento tra sessioni con chiavi esterne composte.** Ogni tabella di sessione ha `session_id` e si collega alle altre con chiavi esterne del tipo `(session_id, x_id)`. È la base dati stessa a rifiutare, con l'errore `23503`, un ordine della sessione A collegato a una conferma della sessione B, anche in presenza di un errore nel codice. Così ogni docente o studente che entra con il codice demo lavora su una copia propria dei dati.
2. **Storico dei consumi indipendente.** `ai_usage_ledger` è un registro in sola aggiunta, senza chiavi esterne a cascata verso sessioni ed esecuzioni. Cancellare o ripristinare una sessione non cancella i costi già sostenuti.
3. **Versioni delle righe.** Prodotti, giacenze, clienti e ordini hanno una colonna `version` incrementata da un *trigger* a ogni modifica. L'impronta dell'anteprima di una scrittura usa queste versioni: se un dato cambia tra l'anteprima e l'esecuzione, anche per una modifica manuale fatta da un'altra schermata, la conferma non è più valida.
