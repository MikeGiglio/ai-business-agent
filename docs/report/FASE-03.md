# Report FASE 03 — Database PostgreSQL e dati sintetici

**Data:** 30/11/2026 · **Esito:** ✅ superata.

## Deliverable

| Elemento | File |
|---|---|
| Schema Drizzle: **26 tabelle**, 33 enum, FK composte, vincoli CHECK, indici (anche trigram e parziali) | `src/server/db/schema/*.ts` |
| Migrazioni versionate: estensioni, schema, trigger | `drizzle/0000_extensions.sql`, `0001_schema.sql`, `0002_triggers.sql` |
| Trigger: versioni di riga (C04), `updated_at`, ledger solo-aggiunta (C01), audit solo-aggiunta con eliminazione solo per il job dei 90 giorni | `drizzle/0002_triggers.sql` |
| Connessione `pg` + singleton con `attachDatabasePool` su Vercel | `src/server/db/connection.ts`, `client.ts` |
| Catalogo fittizio: 8 categorie, 60 prodotti, marchi inventati | `src/server/db/seed/catalog.ts` |
| Generatore **deterministico** senza dipendenze esterne (faker rimosso per riproducibilità) | `src/server/db/seed/generator.ts` |
| Seed idempotente: anagrafiche, **catalogo dei 7 modelli AI verificati** (C06), impostazioni predefinite | `src/server/db/seed/shared.ts`, `src/config/ai-models.ts`, `src/config/defaults.ts` |
| Dati iniziali di sessione e ripristino | `src/server/db/seed/session-baseline.ts` |
| Script `db:migrate`, `db:seed`, `db:setup`, `docs:er` | `scripts/`, `package.json` |
| Diagramma **ER generato dallo schema** (26 tabelle, 39 relazioni) | `docs/diagrams/er.mmd` |
| Guida didattica | `docs/didattica/01-database.md` |

## Evidenze (esecuzioni reali)

| Controllo | Risultato |
|---|---|
| `npm run db:migrate` (DB locale vuoto) | "Migrazioni applicate in 590 ms — tabelle nello schema public: 26" |
| `npm run db:seed` eseguito due volte | Stessi conteggi (8 categorie, 60 prodotti, 120 clienti, 7 modelli, 5 impostazioni): **idempotente** |
| Test unitari del generatore (8) | ✅ determinismo (hash identico), 240 ordini coerenti al centesimo, ordini e giacenze piantati, storia del magazzino mai negativa, esattamente due "Rossi" |
| Test d'integrazione su PostgreSQL 17.12 (11) | ✅ 26 tabelle + estensioni; dati di sessione coerenti; **3 test C03** (errore 23503 sui riferimenti tra sessioni); **C01** (sessione cancellata, ledger intatto, `UPDATE`/`DELETE` → 42501); **C04** (versione +1 solo con modifiche effettive); vincoli (email reale, giacenza negativa, totale incoerente, SKU malformato → 23514); una sola conferma aperta per run (23505); audit solo-aggiunta; **ripristino di A senza toccare B** |
| Totale `npx vitest run` | **26/26 test superati** |
| Lint e controllo dei tipi | 0 errori |

## Problemi trovati e risolti

1. Il comando shell con più file in un'unica heredoc falliva → file scritti uno per uno.
2. `client.ts` importava `server-only` e non era usabile dagli script → separato in `connection.ts` (neutro) e `client.ts` (solo server).
3. Il generatore poteva produrre giacenze negative nei casi limite (annullamento dopo l'esaurimento) → algoritmo che sposta quantità dal riassortimento al carico iniziale, oppure aggiunge una rettifica inventariale. Verificato da test.
4. Tipi Mermaid non validi (`text[]`, `numeric(10, 4)`) → normalizzazione nel generatore dell'ER.
5. Il numero dell'ordine annullabile negli scenari passa da ORD-2026-00120 a **ORD-2026-00238** (un ordine recente, quindi realisticamente ancora "confermato"); documenti aggiornati.

## Sicurezza e conformità

- Nessun dato reale; il vincolo sul dominio email è nel DB.
- `npm audit` segnala 4 vulnerabilità **moderate** in `esbuild` usato da `drizzle-kit`: strumento solo di sviluppo, non incluso nell'app né in produzione. Rischio accettato e da ricontrollare in FASE 14.
- I test girano solo su un database il cui nome contiene "test" (controllo esplicito nella preparazione).

## Prossima fase

FASE 04 — Business Services: servizi di prodotti, magazzino, clienti, ordini e vendite con `SessionContext`; transazioni di ordine/annullamento/stock; sessioni demo (codice d'accesso, cookie, ripristino); admin; rate limit di base.
