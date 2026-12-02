# 3. Progettazione: diagrammi UML e schema dei dati

I diagrammi sono testo versionato nel repository (Mermaid e PlantUML), ricontrollato sui sorgenti nella FASE 13. Qui ne compaiono **viste di sintesi**; i completi sono in `docs/diagrams/` e nella pagina *Architettura*.

## 3.1 Casi d'uso

![Diagramma dei casi d'uso: attori](img/use-case-attori.png)

*Figura 3.1 — Casi d'uso: attori e casi principali (sorgente `docs/diagrams/use-case.puml`).*

![Diagramma dei casi d'uso: tool MCP](img/use-case-tool.png)

*Figura 3.2 — Casi d'uso dei tool MCP, dettaglio di "Invocare un tool MCP" (stesso sorgente).*

Attori: l'**operatore di back-office** (nella demo, il docente); l'**amministratore**, che lo specializza con impostazioni, limiti, budget e audit; il **modello linguistico**, attore di sistema; il **processo pianificato** di Vercel per la pulizia giornaliera. I 19 casi d'uso corrispondono a pagine, API o tool reali; per la stampa il diagramma è diviso in due figure. Il caso centrale, *Chiedere all'assistente*, include *Invocare un tool MCP*, esteso dai quattro casi di consultazione e dai tre di scrittura; questi, come la gestione manuale di ordini e magazzino, includono *Approvare o rifiutare una scrittura*.

## 3.2 Classi del server MCP

![Diagramma delle classi del server MCP](img/classi-mcp-sintesi.png)

*Figura 3.3 — Classi del server MCP, vista di sintesi. Diagramma completo, con 19 elementi: `docs/diagrams/classi-mcp.mmd`.*

La classe astratta **`NovaDeskTool`** dà a ogni tool nome, descrizione, schemi di ingresso e uscita (Zod, convertiti in JSON Schema 2020-12), effetti sui dati ed esempio d'uso. **`ReadTool`** chiama un Business Service e restituisce i dati. **`WriteTool`** contiene una `WriteOperation`: `buildPreview()` calcola dai dati reali l'anteprima e la sua "impronta", `commit()` scrive in una transazione; `executeWriteTool` applica il protocollo di conferma (paragrafo 4.3).

I 10 tool sono **istanze** delle due classi (sette di lettura, tre di scrittura), raccolte dal `ToolRegistry` e registrate da `server.ts`, che avvolge ogni esecuzione in `safeExecute` per nascondere i dettagli delle eccezioni impreviste. `ConfirmationService` gestisce creazione, decisione e scadenza delle conferme.

## 3.3 Classi dell'harness

![Diagramma delle classi dell'harness](img/classi-harness-sintesi.png)

*Figura 3.4 — Classi dell'harness e dei fornitori dei modelli, vista di sintesi. Diagramma completo, con 22 elementi: `docs/diagrams/classi-harness.mmd`.*

**`AgentHarness`** è la facciata per interfaccia web, riga di comando e Test Center (`startRun`, `resume`, `recover`, `cancel`); **`AgentLoop`** contiene il ciclo (capitolo 5). Lo affiancano `RunStore` (esecuzioni, passi e *lease*: un solo processo alla volta fa avanzare un'esecuzione), `BudgetGuard` (prenota e salda i costi), `CostEstimator`, `ParameterValidator`, `ToolCatalog` e `McpToolGateway`, il client MCP.

L'interfaccia **`ModelProvider`** ha un solo metodo, `generate(request, signal)`, e cinque implementazioni: `AnthropicProvider`, `OpenAICompatibleProvider` (OpenAI e Google Gemini), `OllamaProvider`, `MockProvider` (solo test) e `UnavailableProvider` (chiave mancante). Il `ProviderCircuitBreaker` segnala come degradato per un paio di minuti un fornitore con errori ripetuti.

## 3.4 Sequenza di un ciclo agentico completo

![Diagramma di sequenza del ciclo agentico](img/sequenza-sintesi.png)

*Figura 3.5 — Sequenza dello scenario TS-06, "verifica se abbiamo 5 monitor MON-0001 e crea un ordine per il cliente CUS-00017", vista di sintesi; diagramma completo: `docs/diagrams/sequenza-ciclo.mmd`.*

Il diagramma segue un'esecuzione **reale** (log in `docs/evidence/fase-11/esecuzioni/tornata2/`):

1. `AgentHarness.startRun` crea l'esecuzione; `AgentLoop` legge dal server i **10 tool** (`tools/list`), mai scritti nell'harness.
2. **Iterazione 1.** Il `BudgetGuard` prenota il costo massimo plausibile. Il modello chiede `check_stock({items:[{sku:"MON-0001", quantity:5}]})`; l'harness valida ed esegue via MCP (48 ms): 40 pezzi disponibili.
3. **Iterazione 2.** Il modello propone `create_order`, che l'harness chiama in **modalità anteprima**. Il server calcola righe, prezzi, IVA e giacenza finale (35), crea una conferma che scade in 10 minuti e restituisce `confirmation_required`: l'esecuzione si **sospende**.
4. L'operatore approva. Con `resume` l'harness riscopre i tool (il server è senza stato) e chiama `create_order` in **modalità esecuzione** con il token; il server ricontrolla e scrive in una transazione (80 ms).
5. **Iterazione 3.** Il modello risponde con numero d'ordine, totale e nuova giacenza, senza tool call: l'esecuzione termina `completed`.

## 3.5 Stati di un'esecuzione

![Diagramma degli stati di un'esecuzione](img/stato-run.png)

*Figura 3.6 — Stati di un'esecuzione dell'agente (sorgente `docs/diagrams/stato-run.mmd`).*

Da `running` un'esecuzione passa ad `awaiting_confirmation`, se una scrittura attende l'operatore, o a `interrupted`, **riprendibile**, se il processo termina. Gli stati finali sono `completed`, `stopped` (paragrafo 5.3) e `failed`, **solo** per eccezione imprevista (`internal_error`). L'attesa di conferma è salvata nella base dati e può riprendere da un altro processo.

## 3.6 Schema dei dati

![Schema ER di sintesi](img/er-sintesi.png)

*Figura 3.7 — Schema ER di sintesi: 14 tabelle su 26, solo le colonne chiave. Schema completo: `docs/diagrams/er.mmd`, generato dal codice con `npm run docs:er`.*

Le 26 tabelle formano sei gruppi:
- **identità e configurazione**, permanenti (le sessioni scadono): `users`, `access_codes`, `demo_sessions`, `app_settings`, `ai_models`, `rate_limit_counters`;
- **anagrafiche condivise**, mai cancellate: `categories`, `products`, `customers`;
- **transazioni per sessione**, ripristinabili e cancellate con la sessione: `inventory`, `inventory_movements`, `orders`, `order_items`;
- **agente per sessione**, cancellati con la sessione: `agent_conversations`, `agent_messages`, `agent_runs`, `agent_steps`, `mcp_tool_executions`, `pending_confirmations`;
- **consumi e budget**, **mai cancellati**: `ai_usage_ledger`, `budget_counters`, `budget_reservations`, `ai_cost_reconciliations`;
- **test e audit**, storico conservato: `test_scenarios`, `test_executions`, `audit_logs`.

Tre scelte di progetto:

1. **Isolamento tra sessioni.** Le tabelle di sessione hanno chiavi esterne composte `(session_id, x_id)`: la base dati stessa rifiuta (errore `23503`) collegamenti tra sessioni diverse, anche con un errore nel codice.
2. **Consumi indipendenti.** `ai_usage_ledger` è in sola aggiunta, senza chiavi esterne a cascata: cancellare una sessione non cancella i costi sostenuti.
3. **Versioni delle righe.** Prodotti, giacenze, clienti e ordini hanno una colonna `version` incrementata da un *trigger* e usata nell'impronta dell'anteprima: se un dato cambia prima dell'esecuzione, la conferma decade.
