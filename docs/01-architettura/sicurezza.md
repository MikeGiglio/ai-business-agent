# Sicurezza, isolamento delle sessioni demo e controllo dei costi — v1.1

## 1. Accesso

| Chi | Come accede | Cosa può fare |
|---|---|---|
| **Docente / operatore demo** | Pulsante senza codice (oppure codice demo, con `DEMO_OPEN_ACCESS=false`) → `POST /api/demo/session` → nuovo utente `operator` e nuova `demo_session` con i dati iniziali | Usare il gestionale e l'assistente nella **propria** sessione, scegliere provider e modello tra quelli abilitati, abbassare (mai alzare) i limiti, ripristinare la propria demo |
| **Admin (studente)** | `/admin/login` con email e password (hash `scrypt` in una variabile d'ambiente, nessun account esterno) | Abilitare provider e modelli, modificare prezzi e limiti, budget, codici demo, sessioni, interruttore AI, costi reali |

- Il cookie di sessione è casuale a 256 bit, `httpOnly`, `Secure`, `SameSite=Lax`, durata 7 giorni; nel DB c'è solo l'hash.
- Le route admin sono controllate **lato server**: nascondere un pulsante nella UI non è un controllo di sicurezza.

## 2. Isolamento delle sessioni (C03)

- I dati che cambiano (giacenze, movimenti, ordini, righe, conversazioni, run, passi, conferme, esecuzioni MCP) hanno `session_id` e **FK composte**. Il database rifiuta i riferimenti tra sessioni diverse (vedi `database.md` §4).
- Catalogo e clienti sono condivisi in sola lettura (anagrafiche condivise, transazioni isolate).
- `session_id` viene sempre dal cookie (UI) o dal token firmato (MCP). **Mai dai parametri.**
- **Ripristino:** pulsante con conferma; in una transazione si cancellano i dati della **sola** sessione corrente e si ricaricano i dati iniziali. Le altre sessioni non vengono toccate. Ledger, budget e audit restano intatti (C01).
- **Scadenza:** 7 giorni; un cron giornaliero cancella le sessioni scadute. Le sandbox dei test restano 30 giorni; le loro evidenze sono comunque copiate in `test_executions.log_snapshot`.
- **Alternative valutate:**
  - un branch Neon per sessione: massimo 10 branch sul piano Free, non riproducibile in locale;
  - uno schema per sessione: migrazioni moltiplicate;
  - RLS: tenuto come livello in più, opzionale.

## 3. Controllo dei costi (C01, C02)

| Livello | Limite predefinito | Dove |
|---|---|---|
| Globale mensile | **10 $** (configurabile dall'admin) | `budget_counters (global, 'all', 'AAAA-MM')` |
| Per codice demo, mensile | 5 $ | `budget_counters (access_code, id, mese)` |
| Per sessione | 2 $ | `budget_counters (session, id, lifetime)` |
| Per run | 0,05 $ e 60.000 token | `budget_counters (run, id, lifetime)` |
| Interruttore generale | `AI_ENABLED=false` oppure impostazione admin | blocca tutte le chiamate ai modelli |
| Fornitore | limite di spesa sulla console Anthropic/OpenAI | **a cura dello studente** |

La prenotazione è atomica (vedi `harness-e-hitl.md` §8). Lo storico `ai_usage_ledger` non si cancella mai con le sessioni. I costi sono di tre tipi, sempre distinti:

| Tipo | Origine |
|---|---|
| **Stimati** | Calcolati dai token e dal listino in `ai_models` |
| **Reali** | Letti dalla console del provider e registrati in `ai_cost_reconciliations` |
| **Non disponibili** | `NULL` nel ledger |

## 4. Provider non disponibile ≠ applicazione non disponibile (C07)

- Le pagine del gestionale, la documentazione, i diagrammi, i log e i risultati dei test leggono **solo il database**.
- Gli SDK dei provider sono importati solo da `src/server/providers/*` e caricati in modo pigro dal `ProviderRegistry`.
- La validazione delle variabili d'ambiente rende **facoltative** le chiavi AI.
- `/api/health` riporta separatamente DB, MCP e ogni provider. La UI mostra "Assistente non disponibile: …" solo nella sezione AI.
- **Test automatico:** avvio dell'app senza nessuna chiave AI e verifica che tutte le pagine rispondano.

## 5. Contromisure per requisito

| Requisito | Contromisura |
|---|---|
| Chiavi API | Solo variabili d'ambiente lato server, import `server-only`, nessun `NEXT_PUBLIC_` segreto, `.env*` ignorato da Git, `.env.example` senza valori, scansione dei segreti (gitleaks) in CI |
| Variabili d'ambiente | Validate con Zod all'avvio (`src/config/env.ts`) |
| Autenticazione MCP | JWT HS256 (`jose`) di 5 minuti con `sid`, `uid`, `scopes`, `rid`, `aud`; controllo Host/Origin; senza token → `401` (spike A) |
| Autorizzazione | Ruoli verificati lato server; scope per tool; per scrivere serve anche il token di conferma |
| Rate limiting | Accesso alla demo: 5 tentativi ogni 15 minuti per IP (hash); senza codice anche 20 sessioni al giorno per IP e 200 attive in totale. Run: 20 all'ora e 100 al giorno per sessione, **1 run attivo alla volta**. Chiamate MCP: 120 al minuto per sessione |
| Validazione input | Zod su form, API e tool; messaggi di chat al massimo di 2.000 caratteri |
| SQL injection | Solo query parametrizzate Drizzle; ESLint vieta `sql.raw` fuori dalle migrazioni |
| Prompt injection | Nessun tool generico (niente SQL o URL liberi); privilegi minimi; scritture solo con conferma umana su anteprima del server; risultati dei tool marcati come dati; impostazioni irraggiungibili dal modello; massimo 3 scritture per run; scenario 16 |
| Esecuzioni duplicate | `client_request_id`, lease, `step_key` univoche, conferme monouso con risultato salvato, `idempotency_key` sugli ordini |
| Log | Oscuramento di token, chiavi, cookie e `Authorization`; troncamento; ogni sessione vede solo i propri log; audit di 90 giorni |
| Errori | Messaggio generico + `error_id`; dettaglio solo nei log del server; involucro `safeExecute` nei tool |
| Web | Header CSP (attivo dalla FASE 14, ADR-025), `X-Frame-Options: DENY` e `frame-ancestors 'none'`, `nosniff`, Referrer-Policy, Permissions-Policy, HSTS di Vercel; CSRF bloccato da `SameSite=Lax` + controllo `Origin` sulle route che modificano dati; Markdown senza HTML grezzo (difesa XSS dalle risposte del modello) |
| Dipendenze | Versioni esatte, `npm audit`, aggiornamenti periodici. FASE 14: **0 vulnerabilità** nelle dipendenze dell'app (`npm audit --omit=dev`); 4 moderate solo in `drizzle-kit`, strumento di sviluppo non incluso nell'app (rischio accettato in FASE 03, ricontrollato) |
| Dati personali | Nessun dato reale: email solo su domini riservati (`example.com`/`.org`), nessun telefono o indirizzo, IP salvati solo come hash |
