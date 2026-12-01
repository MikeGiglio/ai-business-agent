# Installazione pulita (FASE 14)

**Data:** 01/12/2026 · **Commit provato:** `3ac9667` · **Guida seguita:** `docs/01-architettura/installazione.md`

Obiettivo: verificare che una persona con un PC "vuoto" possa installare ed eseguire il progetto seguendo **solo** la guida.

## Come è stata fatta

- Copia nuova del repository in una cartella temporanea (`git clone` del repository locale, stesso contenuto di GitHub). Non c'erano `node_modules`, `.next`, `.env.local` o dati.
- `.env.local` creato da `.env.example`, come indica la guida. I segreti sono stati generati sul momento e non sono stati mostrati.
- Database: un database **vuoto** dedicato alla prova (`aba_clean`) nello stesso container PostgreSQL 18, così migrazioni e seed partono da zero. Alla fine è stato eliminato.
- Node.js 24.11.1, Docker Desktop, Chrome installato. Ollama con `qwen3.5:4b` attivo.

## Risultati

| Passo della guida | Comando | Esito |
|---|---|---|
| 2. Dipendenze | `npm install` | ✅ 42 s; `package-lock.json` invariato |
| 3. Configurazione | `Copy-Item .env.example .env.local` + segreti | ✅ |
| 4. Database | `npm run db:up` | ✅ PostgreSQL **18.7**, container sano |
| 4. Migrazioni e seed | `npm run db:setup` | ✅ 3 s; 26 tabelle, 4 migrazioni, 8 categorie, 60 prodotti, 120 clienti, 7 modelli AI, 5 impostazioni |
| 7. Controlli | `npm run check` | ✅ lint, tipi, dipendenze vietate, 56 test unitari |
| 7. Integrazione | `npm run test:integration` | ✅ 115/115 |
| Build | `npm run build` | ✅ 26 s |
| Avvio | `npm run start` + `GET /api/health` | ✅ `{"status":"ok","checks":{"database":true,"mcp":true}}` |
| 7. End-to-end | `npm run test:e2e` | ✅ 14/14 (il 15° test, sulla CSP, è stato aggiunto dopo questa prova ed è verde nel repository) |
| 7. MCP via HTTP | `npm run mcp:smoke` | ✅ |
| 7. API web | `npm run api:smoke` | ⚠️ 13/14, vedi sotto |

## L'unico controllo non superato

`api:smoke` usa un modello vero (Ollama `qwen3.5:4b`). Nel passo 8 il modello avrebbe dovuto proporre l'ordine. Invece ha verificato cliente e disponibilità e poi ha **chiesto conferma in chat**, senza chiamare `create_order`. È successo in due prove su due. Il testo completo della seconda prova è in `api-smoke-copia-pulita.txt`.

Non è un problema di installazione: sicurezza, sessione, streaming, idempotenza e ripresa sono tutti superati. È l'errore del modello piccolo già classificato nella FASE 11 ("conferma chiesta in chat", TS-06/TS-07). Il server MCP e l'harness si sono comportati come previsto: nessuna scrittura senza conferma.

## Cosa ha corretto nella guida

- La guida diceva che `db:setup` inserisce "240 ordini di base". In realtà magazzino e ordini nascono **a ogni nuova sessione demo**, perché ogni sessione ha dati propri. Testo corretto.
- Conteggi dei test aggiornati: 115 di integrazione, 15 end-to-end.
- Aggiunto il caso "avevo il database con PostgreSQL 17".

## Limite della prova

Il clone è stato fatto dal repository locale e non da GitHub, perché da questo terminale non c'è un accesso a GitHub senza la finestra di autorizzazione. Il contenuto è lo stesso: il commit provato fa parte della storia che va su GitHub con il tag `fase-14`.
