# Installazione da zero

Questa guida porta da un PC vuoto all'app funzionante, prima **in locale** e poi **online**. Ogni comando è uno di quelli definiti in `package.json`.

> **Il docente non deve installare nulla.** Basta aprire https://ai-business-agent-lime.vercel.app e premere **Entra nella demo**. Questa guida serve a chi vuole eseguire o modificare il progetto.

## 1. Prerequisiti

| Strumento | Versione | A cosa serve |
|---|---|---|
| Node.js | 24 (`engines: >=24 <25`, file `.nvmrc`) | app, script e test |
| Docker Desktop | recente | PostgreSQL 18 locale nel container `aba-postgres` |
| Git | recente | codice e storia delle fasi (tag `fase-XX`) |
| Ollama | facoltativo | modello locale gratuito `qwen3.5:4b` |
| Google Chrome | facoltativo | test end-to-end (Playwright usa il Chrome installato) |

> **Guida verificata** il 01/12/2026 (FASE 14) con un'installazione da zero in una cartella nuova: `npm install` 42 s, database vuoto, 171 test Vitest, build e 14 test end-to-end superati. Dettagli in `docs/evidence/fase-14/installazione-pulita.md`.

Nessuna chiave AI è obbligatoria: senza chiavi il gestionale, il server MCP, i log e la documentazione funzionano, e l'assistente risulta "non disponibile" (correzione C07).

## 2. Codice e dipendenze

```powershell
git clone https://github.com/MikeGiglio/ai-business-agent.git
```
```powershell
cd ai-business-agent
```
```powershell
npm install
```

Il repository è **privato**: per clonarlo serve l'accesso concesso dal proprietario.

## 3. Configurazione locale

```powershell
Copy-Item .env.example .env.local
```

Apri `.env.local` e compila:

1. **segreti casuali**: `MCP_TOKEN_SECRET` e `SESSION_PEPPER`, almeno 32 caratteri. Il comando per generarli è scritto nel file:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```
2. **codice demo**: `DEMO_BOOTSTRAP_CODE`, a scelta; serve solo con `DEMO_OPEN_ACCESS=false`. Nel database finisce solo l'hash;
3. **amministratore** (facoltativo): `ADMIN_EMAIL` e `ADMIN_PASSWORD_HASH`, generato con:
   ```powershell
   npm run admin:hash -- "una-password-lunga-almeno-12-caratteri"
   ```
4. **chiavi AI** (facoltative): `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`.

Gli URL del database (`DATABASE_URL`, `TEST_DATABASE_URL`) sono già pronti per il container locale.

## 4. Database locale

```powershell
npm run db:up
```
Avvia PostgreSQL 18 sulla porta **55432**, con i database `aba` (sviluppo) e `aba_test` (test di integrazione).

```powershell
npm run db:setup
```
Applica le migrazioni e inserisce i dati condivisi: 8 categorie, 60 prodotti, 120 clienti e il catalogo dei modelli AI. Il magazzino e i 240 ordini di base nascono **per ogni sessione demo**, al primo accesso con il codice: così ogni sessione ha i suoi dati.

## 5. Avvio

```powershell
npm run dev
```

Apri http://localhost:3210 e premi **Entra nella demo**. La porta 3210 è dedicata al progetto.

## 6. Modello locale (facoltativo)

1. Installa Ollama da https://ollama.com.
2. Scarica il modello usato nelle prove:
   ```powershell
   ollama pull qwen3.5:4b
   ```
3. Lascia `OLLAMA_HOST=http://127.0.0.1:11434` in `.env.local`.
4. Controlla quali modelli risultano utilizzabili:
   ```powershell
   npm run models:check
   ```

Nell'Assistente AI scegli "Ollama · qwen3.5:4b". Il costo è 0 $.

## 7. Controlli e test

| Comando | Cosa verifica | Serve |
|---|---|---|
| `npm run check` | lint (con il divieto dei framework agentici), tipi, dipendenze vietate, test unitari | — |
| `npm run test:integration` | 116 test su PostgreSQL reale (database `aba_test`) | `npm run db:up` |
| `npm run test:e2e` | 15 test dell'interfaccia con Playwright, senza chiamare modelli | Chrome + `npm run build` e `npm run start` |
| `npm run mcp:smoke` | chiamate HTTP reali al server MCP | `npm run dev` |
| `npm run api:smoke` | API web: sessione, streaming, conferma umana, sicurezza | `npm run dev` |
| `npm run scenarios -- --provider ollama --model qwen3.5:4b --repeat 3` | i 18 scenari con un modello reale; salva le evidenze | `npm run dev` + Ollama |
| `npm run docs:plantuml` | riesporta in SVG i casi d'uso (invia il testo del diagramma al server pubblico di PlantUML) | Internet |

## 8. Agente da riga di comando

```powershell
npm run agent -- --provider ollama --model qwen3.5:4b
```

È lo stesso harness usato dalla web app. Le scritture chiedono conferma nel terminale: rispondi `s` per approvare o `N` per rifiutare.

## 9. Pubblicazione online

I passi per Vercel e Neon sono nella sezione **Pubblicazione** del [README](../../README.md). Le motivazioni sono nell'ADR-024 e la spiegazione nella guida didattica 10.

## 10. Problemi frequenti

| Sintomo | Causa probabile | Soluzione |
|---|---|---|
| `TEST_DATABASE_URL non impostata` | manca la variabile in `.env.local` | copiala da `.env.example` |
| la porta 55432 è occupata | un altro Postgres usa la stessa porta | ferma l'altro servizio o cambia la porta in `compose.yaml` e negli URL |
| l'assistente dice "non disponibile" | nessuna chiave AI e Ollama spento | avvia Ollama oppure aggiungi una chiave |
| "La sessione è scaduta o non è valida" | sessione demo scaduta o database reinizializzato | premi di nuovo **Entra nella demo** |
| i diagrammi Mermaid restano vuoti in `npm run dev` | limite noto in sviluppo (FASE 09) | usa `npm run build` e poi `npm run start` |
| avevi già il database con PostgreSQL 17 (prima della FASE 14) | la 18 usa un volume nuovo (`aba_pgdata18`); il vecchio resta intatto ma non viene più letto | `npm run db:setup` crea dati nuovi; per tenere i vecchi: `pg_dump` dal container 17 e `pg_restore` nel 18 (procedura nel report FASE 14) |
