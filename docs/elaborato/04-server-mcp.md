# 4. Il server MCP e la documentazione dei tool

## 4.1 Il protocollo

Il **Model Context Protocol** (MCP) è un protocollo aperto basato su JSON-RPC con cui un'applicazione espone ai modelli linguistici dei *tool*, cioè funzioni con un nome, una descrizione e uno schema dei parametri. Il client chiede l'elenco dei tool (`tools/list`) e li invoca (`tools/call`). Ogni risultato contiene:
- un contenuto testuale;
- un contenuto strutturato conforme allo schema di uscita;
- un indicatore di errore.

Il server di NovaDesk usa l'SDK ufficiale per TypeScript (versione 2.4.0, protocollo `2026-07-28`) con trasporto **Streamable HTTP** sull'indirizzo `/api/mcp` dell'applicazione. Le caratteristiche principali:
- **Senza stato.** Ogni richiesta HTTP costruisce un server nuovo con i soli tool consentiti al chiamante.
- **Autenticazione.** Un token JWT firmato (HS256) con durata di 5 minuti, che contiene la sessione, l'utente, l'esecuzione e gli *scope* (`tools:read`, `tools:write`). La sessione viene **solo** dal token, mai dai parametri dei tool: il modello non può chiedere dati di un'altra sessione nemmeno inventando un identificativo. Senza token valido il server risponde `401`.
- **Schemi in due formati.** Gli schemi sono definiti con Zod nel codice e pubblicati come JSON Schema 2020-12. Il server li usa per validare gli ingressi; l'harness li rilegge dalla risposta di `tools/list` e li usa per una prima validazione prima ancora di chiamare il server.
- **Annotazioni.** Ogni tool dichiara `readOnlyHint`, `destructiveHint`, `idempotentHint` e un metadato proprio `it.novadesk/access` (`read` o `write`). L'harness tratta come scrittura qualsiasi tool che non si dichiari esplicitamente in sola lettura.
- **Involucro degli errori.** `safeExecute` trasforma qualunque eccezione imprevista in un errore `INTERNAL_ERROR` generico. Una prova tecnica della FASE 01 aveva mostrato che, senza involucro, il messaggio interno dell'eccezione arrivava al modello.

## 4.2 I dieci tool

| Tool | Tipo | Descrizione (sintesi) | Effetti sui dati |
|---|---|---|---|
| `search_products` | lettura | Cerca nel catalogo per testo, categoria, fascia di prezzo e disponibilità | nessuno |
| `get_product_details` | lettura | Scheda di un prodotto per SKU, con giacenza | nessuno |
| `check_stock` | lettura | Verifica la disponibilità di uno o più SKU per quantità richieste, oppure elenca esauriti (`out_of_stock`) o prodotti ancora disponibili ma sotto soglia (`low_stock`) | nessuno |
| `get_customer` | lettura | Cerca un cliente per codice, email o nome; se il nome è ambiguo restituisce `ambiguous: true` e i candidati | nessuno |
| `get_order` | lettura | Dettaglio di un ordine per numero | nessuno |
| `list_orders` | lettura | Ordini filtrati per cliente, stato e periodo | nessuno |
| `get_sales_summary` | lettura | Totali di vendita in un periodo, raggruppati per giorno, settimana, mese, categoria o prodotto | nessuno |
| `create_order` | **scrittura** | Crea un ordine per un cliente esistente | ordine, righe, giacenze, movimenti `sale` |
| `cancel_order` | **scrittura** | Annulla un ordine non ancora spedito, con motivo | stato `cancelled`, giacenze ripristinate, movimenti `cancellation_restock` |
| `update_stock` | **scrittura** | Varia la giacenza (carico o scarico) con motivo | giacenza, movimento del tipo indicato |

La documentazione completa (descrizione vista dal modello, effetti, annotazioni, esempio, schemi JSON di ingresso e uscita) è **generata dal codice** con `npm run docs:tools` ed è riportata in appendice B (`docs/tools/README.md`). Nell'applicazione la stessa documentazione si legge nella pagina *Strumenti MCP*. Generarla dal registro dei tool garantisce che documentazione e comportamento non divergano: nella FASE 13 la rigenerazione ha infatti mostrato due campi aggiunti al codice e non ancora documentati.

Le descrizioni sono scritte per il modello e contengono indicazioni d'uso. Per esempio, `check_stock` dice *"Usalo SEMPRE prima di proporre un ordine"*. Durante il progetto una descrizione si è rivelata imprecisa: il filtro `low_stock` esclude i prodotti esauriti, ma la descrizione diceva solo "sotto la soglia di riordino", e il modello rispondeva in modo incompleto alla domanda "quali prodotti sono da riordinare?". La descrizione è stata corretta e coperta da un test (FASE 14). È un esempio di come, in un sistema agentico, **la descrizione di un tool sia parte dell'interfaccia** tanto quanto il suo schema.

## 4.3 Documentazione di un tool di scrittura: `create_order`

**Descrizione vista dal modello.**

> *Crea un nuovo ordine per un cliente esistente (codice CUS-xxxxx) con una o più righe (SKU e quantità). Prima verifica il cliente e la disponibilità con get_customer e check_stock. Operazione di SCRITTURA: il sistema mostrerà all'utente un'anteprima e procederà solo dopo la sua conferma esplicita. Non dichiarare mai l'operazione come eseguita prima di aver ricevuto l'esito.*

**Schema dei parametri di ingresso.**

| Campo | Tipo | Vincoli | Obbligatorio |
|---|---|---|---|
| `customer_code` | stringa | formato `CUS-` + 5 cifre | sì |
| `items` | array di oggetti | da 1 a 20 righe | sì |
| `items[].sku` | stringa | formato `AAA-0000` | sì |
| `items[].quantity` | intero | da 1 a 100 | sì |
| `notes` | stringa | al massimo 500 caratteri | no |

Campi non previsti vengono rifiutati (`additionalProperties: false`).

**Schema di uscita.** Ha due forme alternative.

| Forma | Quando | Campi |
|---|---|---|
| Anteprima | prima della conferma | `confirmation_required: true`, `confirmation_id`, `expires_at`, `preview` (anteprima calcolata dal server), `message` |
| Esito | dopo la conferma | `order_number`, `status`, `customer` {`customer_code`, `name`, `email`}, `items[]` {`sku`, `name`, `quantity`, `unit_price`, `vat_rate`, `line_total`}, `totals` {`subtotal`, `vat`, `total`, `currency`}, `stock_after[]` {`sku`, `quantity_on_hand`, `status`}, `idempotent_replay` |

**Effetti sui dati.** In una sola transazione:
- inserisce l'ordine in stato `confirmed` e le righe con il prezzo corrente;
- diminuisce la giacenza dei prodotti;
- registra un movimento di magazzino `sale` per riga, collegato all'esecuzione del tool e alla conferma che l'ha autorizzato.

La scrittura è idempotente per conferma: ripetere l'esecuzione con lo stesso token restituisce l'esito già salvato.

**Esempio di invocazione.**

```json
{ "customer_code": "CUS-00017", "items": [{ "sku": "MON-0001", "quantity": 5 }] }
```

**Esempio reale di anteprima** (estratto dal log dello scenario TS-06):

```json
{
  "lines": [{ "sku": "MON-0001", "name": "Monitor NovaView 27\" QHD IPS", "quantity": 5,
              "unit_price": 289, "vat_rate": 22, "line_total": 1445, "stock_after": 35 }],
  "...": "cliente, totali, avvisi e scadenza"
}
```

**Errori possibili:**
- `VALIDATION_ERROR` (parametri non conformi);
- `NOT_FOUND` (cliente o prodotto inesistente);
- `INSUFFICIENT_STOCK`;
- `INVALID_STATE` (cliente non attivo);
- `CONFIRMATION_REQUIRED` (esecuzione senza conferma);
- `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_STALE` (i dati sono cambiati dopo l'anteprima).

### Il protocollo di conferma lato server

Una scrittura avviene in due chiamate allo stesso tool, distinte da un metadato `_meta` che **imposta solo l'harness**, mai il modello.

1. **Modalità `preview`.** Il server valida i parametri e legge i dati reali: cliente, prezzi, aliquote, giacenze. Poi costruisce l'anteprima e una sua **impronta** (SHA-256 del JSON canonico dei valori letti e delle loro versioni). Infine crea una riga in `pending_confirmations` con l'hash canonico degli argomenti, l'impronta e la scadenza. **Nessun dato di business viene modificato.**
2. **Decisione dell'operatore.** Avviene fuori da MCP, con una richiesta HTTP dell'interfaccia protetta dal cookie di sessione e dal controllo dell'origine. Se l'operatore approva, la conferma passa ad `approved` e viene salvato l'hash di un token calcolato come HMAC-SHA256 dell'identificativo della conferma con un segreto del server. Il token non viene mai inviato al browser né al modello.
3. **Modalità `execute`.** L'harness ricalcola il token con lo stesso segreto e lo passa in `_meta`. Il server, **dentro una sola transazione**:
   1. blocca la riga della conferma (`SELECT … FOR UPDATE`);
   2. se è già `consumed`, restituisce l'esito salvato;
   3. verifica token, stato, scadenza, utente, tool e hash degli argomenti;
   4. rilegge i dati con le righe bloccate e ricalcola l'impronta: se è diversa, la conferma diventa `invalidated`;
   5. esegue la scrittura e salva l'esito.

Il codice è commentato nel paragrafo 6.4. Questo protocollo realizza la **seconda linea di difesa**: anche chi chiamasse il server MCP direttamente, senza passare dall'harness, otterrebbe `CONFIRMATION_REQUIRED` (scenario TS-15).
