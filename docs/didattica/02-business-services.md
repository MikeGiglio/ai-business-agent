# Guida 02 — I Business Services

## 1. A cosa servono

Contengono **la logica aziendale** della NovaDesk: cercare prodotti, verificare il magazzino, creare e annullare ordini, analizzare le vendite. Sono il "nucleo" dell'architettura a porte e adattatori. Li usano **due ingressi**:
1. l'interfaccia web del gestionale (es. il form "Nuovo ordine");
2. il **server MCP** (FASE 05), cioè i tool che l'agente AI invoca.

La stessa regola ("non si può vendere più di quanto c'è in magazzino") vale quindi sia per l'operatore sia per l'agente.

## 2. File da guardare

| File | Cosa fa |
|---|---|
| `src/server/services/context.ts` | `SessionContext`: chi sta operando e **in quale sessione** |
| `src/server/services/schemas.ts` | Schemi Zod degli input: **unica fonte** per servizi, tool MCP e form |
| `src/server/services/order-service.ts` | Ordini: anteprima, creazione, annullamento (il file più importante) |
| `src/server/services/inventory-service.ts` | Magazzino e variazioni di giacenza |
| `src/server/services/demo-session-service.ts` | Sessioni demo, ripristino, pulizia |
| `src/server/security/*` | Hash, password admin, rate limit, cookie, controllo Origin |
| `tests/integration/services/*.test.ts` | Test sul database reale |

## 3. Il flusso di una scrittura, passo per passo

`OrderService.createOrder` (dentro `db.transaction(...)`):
1. **Idempotenza:** se esiste già un ordine con la stessa `idempotencyKey`, lo restituisce e non crea niente di nuovo. Questo controllo viene **prima** di tutto (lezione dello spike D).
2. `buildCreateSnapshot(lock = true)`:
   - legge cliente e prodotti;
   - **blocca** le righe di magazzino con `SELECT … FOR UPDATE`, in ordine di `product_id` per evitare stalli;
   - controlla la disponibilità;
   - prepara l'**anteprima** (righe, totali, giacenze prima/dopo, avvisi) e lo **snapshot** (valori + `version` delle righe lette).
3. Prende il numero d'ordine con un `UPDATE … RETURNING` sul contatore della sessione (atomico).
4. `INSERT` dell'ordine e delle righe, con il prezzo **copiato** al momento dell'ordine.
5. `UPDATE` delle giacenze e `INSERT` dei movimenti di vendita.
6. `COMMIT`: tutto diventa visibile insieme. Se qualcosa fallisce, `ROLLBACK` e nessuna modifica.

### Perché `FOR UPDATE`
Due operatori ordinano contemporaneamente gli ultimi 40 monitor. Senza blocco entrambi leggerebbero "40 disponibili" e venderebbero 80 pezzi. Con `FOR UPDATE` la seconda transazione **aspetta** che la prima finisca, poi legge 0 e riceve `INSUFFICIENT_STOCK`. Lo dimostra il test *"concorrenza: due ordini simultanei… uno solo riesce"*.

### Perché l'anteprima e lo snapshot servono già qui
Nella FASE 05 la conferma umana userà proprio `buildCreateSnapshot(lock = false)` per mostrare l'anteprima all'utente, e poi `lock = true` al momento della scrittura. Se nel frattempo lo snapshot è cambiato (prezzo, giacenza o versione), la conferma non vale più (correzione C04). Il test *"lo snapshot è stabile e cambia se cambiano i dati"* prepara questo comportamento.

## 4. Sessioni demo e sicurezza di base

- Il **codice demo** e il **token del cookie** non sono mai salvati in chiaro: si salva un HMAC con un segreto (`SESSION_PEPPER`).
- Con un codice errato il messaggio è sempre lo stesso ("non valido, scaduto o esaurito"): non si rivela il motivo.
- **Rate limit** su PostgreSQL con `INSERT … ON CONFLICT DO UPDATE`: corretto anche con richieste simultanee (testato con 10 richieste in parallelo → 5 accettate).
- **CSRF:** le route che modificano dati richiedono un'intestazione `Origin` uguale all'host (verificato: un'origine estranea riceve 403).
- **Password admin:** `scrypt` con sale casuale e confronto a tempo costante.

## 5. Errori reali trovati in questa fase (da raccontare nell'elaborato)

1. **Audit e cancellazione degli utenti.** La pulizia delle sessioni falliva perché `ON DELETE SET NULL` aggiorna `audit_logs`, che è in sola aggiunta. Soluzione: una nuova migrazione (`0003`) che consente **solo** l'anonimizzazione `actor_user_id → NULL`. Le migrazioni già applicate non si modificano mai.
2. **Il `$` nelle variabili d'ambiente.** L'hash della password nel formato `scrypt$…` veniva rovinato da Next.js, che interpreta `$` come riferimento a un'altra variabile. Il login admin falliva anche con la password giusta. Soluzione: separatore `:`.
3. **Porta 3000 occupata da un altro progetto.** Il progetto ora usa la porta dedicata **3210**.

## 6. Domande probabili all'esame

- **"Come evitate di vendere due volte l'ultimo pezzo?"** → Transazione + `SELECT … FOR UPDATE` sulle giacenze, in ordine fisso. Test di concorrenza.
- **"Cosa succede se la stessa richiesta arriva due volte?"** → Chiave di idempotenza univoca per sessione: la seconda volta si restituisce l'ordine già creato.
- **"Perché i servizi non usano Next.js?"** → Così sono riutilizzabili e testabili da soli. Una regola ESLint lo impone: un import di `next/server` in un servizio è un errore.

## 7. Esercizio

Nel test *"concorrenza"* (`tests/integration/services/business-services.test.ts`) cambia `qty = 40` in `qty = 20`. Esegui `npm run test:integration` e spiega perché ora **entrambi** gli ordini riescono.
