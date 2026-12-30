# Appendici

## Appendice A — Installazione e riproducibilità

**Online.** Aprire https://ai-business-agent-lime.vercel.app e premere «Entra nella demo». Ogni accesso crea una sessione isolata con i propri dati.

**In locale** (guida completa in `docs/01-architettura/installazione.md`, verificata nella FASE 14 partendo da una cartella vuota). Servono Node.js 24, Docker Desktop e Git; facoltativi Ollama con `qwen3.5:4b` e Google Chrome per i test end-to-end.

```powershell
git clone https://github.com/MikeGiglio/ai-business-agent.git
cd ai-business-agent
npm install
Copy-Item .env.example .env.local      # poi compilare i segreti indicati nel file
npm run db:up                          # PostgreSQL 18 in Docker, porta 55432
npm run db:setup                       # migrazioni e dati sintetici
npm run dev                            # http://localhost:3210
```

| Risultato | Comando |
|---|---|
| Test automatici | `npm run check`, `npm run test:integration`, `npm run test:e2e` |
| Scenari e tabella degli esiti | `npm run scenarios -- --provider ollama --model qwen3.5:4b --repeat 3` (poi `--report`) |
| Stima dei costi | `npm run costs:projection` |
| Documentazione dei tool, schema ER, diagrammi | `npm run docs:tools`, `npm run docs:er`, `node scripts/render-diagrams.mjs` |

Le evidenze sono nel repository: log JSON degli scenari in `docs/evidence/fase-11/`, stima dei costi in `docs/evidence/fase-15/stima-costi.md`, report di ogni fase in `docs/report/`, matrice dei requisiti in `docs/00-requisiti/`, registro d'uso dell'AI in `docs/ai-usage/`.

## Appendice B — Documentazione dei tool

Generata dal registro dei tool del server MCP (`npm run docs:tools`). Qui gli schemi sono in forma breve; gli schemi JSON completi di ingresso e di uscita sono in `docs/tools/README.md` e nella pagina *Strumenti MCP* dell'applicazione.

<!-- includi: docs/tools/SINTESI.md -->

## Appendice C — Glossario

| Termine | Significato |
|---|---|
| Agente | Programma in cui un modello linguistico decide quali tool chiamare per raggiungere un obiettivo |
| Harness | Il programma che esegue il ciclo dell'agente: chiama il modello, controlla ed esegue i tool, applica limiti e conferme, registra i passi |
| MCP | Model Context Protocol: protocollo aperto con cui un'applicazione espone tool e dati ai modelli |
| Tool call | Richiesta del modello di eseguire un tool con certi parametri |
| Human-in-the-loop | Intervento umano obbligatorio; qui la conferma prima delle scritture |
| Token | Unità di testo con cui i modelli misurano ingresso e uscita, e su cui si calcola il costo |
| Idempotenza | Un'operazione ripetuta produce lo stesso effetto di una sola esecuzione |
| Lease | Diritto con scadenza, assegnato a un solo processo, di far avanzare un'esecuzione |
| Prompt injection | Tentativo di far eseguire al modello istruzioni nascoste nei dati che legge |
