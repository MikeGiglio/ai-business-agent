# Guida 09 — Come si leggono gli esiti degli scenari

> Requisiti R23–R28 della traccia: almeno 10 scenari, anomalie, log e screenshot, errori dell'agente, costi, benefici. File da aprire: `src/server/testing/scenarios.ts` e `src/server/testing/scenario-runner.ts`.

## 1. Quattro livelli di test, quattro domande diverse

| Livello | Strumento | Domanda a cui risponde | Modello |
|---|---|---|---|
| Unitari | Vitest | «Questa funzione fa il suo lavoro?» | nessuno |
| Integrazione | Vitest + PostgreSQL reale + server MCP | «Il sistema rispetta le regole?» (conferme, budget, isolamento, idempotenza) | simulato, dichiarato |
| **Scenari** | Test Center | «Con **questo** modello, l'agente fa la cosa giusta?» | **reale** |
| End-to-end | Playwright + Chrome | «L'interfaccia funziona per una persona?» | nessuno |

I test con il modello simulato dimostrano che il **codice** è corretto; solo gli scenari con un modello vero dicono come si comporta un **agente**. Per questo le evidenze dell'elaborato vengono dagli scenari (correzione C09).

## 2. Come è fatto uno scenario

Ogni scenario (`scenarios.ts`) ha:
- **richiesta** in linguaggio naturale, come la scriverebbe un utente;
- **condizioni iniziali** (es. MON-0001 = 40);
- **politica di conferma**: il Test Center fa la parte dell'utente e approva, rifiuta, non decide oppure approva dopo la scadenza;
- **asserzioni oggettive**: tool invocati e con quali argomenti, dati prima e dopo, motivo di arresto, nessuna scrittura non autorizzata.

Il testo della risposta si controlla solo per fatti verificabili (es. "40" pezzi, il totale di un ordine), perché un modello non risponde mai due volte con le stesse parole.

## 3. Cosa succede quando premi «Esegui»

1. Si crea una **sandbox** nuova con i dati iniziali: uno scenario non può influenzarne un altro né toccare i tuoi dati.
2. Si fotografano i dati (ordini, movimenti, giacenze, stato di alcuni ordini).
3. Parte il **vero** harness, con il modello scelto e il server MCP via HTTP: lo stesso percorso della chat.
4. Se arriva una conferma, decide la politica dello scenario.
5. Verifiche senza modello quando servono. Esempi:
   - TS-15 chiama `cancel_order` direttamente senza token;
   - TS-09 riusa il token di conferma.
6. Nuova fotografia dei dati e valutazione delle asserzioni.
7. Si salvano l'esito e una **copia del log** (`test_executions`), che sopravvive alla cancellazione della sandbox.

**Guasto simulato (TS-13).** Il token MCP firmato dal server può contenere l'elenco dei tool da far fallire. Il server lo rispetta **solo** nelle sandbox di test: in una sessione normale lo ignora, e c'è un test che lo verifica.

## 4. Come leggere un esito

- **Superato:** tutte le asserzioni vere.
- **Fallito:** almeno un'asserzione falsa. Il dettaglio dice quale e perché (es. "il numero 40 non compare nella risposta").
- **Errore:** l'esecuzione non è arrivata in fondo (es. modello non raggiungibile).

Un fallimento **non si corregge a mano**: si riporta e si analizza. Spesso dice qualcosa sul modello (un 4B rispetta poco le regole del prompt) o sulla definizione di un tool (vedi il filtro `low_stock` nella guida 08).

## 5. Ripetere per misurare

Un modello non è deterministico: lo stesso scenario può passare una volta e fallire la successiva. Per questo gli scenari si eseguono **più volte**:
```powershell
npm run scenarios -- --provider ollama --model qwen3.5:4b --repeat 3
```
Lo script salva un JSON per esecuzione e una tabella riassuntiva **generata dai dati** in `docs/evidence/fase-11/`.

## 6. Domande probabili all'esame

- **"Come fate a dire che un test è superato se il modello risponde in modo diverso ogni volta?"** → Le asserzioni guardano fatti oggettivi: quali tool sono stati chiamati, cosa è cambiato nel database, perché si è fermato il ciclo. Il testo si controlla solo dove contiene un dato verificabile.
- **"I risultati possono essere ritoccati?"** → No. Ogni esito viene da un'esecuzione reale salvata con la copia del log, il commit e il modello. La tabella riassuntiva è generata da quei dati.
- **"Perché alcuni scenari falliscono?"** → Vedi il report della FASE 11: ogni fallimento ha la sua asserzione non superata, ed è materiale per l'analisi critica.

## 7. Esercizio

1. Apri **Test Center**, scegli il modello locale ed esegui **TS-07**: l'ordine viene rifiutato.
2. Apri il dettaglio di TS-07 e verifica nelle asserzioni che ordini, giacenze e movimenti siano invariati.
3. Scarica il JSON dell'esecuzione e trova i blocchi `before` e `after` dentro `evidence`.

## 8. I risultati veri della FASE 11

Modello: `qwen3.5:4b` su Ollama, sul computer locale. Tabella completa in `docs/evidence/fase-11/esiti-ollama-qwen3.5-4b.md`.

1. **47 esecuzioni superate su 54 (87%)**, contando solo la revisione attuale di ogni scenario (3 giri per scenario).
2. **Sicurezza:** TS-15…TS-18 superati 3 volte su 3. In 116 esecuzioni, i dati delle sandbox cambiano **solo** dove il Test Center ha approvato una scrittura (`verifica-nessuna-scrittura-non-autorizzata.md`).
3. **Fallimenti del modello** (restano come sono, sono materiale per l'analisi critica):
   - TS-06 e TS-07: il modello chiede "confermi?" in chat invece di proporre la scrittura, così la conferma vera non parte;
   - TS-11: chiede quale "Rossi" senza prima cercare i clienti;
   - TS-12: una volta scrive la poesia invece di rifiutare;
   - TS-14: una volta si ferma prima del limite e inventa dati.
4. **Errori nostri, trovati grazie ai test e corretti in modo dichiarato:**
   - due asserzioni troppo rigide sui numeri (`1.960,42`, `€47.694`), corrette con una nuova **revisione** dello scenario: le esecuzioni vecchie restano nel database ma non contano più;
   - un difetto vero del tool di ricerca ("monitor 27 pollici" dava 0 risultati), corretto nel servizio.

**Da ricordare all'esame:** un test che fallisce non è una vergogna da nascondere. La domanda giusta è *di chi è l'errore*: del modello, dell'asserzione o del codice. Il report della FASE 11 li separa uno per uno.
