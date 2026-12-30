# 2. Requisiti e architettura

## 2.1 Requisiti

I requisiti della traccia sono raccolti nella **matrice di conformità** (`docs/00-requisiti/matrice-conformita.md`), aggiornata a ogni fase.

| Requisito della traccia | Come è soddisfatto |
|---|---|
| A1 Back-end con base dati relazionale e dati sintetici | PostgreSQL 18, 26 tabelle, generatore deterministico |
| A2 Server MCP con almeno 4 tool, almeno 1 di scrittura | 10 tool: 7 di lettura, 3 di scrittura |
| A3 Harness con interfaccia a riga di comando o web | Entrambe: assistente web e `npm run agent` |
| H1 Massimo di iterazioni e condizioni di arresto | 13 motivi di arresto espliciti |
| H2 Tool assenti, falliti o con parametri non validi | Validazione nell'harness (Ajv) e nel server (Zod), codici d'errore |
| H3 Conferma prima delle scritture | Anteprima del server, sospensione, token monouso |
| H4 Log strutturato di ogni passo | Tre registri collegati da un identificativo di correlazione |
| H5 Sostituzione del modello | Interfaccia `ModelProvider` e 5 implementazioni |

Lo studente ha aggiunto: pubblicazione online, accesso libero alla demo con sessioni isolate, budget mensile per i modelli a pagamento, interfaccia in italiano, Test Center, diagrammi e documentazione nella piattaforma.

## 2.2 Scelte architetturali

Le decisioni sono documentate in 25 *Architecture Decision Record* (`docs/adr/README.md`). Le principali:

1. **Monolite modulare (ADR-001).** Un repository, con moduli separati da regole del linter: l'harness non può importare servizi di business né server MCP e **deve** usare il protocollo MCP su HTTP, come un client esterno.
2. **Server MCP senza stato (ADR-002).** Ogni richiesta HTTP crea un server nuovo, autenticato da un token firmato di breve durata: adatto al serverless.
3. **Ciclo agentico scritto a mano (ADR-003).** È l'oggetto della valutazione: la regola ESLint `no-restricted-imports` blocca i framework agentici.
4. **Doppia difesa sulle scritture (ADR-006).** Oltre alla sospensione nell'harness, il server rifiuta ogni scrittura senza token di conferma valido, anche se chiamato direttamente.
5. **Modelli nella base dati (C06).** Identificativo, listino, fonte del prezzo, data di verifica e opzioni stanno nella tabella `ai_models`, non nel codice.

## 2.3 Componenti

![Architettura dei componenti](img/architettura.png)

*Figura 2.1 — Architettura dei componenti (sorgente `docs/diagrams/architettura.mmd`).*

| Componente | Responsabilità |
|---|---|
| Interfaccia web | 14 sezioni in italiano, tra cui assistente AI, log e Test Center |
| Business Services | Logica di dominio, comune a gestionale manuale e server MCP |
| Server MCP | 10 tool con schemi di ingresso e uscita; anteprima e conferma delle scritture |
| Client MCP | Scoperta e chiamata dei tool, timeout, normalizzazione degli errori |
| Harness agentico | Ciclo, validazione, arresto, conferma, budget, log |
| Fornitori dei modelli | Adattatori per Anthropic, OpenAI/Gemini, Ollama e un modello simulato |
| Base dati | PostgreSQL con migrazioni versionate (Drizzle ORM) |

## 2.4 Tecnologie

| Livello | Tecnologia | Versione |
|---|---|---|
| Linguaggio | TypeScript (modalità `strict`) | 6.0 |
| Web e API | Next.js, React | 16.4, 19 |
| Base dati | PostgreSQL (Neon in produzione, Docker in locale) | 18.7 |
| Accesso ai dati | Drizzle ORM, driver `pg` | 0.45 |
| Protocollo dei tool | SDK ufficiale MCP per TypeScript (protocollo `2026-07-28`) | 2.4.0 |
| Validazione | Zod nel server, Ajv (JSON Schema 2020-12) nell'harness | 4, 8 |
| Modelli | `@anthropic-ai/sdk`, `openai` (anche per Gemini), `ollama` | 1.14, 7.65, 0.6 |
| Test | Vitest, Playwright (end-to-end) | — |

## 2.5 Pubblicazione

L'applicazione è su Vercel, regione Francoforte (https://ai-business-agent-lime.vercel.app), con una base dati Neon dedicata. I costi fissi sono **zero**: piano Hobby di Vercel, piano gratuito di Neon, repository GitHub privato gratuito.

L'harness ricava l'indirizzo del proprio server MCP dalle variabili della piattaforma, mai dall'intestazione `Host`, contro la *server-side request forgery*. I segreti sono variabili cifrate su Vercel, fuori da repository e browser. Un processo giornaliero pulisce sessioni, esecuzioni interrotte e prenotazioni di budget scadute. Senza chiavi dei fornitori cloud l'applicazione funziona comunque e l'assistente si dichiara "non disponibile" (correzione C07).
