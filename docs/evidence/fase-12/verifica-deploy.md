# FASE 12 — Verifica del deploy (dati reali)

**Data:** 30/11–01/12/2026 · **Indirizzo:** https://ai-business-agent-lime.vercel.app
**Versione pubblicata:** commit `4a8b75e` (deploy di produzione `ai-business-agent-31u6edkuf`, stato *Ready*, alias sul dominio `…-lime.vercel.app`).

Tutto quello che segue è stato letto dal sito pubblicato, dai log di Vercel o dal database Neon. Nessun valore segreto è riportato.

## 1. Piattaforma

| Voce | Valore verificato | Come |
|---|---|---|
| Team e progetto Vercel | `mg-production` / `ai-business-agent` (piano Hobby) | `vercel inspect` |
| Regione delle funzioni | `fra1` (Francoforte) | `vercel.json`, log (`edgeNetworkRegion: fra1`) |
| Database | Neon `ai-business-agent-db`, piano gratuito, regione `fra1`, collegato dal Marketplace di Vercel solo all'ambiente Production | integrazione Vercel |
| Versione PostgreSQL su Neon | **18.7** (in locale: 17.12, vedi limiti nel report) | `select version()` |
| Cron | `/api/cron/cleanup`, ogni giorno alle 03:00 UTC | `vercel.json`, cron registrato dal deploy |
| Variabili d'ambiente | 6 segreti dell'app (tipo *Secret*) + variabili del database create dall'integrazione Neon; nessuna chiave AI | `vercel env ls production` (solo nomi) |

## 2. Database di produzione dopo migrazioni e seed

Comandi: `npm run db:migrate -- --prod` e `npm run db:seed -- --prod` (leggono `.env.production.local`, dalla FASE 13 `.env.deploy.local`, e `.env.vercel.local`, ignorati da git).

| Controllo | Risultato |
|---|---|
| Migrazioni applicate | 4 |
| Tabelle nello schema `public` | 26 |
| Categorie / prodotti / clienti / ordini di base | 8 / 60 / 120 / 240 |
| Modelli AI nel catalogo | 7 |
| Impostazioni | 5 |

## 3. Controlli dall'esterno (senza sessione)

| Richiesta | Atteso | Ottenuto |
|---|---|---|
| `GET /api/health` | 200, database e MCP funzionanti | `200 {"status":"ok","checks":{"database":true,"mcp":true}}` |
| `POST /api/mcp` senza token | rifiuto | `401` |
| `GET /panoramica` senza sessione | rimando all'ingresso | `307 → /?sessione=scaduta` |
| `GET /icon.svg` | icona del sito | `200 image/svg+xml` |

## 4. Accesso reale dello studente con il codice demo

Lo studente è entrato dal telefono con il codice demo (lo ha digitato lui: l'assistente non inserisce credenziali nel sito di produzione).

- Database: creato il codice `Codice docente` (salvato **solo come hash**) e **1 sessione demo** attiva (`sessions_created = 1` su 50).
- Log di Vercel nei 30 minuti successivi, richieste raggruppate per sezione (esclusi i file statici):

| Richiesta | Esito | Numero |
|---|---|---|
| `POST /api/demo/session` (accesso) | 201 | 1 |
| `/panoramica` | 200 | 6 |
| `/ordini` (elenco e dettagli) | 200 | 26 |
| `/clienti` (elenco e dettagli) | 200 | 64 |
| `/prodotti`, `/magazzino` | 200 | 2, 7 |
| `/assistente` | 200 | 4 |
| `/strumenti-mcp`, `/log-agente`, `/test-center` | 200 | 2 ciascuna |
| `/architettura`, `/documentazione` | 200 | 4, 33 |
| `/impostazioni` | 200 | 2 |

Delle 6 richieste a `/panoramica`, 2 sono il prefetch partito dalla pagina 404 aperta dall'assistente prima dell'accesso. Molte richieste ai dettagli sono il **prefetch** dei link fatto da Next.js mentre si scorre l'elenco. Nessuna risposta 5xx. Le uniche 404 erano `/favicon.ico` (corretto con `src/app/icon.svg`) e `/accesso`, un indirizzo provato a mano dall'assistente che nell'app non esiste.

## 5. Log di errore

- Prima della correzione: 2 righe di livello *error*, entrambe l'avviso del driver `pg` su `sslmode=require` (nessun errore dell'app).
- Dopo il deploy di `4a8b75e` (che rende esplicito `sslmode=verify-full`): **0 righe di errore** nei log, con richieste al database eseguite (`/api/health`).

## 6. Non ancora verificato

- **Assistente AI in produzione:** su Vercel non c'è ancora `ANTHROPIC_API_KEY` e Ollama non esiste online. L'assistente risulta quindi "non disponibile" (comportamento previsto, C07). Le esecuzioni con Haiku 5.5 si faranno quando lo studente fornirà la chiave.
- **Esecuzione del cron:** registrato, ma la prima esecuzione automatica avverrà alle 03:00 UTC.
