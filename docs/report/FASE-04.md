# Report FASE 04 — Backend e Business Services

**Data:** 30/11/2026 · **Esito:** ✅ superata.

## Deliverable

| Elemento | File |
|---|---|
| `SessionContext`, errori di dominio, calcoli in centesimi, validazione Zod | `src/server/services/{context,errors,money,validation}.ts` |
| Schemi d'input condivisi (servizi + tool MCP + form) | `src/server/services/schemas.ts` |
| `ProductService` (ricerca sicura con escape di LIKE, dettaglio, categorie) | `product-service.ts` |
| `InventoryService` (disponibilità, esauriti e sotto soglia, movimenti, variazione con `FOR UPDATE`) | `inventory-service.ts` |
| `CustomerService` (codice, email, ricerca con **segnalazione di ambiguità**) | `customer-service.ts` |
| `OrderService` (consultazione, elenco, **anteprima + snapshot**, creazione idempotente e transazionale, annullamento) | `order-service.ts` |
| `SalesService` (riepilogo per periodo, categoria e prodotto; KPI della dashboard) | `sales-service.ts` |
| `DemoSessionService` (codice d'accesso, cookie, ripristino isolato, pulizia), `AuditService`, `SettingsService` | `demo-session-service.ts`, … |
| Sicurezza: HMAC con pepper, password admin scrypt, rate limit su Postgres, controllo Origin (CSRF), logger con oscuramento | `src/server/security/*`, `src/server/logging/logger.ts` |
| API: `POST /api/demo/session`, `POST /api/demo/reset`, `POST /api/auth/logout`, `POST /api/admin/login`, `GET /api/session`, `GET /api/cron/cleanup` | `src/app/api/**` |
| Migrazione correttiva dell'audit | `drizzle/0003_audit_anonymize.sql` |
| Script `admin:hash`; porta dedicata **3210** | `scripts/admin-hash.ts`, `package.json` |
| Guida didattica | `docs/didattica/02-business-services.md` |

## Evidenze (esecuzioni reali del 30/11/2026)

**Test automatici: 56/56 superati** (20 unitari, 36 d'integrazione su PostgreSQL 17.12), tra cui:
- ricerca "monitor 27" → MON-0001; input con SQL o `%%` trattati come testo (prodotti ancora 60);
- creazione ordine: `ORD-2026-01001`, totale 1.762,90 € (1.445,00 + IVA 317,90), giacenza 40 → 35;
- **idempotenza:** stessa chiave → stesso ordine, `idempotent_replay: true`, nessuna seconda vendita;
- **concorrenza:** due ordini simultanei per tutti i 40 pezzi → `['INSUFFICIENT_STOCK', 'OK']`, giacenza 0;
- annullamento di `ORD-2026-00238` con rientro a magazzino; secondo annullamento e annullamento di uno spedito → `INVALID_STATE`;
- ordine di un'altra sessione → `NOT_FOUND` (TS-17);
- "signor Rossi" → ambiguo, `CUS-00031` e `CUS-00058` (TS-11);
- riepilogo vendite di settembre 2026 coerente con una query di controllo; periodi non validi rifiutati;
- sessioni: token salvato solo come HMAC, codice errato o esaurito → messaggio generico, sessione scaduta → nessun contesto, pulizia che **non** tocca il ledger (C01), ripristino di A che non tocca B;
- rate limit: 5 consentiti e il 6° bloccato; con 10 richieste simultanee esattamente 5 consentite.

**Prova delle API sul server locale (porta 3210):**

| Richiesta | Risposta |
|---|---|
| Senza `Origin` | 403 "Origine della richiesta non verificabile." |
| `Origin` estranea | 403 "Richiesta da un'origine diversa non consentita." |
| Codice errato | 403 `FORBIDDEN`, messaggio generico |
| Codice giusto | 201 + cookie `HttpOnly; SameSite=lax`, scadenza a 7 giorni |
| `GET /api/session` | `authenticated: true, role: operator, kind: demo` |
| Reset | 60 giacenze, 240 ordini, 596 righe, 788 movimenti ricaricati |
| Reset senza cookie | 401 |
| JSON malformato | 400 |
| Admin, password errata / giusta | 401 / `{"ok":true,"role":"admin"}` |
| Cron senza / con segreto | 401 / `{"ok":true,"purgedSessions":0}` |
| Tentativi ripetuti di codice | `403 403 429 429 429` (rate limit attivo) |

**Build di produzione:** ✅ (7 route API).

## Problemi trovati e risolti

1. **Pulizia sessioni bloccata dall'audit solo-aggiunta** (FK `ON DELETE SET NULL`) → migrazione `0003`: è ammessa solo l'anonimizzazione. Nuovo test dedicato.
2. **Hash della password admin rovinato da Next.js** (espansione di `$` nelle variabili d'ambiente) → separatore `:` e test che lo verifica.
3. **Porta 3000 occupata da un altro progetto locale.** Alcune richieste di prova sono finite su quel server (risposte HTML 404, nessuna modifica). Quel processo non è stato toccato; il progetto ora usa la porta **3210**.
4. Un errore di tipo nei test (unione di tipi) è stato corretto.
5. Una sostituzione automatica di testo aveva corrotto un file di test (sequenza speciale `$'`) → file riscritto.

## Sicurezza e conformità

- L'audit registra creazione e rifiuto delle sessioni, ripristini, login admin riusciti e falliti (verificato nel DB).
- Nessun segreto nel repository: la password admin di prova esiste solo come hash in `.env.local`, che Git ignora. **Lo studente deve impostare la propria password con `npm run admin:hash`.**

## Prossima fase

FASE 05 — Server MCP e client MCP: i 10 tool come classi, autenticazione JWT, involucro `safeExecute`, modalità anteprima/esecuzione con **conferme legate all'hash degli argomenti e all'impronta dei dati**, risposta idempotente, registro `mcp_tool_executions`, `McpToolGateway`.
