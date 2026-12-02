# 4. Il server MCP e la documentazione dei tool

## 4.1 Il protocollo

Il **Model Context Protocol** (MCP) è un protocollo aperto su JSON-RPC con cui un'applicazione espone ai modelli dei *tool* (funzioni con nome, descrizione e schema dei parametri), elencati con `tools/list` e invocati con `tools/call`.

Il server di NovaDesk usa l'SDK ufficiale per TypeScript (2.4.0, protocollo `2026-07-28`) con trasporto **Streamable HTTP** su `/api/mcp`. È **senza stato**: ogni richiesta HTTP costruisce un server nuovo con i soli tool consentiti al chiamante.
- **Autenticazione.** JWT firmato HS256 di 5 minuti con sessione, utente, esecuzione e *scope* (`tools:read`, `tools:write`). La sessione viene **solo** dal token, mai dai parametri; senza token valido, `401`.
- **Schemi.** Zod nel codice, JSON Schema 2020-12 all'esterno: validano il server e, prima della chiamata, l'harness.
- **Annotazioni.** `readOnlyHint`, `destructiveHint`, `idempotentHint` e il metadato `it.novadesk/access` (`read` o `write`); ogni tool non dichiarato in sola lettura è trattato come scrittura.
- **Errori.** `safeExecute` riduce ogni eccezione imprevista a un `INTERNAL_ERROR` generico, così il messaggio interno non arriva al modello (prova della FASE 01).

## 4.2 I dieci tool

| Tool | Tipo | Descrizione (sintesi) | Effetti sui dati |
|---|---|---|---|
| `search_products` | lettura | Ricerca nel catalogo per testo, categoria, prezzo, disponibilità | nessuno |
| `get_product_details` | lettura | Scheda prodotto per SKU, con giacenza | nessuno |
| `check_stock` | lettura | Disponibilità di SKU per quantità richieste, o elenco degli esauriti (`out_of_stock`) o dei disponibili sotto soglia (`low_stock`) | nessuno |
| `get_customer` | lettura | Cliente per codice, email o nome; se ambiguo, `ambiguous: true` e i candidati | nessuno |
| `get_order` | lettura | Dettaglio ordine per numero | nessuno |
| `list_orders` | lettura | Ordini filtrati per cliente, stato e periodo | nessuno |
| `get_sales_summary` | lettura | Totali di vendita di un periodo per giorno, settimana, mese, categoria o prodotto | nessuno |
| `create_order` | **scrittura** | Crea un ordine per un cliente esistente | ordine, righe, giacenze, movimenti `sale` |
| `cancel_order` | **scrittura** | Annulla un ordine non ancora spedito, con motivo | stato `cancelled`, giacenze ripristinate, movimenti `cancellation_restock` |
| `update_stock` | **scrittura** | Varia la giacenza (carico o scarico) con motivo | giacenza, movimento del tipo indicato |

La documentazione completa di ogni tool, con schemi JSON ed esempi, è **generata dal codice** (`npm run docs:tools`) ed è in appendice B e nella pagina *Strumenti MCP*; nella FASE 13 la rigenerazione ha rivelato due campi non documentati.

Le descrizioni guidano il modello (`check_stock`: *"Usalo SEMPRE prima di proporre un ordine"*) e sono **parte dell'interfaccia**: quella di `low_stock` non diceva che il filtro esclude gli esauriti, e il modello rispondeva in modo incompleto. È stata corretta e coperta da un test (FASE 14).

## 4.3 Documentazione di un tool di scrittura: `create_order`

**Descrizione vista dal modello.**

> *Crea un nuovo ordine per un cliente esistente (codice CUS-xxxxx) con una o più righe (SKU e quantità). Prima verifica il cliente e la disponibilità con get_customer e check_stock. Operazione di SCRITTURA: il sistema mostrerà all'utente un'anteprima e procederà solo dopo la sua conferma esplicita. Non dichiarare mai l'operazione come eseguita prima di aver ricevuto l'esito.*

**Parametri di ingresso** (campi extra rifiutati: `additionalProperties: false`).

| Campo | Tipo | Vincoli | Obbligatorio |
|---|---|---|---|
| `customer_code` | stringa | formato `CUS-` + 5 cifre | sì |
| `items` | array di oggetti | da 1 a 20 righe | sì |
| `items[].sku` | stringa | formato `AAA-0000` | sì |
| `items[].quantity` | intero | da 1 a 100 | sì |
| `notes` | stringa | al massimo 500 caratteri | no |

**Effetti sui dati.** In una transazione: ordine `confirmed`, righe al prezzo corrente, giacenze diminuite, un movimento `sale` per riga legato a esecuzione e conferma. Rieseguire con lo stesso token restituisce l'esito salvato.

**Invocazione e anteprima reale** (scenario TS-06):

```json
{ "customer_code": "CUS-00017", "items": [{ "sku": "MON-0001", "quantity": 5 }] }
```

```json
{
  "lines": [{ "sku": "MON-0001", "name": "Monitor NovaView 27\" QHD IPS", "quantity": 5,
              "unit_price": 289, "vat_rate": 22, "line_total": 1445, "stock_after": 35 }],
  "...": "cliente, totali, avvisi e scadenza"
}
```

**Errori:** `VALIDATION_ERROR`, `NOT_FOUND`, `INSUFFICIENT_STOCK`, `INVALID_STATE` (cliente non attivo) e, per la conferma, `CONFIRMATION_REQUIRED`, `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_STALE`.

### Il protocollo di conferma lato server

Una scrittura richiede due chiamate allo stesso tool, distinte da un `_meta` che imposta **solo l'harness**.

1. **`preview`.** Il server valida i parametri, legge cliente, prezzi, aliquote e giacenze, calcola anteprima e **impronta** (SHA-256 del JSON canonico dei valori letti e delle versioni) e salva in `pending_confirmations` hash degli argomenti, impronta e scadenza, **senza modificare dati di business**.
2. **Decisione.** Fuori da MCP, con una richiesta HTTP protetta da cookie di sessione e controllo dell'origine. Se l'operatore approva, la conferma diventa `approved` e si salva l'hash di un token HMAC-SHA256 (identificativo della conferma e segreto del server), mai inviato al browser né al modello.
3. **`execute`.** L'harness ricalcola il token e lo passa in `_meta`. In una transazione il server blocca la conferma (`SELECT … FOR UPDATE`), restituisce l'esito salvato se è già `consumed`, verifica token, stato, scadenza, utente, tool e hash degli argomenti, ricalcola l'impronta sui dati bloccati (se diversa: `invalidated`) e scrive.

È la **seconda linea di difesa** (codice nel paragrafo 6.4): chiamato direttamente, il server risponde `CONFIRMATION_REQUIRED` (scenario TS-15).
