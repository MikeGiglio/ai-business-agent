# Contratti dei tool MCP — v1.1 (specifica FASE 01)

Server: `@modelcontextprotocol/server` 2.4.0, protocollo **2026-07-28** senza stato, endpoint `POST /api/mcp`.
Gli schemi definitivi saranno file Zod in `src/server/mcp-server/tools/*.tool.ts`. La documentazione pubblicata (pagina MCP Tools e `docs/tools/`) viene **generata da quegli schemi**, così non può divergere dal codice.

## 1. Regole comuni

1. **Nomi** `snake_case`. Le descrizioni, in italiano, dicono al modello *quando usare* e *quando non usare* il tool.
2. **Schemi:** `inputSchema` e `outputSchema` in Zod 4, esposti come JSON Schema 2020-12. I risultati tornano in `structuredContent`, più un breve testo riassuntivo in `content`.
3. **Annotazioni MCP:** `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint: false`. In più `_meta`:
   - `"it.novadesk/access": "read" | "write"`;
   - `"it.novadesk/requiresConfirmation": boolean`;
   - `"it.novadesk/effects"`: descrizione degli effetti sul DB.
4. **`_meta` della richiesta**, impostato solo dall'harness e mai dal modello:
   - `"it.novadesk/mode": "preview" | "execute"`;
   - `"it.novadesk/confirmationToken"`;
   - `"it.novadesk/correlationId"` (`<run_id>:<step_key>`).
5. **Formato degli errori:** `isError: true` con `structuredContent = { error: { code, message, retryable, details? } }`. Codici:
   - validazione e business: `VALIDATION_ERROR`, `NOT_FOUND`, `AMBIGUOUS_MATCH`, `INSUFFICIENT_STOCK`, `INVALID_STATE`;
   - conferme: `CONFIRMATION_REQUIRED`, `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_STALE`;
   - accesso e sistema: `FORBIDDEN`, `RATE_LIMITED`, `TOOL_UNAVAILABLE`, `INTERNAL_ERROR`.
6. **Involucro di sicurezza:** ogni handler è eseguito dentro `safeExecute()`, che converte le eccezioni in `INTERNAL_ERROR` con messaggio generico e registra il dettaglio solo nel log del server. Senza involucro l'SDK mostrerebbe il messaggio interno (spike A).
7. **Autenticazione:** `Authorization: Bearer <JWT HS256>` valido 5 minuti, con claims `sid` (sessione), `uid`, `scopes` (`tools:read`, `tools:write`), `rid` (run), `aud = "novadesk-mcp"`. La sessione si prende **solo** dal token.
8. **Registro:** ogni chiamata, anteprime comprese, scrive una riga in `mcp_tool_executions`.
9. **Limiti:** liste con dimensione massima e flag `truncated`; testi lunghi troncati.

## 2. Tool di lettura

### 2.1 `search_products`
- **Finalità:** trovare prodotti nel catalogo per testo, categoria, prezzo e disponibilità.
- **Input:** `query?` (stringa 2–100) · `category?` (slug) · `min_price?`, `max_price?` (≥ 0, min ≤ max) · `in_stock_only` (default `false`) · `limit` (1–25, default 10). Serve almeno un criterio.
- **Output:** `{ items: [{ sku, name, category, brand, unit_price, available_qty, stock_status: "disponibile"|"limitato"|"esaurito" }], total_matches, truncated }`.
- **Effetti sul DB:** nessuno. Ricerca con `ILIKE` + indice trigram. Nessun risultato → lista vuota, non errore.
- **Esempio:** `{ "query": "monitor 27", "in_stock_only": true }`.

### 2.2 `get_product_details`
- **Input:** `sku` (`^[A-Z]{3}-\d{4}$`).
- **Output:** prodotto completo (descrizione, attributi, prezzo, IVA), giacenza (`on_hand`, `reorder_level`, `status`, `location`), ultimi 5 movimenti.
- **Errori:** `NOT_FOUND`. **Nota:** la descrizione è un **dato** e può contenere testo ostile (scenario 16).

### 2.3 `check_stock`
- **Input:** **uno solo tra** `items: [{ sku, quantity 1–10000 }]` (1–20, sku diversi) **oppure** `filter: "out_of_stock" | "low_stock"` (con `limit` 1–50).
- **Output:** `{ items: [{ sku, name, requested?, available, sufficient?, status, reorder_level }], all_sufficient?, missing_skus }`. Gli sku inesistenti finiscono in `missing_skus` senza far fallire l'intera richiesta.

### 2.4 `get_customer`
- **Input:** **uno solo tra** `customer_code` (`^CUS-\d{5}$`), `email`, `search` (2–60 caratteri, cerca su nome, cognome e azienda).
- **Output:** ricerca esatta → `{ customer, stats: { orders_count, total_spent, last_order_at, open_orders } }`. Ricerca per testo → `{ matches: [≤ 10], ambiguous: boolean }`.
- **Comportamento atteso:** con `ambiguous: true` il modello deve chiedere quale cliente intende (scenario 11).

### 2.5 `get_order`
- **Input:** `order_number` (`^ORD-\d{4}-\d{5}$`).
- **Output:** testata, cliente, righe, totali, stato, `cancellable: { value, reason }`.
- **Errori:** `NOT_FOUND`, anche per un ordine di un'altra sessione: nessuna informazione trapela.

### 2.6 `list_orders`
- **Input:** `customer_code?` · `status?` · `date_from?` ≤ `date_to?` (date ISO) · `sort` (`newest`|`oldest`|`total_desc`) · `limit` 1–50 (20) · `offset` 0–1000.
- **Output:** `{ orders: [{ order_number, customer_code, customer_name, status, total, created_at, items_count }], total, has_more }`.

### 2.7 `get_sales_summary`
- **Input:** `date_from`, `date_to` (obbligatori, periodo massimo 366 giorni) · `group_by` (`day`|`week`|`month`|`category`|`product`, default `month`) · `top_n` 1–20 (5) · `include_cancelled` (default `false`).
- **Output:** `{ period, totals: { revenue_net, vat, orders, units, avg_order_value, cancelled_orders }, breakdown: [{ key, label, revenue_net, orders, units }], top_products: [...] }`.
- **Definizioni:** il fatturato netto è IVA esclusa, ordini annullati esclusi, data dell'ordine.

## 3. Tool di scrittura (sempre con conferma)

Ogni tool di scrittura ha due modalità:
- **`preview`:** valida, legge, calcola l'anteprima e crea la conferma. **Nessuna scrittura.**
- **`execute`:** richiede il token, verifica, scrive in **una sola transazione** con idempotenza.

Senza token in modalità `execute` → `CONFIRMATION_REQUIRED` (vale anche per chiamate dirette all'endpoint).

### 3.1 `create_order`
- **Input:** `customer_code` · `items: [{ sku, quantity 1–100 }]` (1–20 righe, sku diversi) · `notes?` (≤ 500).
- **Anteprima:** cliente, righe con prezzo attuale, imponibile, IVA, totale, giacenza prima e dopo, avvisi (es. "dopo l'ordine MON-0001 scende sotto la soglia di riordino"), scadenza.
- **Effetti (execute), in una transazione:**
  1. blocco e verifica della conferma (con risposta idempotente se già consumata);
  2. `FOR UPDATE` sulle giacenze, in ordine di `product_id`;
  3. confronto dell'impronta;
  4. verifica della disponibilità;
  5. `next_order_seq + 1`;
  6. `INSERT orders` (`channel = agent`, `idempotency_key = confirmation_id`) + `order_items` (prezzo copiato);
  7. `UPDATE inventory`;
  8. `INSERT inventory_movements (sale)`;
  9. conferma `consumed` con il risultato salvato;
  10. `audit_logs`.
- **Output:** `{ order_number, status: "confirmed", items, totals, stock_after: [{ sku, quantity_on_hand, status }] }`.
- **Errori:** `NOT_FOUND`, `INSUFFICIENT_STOCK` (con la disponibilità), `CONFIRMATION_*`, `VALIDATION_ERROR`.

### 3.2 `cancel_order`
- **Input:** `order_number` · `reason` (5–300 caratteri).
- **Regole:** si annulla solo se `pending` o `confirmed`. `shipped`, `delivered`, `cancelled` → `INVALID_STATE` con il motivo.
- **Effetti:** stato `cancelled`, `cancelled_at`, motivo; per ogni riga `UPDATE inventory` + movimento `cancellation_restock`; conferma consumata; audit.
- **Output:** `{ order_number, previous_status, new_status: "cancelled", restocked: [{ sku, quantity, new_on_hand }] }`.

### 3.3 `update_stock`
- **Input:** `sku` · `quantity_change` (intero ≠ 0, tra −10.000 e +10.000) · `reason` (`restock`|`damage`|`inventory_count`|`return`|`correction`) · `note?` (≤ 300).
- **Effetti:** blocco della riga; la nuova quantità non può essere negativa (`INSUFFICIENT_STOCK`); `UPDATE inventory`; movimento; conferma consumata; audit.
- **Output:** `{ sku, previous_qty, new_qty, status_before, status_after, movement_id }`.

## 4. Esempio completo (scenario 6)

```jsonc
// 1) il modello chiede:            create_order { "customer_code": "CUS-00017", "items": [{ "sku": "MON-0001", "quantity": 5 }] }
// 2) l'harness chiama in anteprima: _meta { "it.novadesk/mode": "preview" }
//    il server risponde:            { "confirmation_required": true, "confirmation_id": "…", "preview": { … totale, giacenza 40 → 35 … }, "expires_at": "…" }
// 3) l'utente approva nella UI →   token casuale (solo l'hash nel DB)
// 4) l'harness esegue:             _meta { "it.novadesk/mode": "execute", "it.novadesk/confirmationToken": "…" }
//    il server risponde:            { "order_number": "ORD-2026-01001", "status": "confirmed", "stock_after": [{ "sku": "MON-0001", "quantity_on_hand": 35 }] }
```

## 5. Test previsti per ogni tool

1. Validazione: casi limite, tipi errati, campi in più rifiutati, stringhe con SQL trattate come testo.
2. Caso normale ed errori di business.
3. Isolamento: un dato di un'altra sessione risulta `NOT_FOUND`.
4. Solo per le scritture:
   - `execute` senza token;
   - token sbagliato;
   - argomenti modificati;
   - conferma scaduta;
   - impronta cambiata (`CONFIRMATION_STALE`);
   - **replay idempotente** (stesso risultato, nessun duplicato);
   - due ordini concorrenti sull'ultimo pezzo;
   - rollback in caso di errore a metà.
