# Come studiare questo progetto (guida per la discussione)

Questa cartella ti serve per **capire, verificare e spiegare con parole tue** ogni componente. Si arricchisce a ogni fase. Ogni guida ha sempre la stessa struttura:
1. a cosa serve;
2. quali file guardare;
3. il flusso passo per passo;
4. gli snippet chiave spiegati;
5. errori tipici;
6. **domande probabili all'esame**, con una risposta modello;
7. un piccolo esercizio da fare sul computer per verificare di aver capito.

## Percorso consigliato

| Ordine | Guida | Quando sarà pronta |
|---|---|---|
| 1 | Questa pagina + concetti di base (sotto) | FASE 01 ✅ |
| 2 | `01-database.md`: tabelle, FK composte, transazioni, versioni | FASE 03 ✅ |
| 3 | `02-business-services.md`: logica degli ordini e del magazzino | FASE 04 ✅ |
| 4 | `03-server-mcp.md`: come un tool diventa invocabile da un agente | FASE 05 ✅ |
| 5 | `04-harness.md`: **il ciclo agentico riga per riga** (la parte più importante) | FASE 06 ✅ |
| 6 | `05-provider.md`: come si cambia modello senza toccare il ciclo | FASE 07–08 ✅ |
| 7 | `06-conferme-e-sicurezza.md`: human-in-the-loop via API, streaming, protezioni | FASE 08 ✅ |
| 8 | `07-interfaccia.md`: come è costruita l'interfaccia e come parla con l'agente | FASE 09 ✅ |
| 9 | `08-log-e-monitoraggio.md`: i tre registri, il correlationId, costi stimati e reali | FASE 10 ✅ |
| 10 | `09-test.md`: come si leggono gli esiti degli scenari | FASE 11 ✅ |
| 11 | `10-pubblicazione.md`: Vercel, Neon, segreti e indirizzo pubblico | FASE 12 ✅ |

## Concetti di base in 5 minuti

**LLM e tool.** Un modello linguistico da solo produce testo. Se gli descriviamo degli strumenti (nome, descrizione, schema dei parametri), può rispondere: *"voglio chiamare `check_stock` con `{sku: "MON-0001", quantity: 5}"`*. **Non esegue niente**: è il nostro programma a decidere se e come eseguire.

**MCP (Model Context Protocol).** È uno standard aperto per esporre tool e dati agli agenti, come REST lo è per le app. Il nostro **server MCP** (`/api/mcp`) pubblica 10 tool. Il nostro **client MCP** (dentro l'harness) li scopre con `tools/list` e li invoca con `tools/call`. Usiamo la versione del protocollo **2026-07-28**, che è **senza stato**: ogni richiesta HTTP è indipendente, ed è il motivo per cui funziona bene su Vercel.

**Harness.** È lo strato di software attorno al modello che governa il ciclo:
1. manda al modello la domanda e i tool;
2. legge la risposta;
3. se c'è una tool call, la controlla e la esegue via MCP;
4. restituisce il risultato al modello;
5. ripete fino a una **condizione di arresto**.

È qui che stanno affidabilità e sicurezza: limiti, errori, conferme, log, costi.

**Human-in-the-loop.** Prima di qualsiasi scrittura (creare o annullare un ordine, cambiare una giacenza) il sistema mostra un'anteprima calcolata dal server e aspetta il clic dell'utente. Il modello **non può** approvare da solo: il token di approvazione non passa mai da lui.

## Lezioni dalle prove tecniche (FASE 01)

Rileggi `spikes/README.md`. Tre cose da saper spiegare:
1. **Perché fissiamo la versione del protocollo nel client.** Il client v2 parte di default con il protocollo 2025, il nostro server accetta solo il 2026-07-28.
2. **Perché ogni tool ha un involucro che cattura le eccezioni.** Senza, il messaggio d'errore interno arriverebbe al modello e all'utente.
3. **Come `SELECT … FOR UPDATE` evita di vendere due volte l'ultimo pezzo.** La seconda transazione aspetta che la prima finisca e poi vede la giacenza aggiornata a 0.

### Domande probabili

- *"Qual è la differenza tra il modello e l'harness?"* → Il modello propone azioni in forma di tool call; l'harness le valida, chiede conferma per le scritture, le esegue via MCP, registra tutto e decide quando fermarsi.
- *"Perché non avete usato LangChain?"* → Lo vieta la traccia. In più, scrivere il ciclo a mano rende visibile e controllabile ogni passaggio: è proprio l'oggetto del Project Work.

### Esercizio

Avvia lo spike A (istruzioni in `spikes/README.md`). Poi modifica `client.ts` per chiamare `echo_meta` con `text: "x"` e osserva che l'errore di validazione arriva come risultato con `isError: true`, non come eccezione.
