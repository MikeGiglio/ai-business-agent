# Guida 07 — L'interfaccia web e come parla con l'agente

> File da aprire: `src/app/(app)/` (pagine), `src/components/` (componenti), `src/components/agent/` (assistente).

## 1. Tre strade, tre regole

| Cosa fa l'interfaccia | Come lo fa | Perché |
|---|---|---|
| **Legge** dati (elenchi, Panoramica) | Pagine *Server Component* che chiamano i Business Services con la sessione del cookie | Nessuna API in più da proteggere; i dati non passano dal browser più del necessario |
| **Scrive** a mano (nuovo ordine, annullamento, rettifica) | *Server Actions*: prima l'**anteprima del server**, poi la conferma, poi la transazione e l'audit | Stessa regola dell'agente: nessuna scrittura senza anteprima e conferma |
| **Usa l'assistente** | Solo le API della FASE 08 (`/api/agent/runs`, `/api/confirmations/:id`) con streaming SSE | L'interfaccia non ha scorciatoie: vede e fa solo ciò che l'agente vede e fa |

Le Server Actions di Next controllano da sole che la richiesta arrivi dalla stessa origine (protezione CSRF). La sessione viene sempre dal cookie, mai da un id inviato dal browser.

## 2. Il percorso di una richiesta all'assistente

1. Scrivi la domanda. Il browser genera un `clientRequestId` e invia `POST /api/agent/runs` chiedendo `text/event-stream`.
2. Il componente `AssistantWorkspace` legge lo stream evento per evento (`src/lib/agent-client.ts`):
   - `step`: aggiorna la **timeline** (`run-timeline.tsx`). Il passo "avviato" e quello "completato" hanno la stessa chiave e vengono uniti;
   - `confirmation_required`: apre la **finestra di conferma** (`confirmation-dialog.tsx`);
   - `outcome`: il run è finito o in attesa; la conversazione viene ricaricata dal server.
3. Nella finestra di conferma vedi lo **scontrino** (`preview-receipt.tsx`): l'anteprima calcolata dal server, con la giacenza prima e dopo e il conto alla rovescia della scadenza.
4. Approva o Rifiuta → `POST /api/confirmations/:id` → il server registra la decisione e fa ripartire il run. Il token di conferma non arriva mai al browser.

## 3. Le scelte di aspetto (in breve)

La direzione visiva non è improvvisata. L'ha assegnata la skill `design-taste-frontend` (stile "framed sheet", seme 829634007):
- una cornice tenue con il lavoro su un "foglio" bianco;
- il colore solo sui dati e sugli stati che chiedono un intervento (da confermare, sotto riordino, esaurito);
- titoli a 22 px, niente "riquadri con icone";
- IBM Plex Mono **solo** per i codici (SKU, ORD-…, CUS-…).

L'ispettore della skill ha misurato le pagine in un browser vero, a 1440, 768 e 390 pixel, sulla build di produzione. Risultato: **0 errori**; 2 avvisi motivati nel report della FASE 09.

## 4. Scoperte reali di questa fase

- **Un bug trovato provando dal vero.** Cambiare l'indirizzo della pagina *durante* un run (con `history.replaceState`) faceva perdere lo stato alla pagina.

  Correzione:
  - l'indirizzo cambia solo a lavoro finito, con una navigazione normale;
  - ogni conversazione ha la sua istanza della pagina (`key`).
- **Il modello sbaglia, il server no.** In una prova il modello ha scritto "45 unità disponibili", ma il valore vero era 40. L'anteprima del server mostrava 40 → 38. È il motivo per cui ciò che l'utente approva viene dal server.
- **I limiti del modello piccolo si vedono anche nell'interfaccia.** In più prove `qwen3.5:4b` ha annunciato un'azione ("Eseguo l'annullamento…") senza farla, oppure ha chiesto conferma in chat. L'interfaccia non nasconde questi comportamenti: restano nella chat e nella timeline.
- **Mermaid in sviluppo.** I diagrammi restavano su "Disegno il diagramma…" con il server di sviluppo, ma funzionano nella build di produzione. I disegni ora sono comunque messi in coda, uno alla volta.

## 5. Domande probabili all'esame

- **"L'interfaccia può scrivere senza passare dall'anteprima?"** → No. Anche le scritture manuali chiedono prima l'anteprima al server (la stessa funzione del tool MCP) e la conferma esplicita.
- **"Come arrivano i passi dell'agente in tempo reale?"** → Con Server-Sent Events sulla risposta della stessa POST. Se la connessione cade, la pagina rilegge i passi salvati in `agent_steps`.
- **"Come avete verificato accessibilità e responsive?"** → Con l'ispettore a tre larghezze e controlli manuali:
  - tastiera (link "Vai al contenuto", focus visibile, grafico navigabile con le frecce);
  - contrasti ≥ 4,5:1 nei token;
  - tema chiaro e scuro.

## 6. Esercizio

1. Avvia il server ed entra con il codice demo:
   ```powershell
   npm run dev
   ```
2. In Magazzino fai una rettifica di +5 su un prodotto: guarda l'anteprima, conferma, poi controlla "Movimenti recenti".
3. Nell'Assistente chiedi «Crea un ordine di 2 MON-0001 per il cliente CUS-00017» e **rifiuta** la conferma. Verifica in Ordini che non è nato nessun ordine nuovo.
