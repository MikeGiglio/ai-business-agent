# Report FASE 12 — Pubblicazione (Vercel, Neon, GitHub)

**Data:** 30/11–01/12/2026 · **Esito:** ✅ **superata** per gestionale, server MCP, accesso demo e documentazione online. L'assistente AI online aspetta la chiave Anthropic (limite 1).

**Indirizzo pubblico:** https://ai-business-agent-lime.vercel.app
**Repository:** `MikeGiglio/ai-business-agent` su GitHub, **privato** (branch `main` e tag `fase-01` … `fase-12`).

## Deliverable

| Elemento | File / luogo |
|---|---|
| Progetto Vercel `ai-business-agent` nel team **MG Production** (piano Hobby), funzioni a Francoforte (`fra1`), cron giornaliero di pulizia alle 03:00 UTC | `vercel.json` |
| Database **Neon** dedicato `ai-business-agent-db` (piano gratuito, `fra1`), creato dal Marketplace di Vercel e collegato **solo** all'ambiente Production; 4 migrazioni, 26 tabelle, dati fittizi | integrazione Vercel ↔ Neon |
| Indirizzo pubblico ricavato dalle variabili **della piattaforma** (`VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL` nelle preview), mai dall'header `Host` (anti-SSRF); Ollama spento online se `OLLAMA_HOST` non è impostato | `src/config/env.ts` |
| Script `npm run prod:env`: genera i segreti mancanti in `.env.production.local` (ignorato da git; **rinominato `.env.deploy.local` nella FASE 13**, vedi quel report), chiede email e password dell'admin salvando **solo l'hash**, invia le variabili a Vercel passando i valori su stdin. Non stampa mai un valore | `scripts/prod-env.ts` |
| Opzione `--prod` degli script (migrazioni, seed…): legge `.env.production.local` e `.env.vercel.local` invece di `.env.local` | `scripts/_env.ts` |
| `.vercelignore`: nessun file `.env*` (tranne l'esempio), cartelle locali e risultati dei test finiscono nel pacchetto di deploy | `.vercelignore` |
| Connessione al database con verifica completa del certificato (`sslmode=verify-full` esplicito) | `src/server/db/connection.ts` |
| Icona del sito (marchio NovaDesk) | `src/app/icon.svg` |
| Repository GitHub privato con tutta la storia e i tag di fase | GitHub |
| ADR-024, guida didattica 10, sezione "Pubblicazione" del README | `docs/adr/README.md`, `docs/didattica/10-pubblicazione.md`, `README.md` |

## Test automatici

**169/169**: 55 unitari + 114 di integrazione su PostgreSQL reale (locale). `npm run check` e `npm run build` verdi.

- **Nuovi (4 unitari):**
  - 2 sulla connessione TLS: `require` diventa `verify-full`, gli altri parametri restano; gli URL locali non cambiano;
  - 2 sulle impostazioni predefinite su Vercel: dominio di produzione, indirizzo del deploy nelle preview, `APP_BASE_URL` esplicito che vince, Ollama spento online.
- I 13 test end-to-end Playwright della FASE 11 non sono stati rieseguiti: in questa fase l'interfaccia non è cambiata, salvo l'icona.

## Verifica sul sito pubblicato

Dettagli e numeri in `docs/evidence/fase-12/verifica-deploy.md`. In breve:

- `GET /api/health` → `200`, database e server MCP funzionanti;
- `POST /api/mcp` senza token → `401`;
- pagine interne senza sessione → rimando all'ingresso (`307`);
- **accesso reale dello studente** dal telefono con il codice demo: sessione creata (`201`) e tutte le 12 sezioni aperte hanno risposto `200`, senza errori lato server;
- dopo la correzione TLS: **0 righe di errore** nei log di Vercel.

## Sicurezza

- **Segreti:** generati sul PC dello studente e salvati solo in file ignorati da git e su Vercel, come variabili di tipo *Secret*. In chat e nei log non è mai stato mostrato nessun valore. Il codice demo nel database è salvato solo come hash.
- **Credenziali:** l'assistente non ha inserito codici, password o chiavi nel sito di produzione. Lo studente è entrato da solo e aggiungerà da solo la chiave Anthropic, con un comando che la legge da terminale.
- **Storia del repository:** prima del primo push sono stati cercati segreti in **tutti** i commit (chiavi Anthropic, URL Neon, chiavi private, token GitHub e AWS). Si è trovata solo una chiave **finta** dentro un test che verifica l'oscuramento dei log.
- **TLS verso il database:** l'URL di Neon chiede `sslmode=require`. Il driver `pg` di oggi lo tratta già come verifica completa, ma avvisa che dalla prossima versione maggiore `require` controllerà meno. Ora l'app scrive `verify-full` in modo esplicito, così la protezione resta uguale anche dopo l'aggiornamento.
- **Isolamento dagli altri progetti:** nel team MG Production gli altri progetti e le loro variabili non sono stati toccati. Il database Neon è nuovo e dedicato (requisito U05).

## Limiti noti

1. **Assistente AI non attivo online.** Su Vercel non c'è `ANTHROPIC_API_KEY`, e Ollama esiste solo in locale. Le pagine dell'assistente mostrano i modelli come "non disponibili", come previsto (C07). Quando lo studente aggiungerà la chiave servirà un nuovo deploy; poi si eseguiranno gli scenari con Haiku 5.5, completando anche la FASE 07 e il confronto dei costi.
2. **PostgreSQL 18 su Neon, 17 in locale.** Neon ha creato il database con la versione 18.7. I test automatici girano sulla 17.12 in Docker, mentre migrazioni, seed e uso reale sono stati provati sulla 18. Da allineare nella FASE 14: immagine Docker 18 e un giro completo dei test.
3. **Deploy dalla riga di comando.** Il progetto Vercel non è collegato al repository GitHub: ogni pubblicazione si fa con `vercel deploy --prod`, passando il commit in `GIT_SHA`. Il collegamento per il deploy automatico a ogni push è facoltativo e richiede di autorizzare l'app di Vercel su GitHub.
4. **Cron non ancora eseguito.** È registrato, ma la prima esecuzione automatica avverrà alle 03:00 UTC.
5. **Nessun dominio personalizzato.** Si usa l'indirizzo assegnato da Vercel.
