# Appendici

## Appendice A — Installazione, esecuzione e riproducibilità

**Online, senza installare nulla.** Aprire https://ai-business-agent-lime.vercel.app e inserire il codice demo fornito dallo studente. Ogni accesso crea una sessione isolata con i propri dati.

**In locale.** La guida completa è `docs/01-architettura/installazione.md`, verificata nella FASE 14 con un'installazione da una cartella vuota. In sintesi:

```powershell
git clone https://github.com/MikeGiglio/ai-business-agent.git
cd ai-business-agent
npm install
Copy-Item .env.example .env.local      # poi compilare i segreti indicati nel file
npm run db:up                          # PostgreSQL 18 in Docker, porta 55432
npm run db:setup                       # migrazioni e dati sintetici
npm run dev                            # http://localhost:3210
```

Requisiti: Node.js 24, Docker Desktop, Git; facoltativi Ollama con `qwen3.5:4b` e Google Chrome per i test end-to-end.

**Comandi per riprodurre i risultati di questo elaborato:**

| Risultato | Comando |
|---|---|
| Test automatici (unitari, integrazione) | `npm run check`, `npm run test:integration` |
| Test end-to-end | `npm run build`, `npm run start`, poi `npm run test:e2e` |
| Esecuzione dei 18 scenari | `npm run scenarios -- --provider ollama --model qwen3.5:4b --repeat 3` |
| Tabella degli esiti dalla base dati | `npm run scenarios -- --provider ollama --model qwen3.5:4b --report` |
| Stima dei costi (capitolo 8) | `npm run costs:projection` |
| Documentazione dei tool (appendice B) | `npm run docs:tools` |
| Schema ER completo | `npm run docs:er` |
| Immagini dei diagrammi per l'elaborato | `node scripts/render-diagrams.mjs` |
| Agente da riga di comando | `npm run agent -- --provider ollama --model qwen3.5:4b` |

**Dove trovare le evidenze nel repository:**

| Evidenza | Percorso |
|---|---|
| Log JSON di ogni esecuzione degli scenari | `docs/evidence/fase-11/esecuzioni/` |
| Tabelle degli esiti | `docs/evidence/fase-11/esiti-*.md` |
| Verifica "nessuna scrittura senza approvazione" | `docs/evidence/fase-11/verifica-nessuna-scrittura-non-autorizzata.md` |
| Schermate dei test end-to-end | `docs/evidence/fase-11/e2e/` |
| Installazione pulita e controlli di sicurezza | `docs/evidence/fase-14/` |
| Stima dei costi | `docs/evidence/fase-15/stima-costi.md` |
| Report di ogni fase | `docs/report/FASE-XX.md` |
| Matrice di conformità ai requisiti | `docs/00-requisiti/matrice-conformita.md` |
| Decisioni architetturali | `docs/adr/README.md` |
| Registro d'uso dell'AI | `docs/ai-usage/registro-attivita.md` |

## Appendice B — Documentazione completa dei tool

La documentazione che segue è **generata dal codice** (`npm run docs:tools`) a partire dal registro dei tool del server MCP. Per ogni tool riporta la descrizione vista dal modello, gli effetti sui dati, le annotazioni MCP, un esempio di invocazione e gli schemi JSON di ingresso e di uscita.

<!-- includi: docs/tools/README.md -->

## Appendice C — Stima dei costi per scenario (tabella completa)

<!-- includi: docs/evidence/fase-15/stima-costi.md -->

## Appendice D — Glossario

| Termine | Significato |
|---|---|
| Agente (AI agent) | Programma in cui un modello linguistico decide quali azioni compiere (quali tool chiamare) per raggiungere un obiettivo |
| Harness | Il programma che esegue il ciclo dell'agente: chiama il modello, controlla ed esegue i tool, applica limiti e conferme, registra i passi |
| MCP (Model Context Protocol) | Protocollo aperto con cui un'applicazione espone tool e dati ai modelli linguistici |
| Tool | Funzione esposta al modello, con nome, descrizione e schema dei parametri |
| Tool call | Richiesta del modello di eseguire un tool con certi parametri |
| Human-in-the-loop | Intervento umano obbligatorio in un punto del processo; qui la conferma prima delle scritture |
| Token | Unità di testo con cui i modelli misurano ingresso e uscita, e su cui si calcola il costo |
| JSON Schema | Formato standard per descrivere la struttura di dati JSON; usato per i parametri dei tool |
| Idempotenza | Proprietà di un'operazione che, ripetuta, produce lo stesso effetto di una sola esecuzione |
| Lease | "Prestito" con scadenza che assegna a un solo processo il diritto di far avanzare un'esecuzione |
| Prompt injection | Tentativo di far eseguire al modello istruzioni nascoste nei dati che legge |
| SSE (Server-Sent Events) | Tecnica con cui il server invia al browser eventi in tempo reale su una connessione HTTP |
| Serverless | Modello di esecuzione in cui il codice gira in funzioni avviate su richiesta, senza un server sempre acceso |
