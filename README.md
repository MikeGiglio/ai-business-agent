# AI Business Agent

**Project Work 26 — CdS Informatica per le Aziende Digitali (L-31)**
Integrazione di AI agent nel sistema informativo di un'impresa: server **MCP** (Model Context Protocol) e **harness agentico** scritto a mano.

> NovaDesk S.r.l. è un'impresa **interamente fittizia**, creata per questo Project Work. Dati, persone e ordini sono sintetici. Ogni riferimento a imprese reali è casuale.

**Online:** https://ai-business-agent-lime.vercel.app (accesso libero, senza codice).

**Stato:** in sviluppo. Avanzamento per fasi in [`docs/report/`](docs/report/); requisiti e conformità in [`docs/00-requisiti/matrice-conformita.md`](docs/00-requisiti/matrice-conformita.md).

## Cos'è

Un gestionale (prodotti, magazzino, clienti, ordini, vendite) con un **assistente AI** a cui l'operatore chiede in linguaggio naturale, per esempio _"verifica se abbiamo 5 monitor MON-0001 e crea un ordine per CUS-00017"_. Il flusso:

1. l'**harness** chiede al modello quale tool usare;
2. lo esegue sul **server MCP**;
3. per ogni scrittura **chiede conferma** all'utente;
4. registra ogni passo, i token e i costi.

| Componente          | Tecnologia                                                                        |
| ------------------- | --------------------------------------------------------------------------------- |
| Web app e API       | Next.js 16.4, React 19, TypeScript 6 (strict), Tailwind 4, shadcn/ui              |
| Database            | PostgreSQL 18 (Neon in produzione, Docker in locale), Drizzle ORM 0.45         |
| Server e client MCP | `@modelcontextprotocol/server` / `client` 2.4 (protocollo 2026-07-28)             |
| Modelli             | Claude Haiku 5.5 (principale), Claude Sonnet 5.5, OpenAI, Gemini, Ollama (locale) |
| Test                | Vitest, Playwright                                                                |

## Avvio in locale (sviluppo)

**Prerequisiti:** Node.js 24, Docker Desktop. Facoltativo: Ollama per il modello locale.

1. Installa le dipendenze:
   ```powershell
   npm install
   ```
2. Crea la configurazione locale e compila i segreti (le istruzioni sono dentro il file):
   ```powershell
   Copy-Item .env.example .env.local
   ```
3. Avvia PostgreSQL 18 (container dedicato `aba-postgres` sulla porta 55432):
   ```powershell
   npm run db:up
   ```
4. Avvia l'applicazione su http://localhost:3210:

   ```powershell
   npm run dev
   ```

5. La prima volta, crea tabelle e dati sintetici:
   ```powershell
   npm run db:setup
   ```

### Usare l'interfaccia

Apri http://localhost:3210 e premi **Entra nella demo**. Con `DEMO_OPEN_ACCESS=false` in `.env.local` serve invece il codice demo (`DEMO_BOOTSTRAP_CODE`). Ogni accesso crea una sessione isolata con i dati iniziali. Sezioni:

- **Gestionale:** Panoramica, Ordini, Prodotti, Magazzino, Clienti;
- **Agente:** Assistente AI, Log dell'agente, Strumenti MCP, Test Center;
- **Progetto:** Architettura, Documentazione;
- **Impostazioni.**

### Provare l'agente senza interfaccia grafica

Con `npm run dev` attivo:

- CLI interattiva con il modello locale:
  ```powershell
  npm run agent -- --provider ollama --model qwen3.5:4b
  ```
- prova delle API web (sessione demo, streaming, conferma umana, controlli di sicurezza):

  ```powershell
  npm run api:smoke
  ```

- esportazione in JSON delle ultime esecuzioni dell'agente (evidenze):

  ```powershell
  npm run logs:export -- --latest 5
  ```

- scenari di test con un modello reale (evidenze in `docs/evidence/fase-11/`):
  ```powershell
  npm run scenarios -- --provider ollama --model qwen3.5:4b --repeat 3
  ```
- test end-to-end dell'interfaccia (usa il Chrome installato, non chiama modelli):
  ```powershell
  npm run test:e2e
  ```

Le API dell'assistente sono descritte in [`docs/didattica/06-conferme-e-sicurezza.md`](docs/didattica/06-conferme-e-sicurezza.md). Le istruzioni complete, compresi Ollama e i problemi frequenti, sono in [`docs/01-architettura/installazione.md`](docs/01-architettura/installazione.md).

## Pubblicazione (Vercel + Neon)

L'app è pubblicata sul progetto Vercel `ai-business-agent` (team MG Production, regione `fra1`), con un database Neon dedicato creato dal Marketplace di Vercel. Scelte e motivazioni: ADR-024; verifica: [`docs/evidence/fase-12/verifica-deploy.md`](docs/evidence/fase-12/verifica-deploy.md).

Prerequisito: progetto collegato una volta con `npx vercel@latest link`, che crea la cartella `.vercel/`, ignorata da git.

1. Genera i segreti di produzione mancanti. Restano in `.env.deploy.local`, ignorato da git (non `.env.production.local`, che Next.js caricherebbe da solo anche in locale), e non vengono mai stampati:
   ```powershell
   npm run prod:env
   ```
2. (Facoltativo) Imposta l'amministratore. La password non si vede mentre la scrivi e viene salvato solo l'hash:
   ```powershell
   npm run prod:env -- --admin
   ```
3. Invia le variabili a Vercel:
   ```powershell
   npm run prod:env -- --push
   ```
4. Aggiungi la chiave di un fornitore AI. Il comando la chiede da terminale; non scriverla in nessun file:
   ```powershell
   npx vercel@latest env add ANTHROPIC_API_KEY production
   ```
5. Copia gli URL del database creati dall'integrazione Neon in `.env.vercel.local`, ignorato da git. Bastano le righe `DATABASE_URL` e `DATABASE_URL_UNPOOLED`. Poi applica migrazioni e dati sintetici:
   ```powershell
   npm run db:migrate -- --prod
   ```
   ```powershell
   npm run db:seed -- --prod
   ```
6. Pubblica, dichiarando il commit:
   ```powershell
   npx vercel@latest deploy --prod --env GIT_SHA=$(git rev-parse HEAD)
   ```

Ogni nuova variabile d'ambiente vale dal deploy successivo. Senza chiavi AI l'app funziona lo stesso: l'assistente risulta solo "non disponibile".

## Controlli di qualità

```powershell
npm run check
```

Il comando esegue, in ordine:

- lint, con le regole che **vietano i framework agentici** e i confini tra moduli;
- controllo dei tipi;
- controllo delle dipendenze vietate;
- test unitari.

Per i test con il database reale:

```powershell
npm run test:integration
```

## Documentazione

[`docs/`](docs/README.md): requisiti, architettura, ADR, diagrammi, **guida didattica**, registro dell'uso di assistenti AI, report di fase.

## Uso di assistenti AI

Il progetto è sviluppato con l'assistenza di Claude Code (Anthropic), come documentato in [`docs/ai-usage/registro-attivita.md`](docs/ai-usage/registro-attivita.md). I commit prodotti con l'assistente riportano `Co-Authored-By: Claude Opus 5.5`.
