# 2. Requisiti e architettura

## 2.1 Requisiti

I requisiti vengono dalla traccia e sono raccolti nella **matrice di conformità** del repository (`docs/00-requisiti/matrice-conformita.md`). La matrice è un documento vivo, aggiornato alla fine di ogni fase: per ogni requisito dice dove è implementato, come è verificato e dove è documentato.

| Requisito della traccia | Come è soddisfatto | Capitolo |
|---|---|---|
| A1 Back-end con base dati relazionale e dati sintetici | PostgreSQL 18, 26 tabelle, generatore deterministico | 2, 3 |
| A2 Server MCP con almeno 4 tool, almeno 1 di scrittura | 10 tool: 7 di lettura, 3 di scrittura | 4 |
| A3 Harness con interfaccia a riga di comando o web | Entrambe: assistente web e `npm run agent` | 5 |
| H1 Massimo di iterazioni e condizioni di arresto | 13 motivi di arresto espliciti | 5.3 |
| H2 Tool assenti, falliti o con parametri non validi | Validazione nell'harness (Ajv) e nel server (Zod), codici d'errore | 5.4 |
| H3 Conferma prima delle scritture | Anteprima del server, sospensione, token monouso | 5.5 |
| H4 Log strutturato di ogni passo | Tre registri collegati da un identificativo di correlazione | 5.6 |
| H5 Sostituzione del modello | Interfaccia `ModelProvider` e 5 implementazioni | 5.7 |

Lo studente ha aggiunto requisiti propri:
- applicazione pubblicata online, così il docente non deve installare nulla;
- accesso con codice demo e sessioni isolate;
- budget mensile per i modelli a pagamento;
- interfaccia in italiano;
- Test Center per rieseguire gli scenari;
- diagrammi e documentazione consultabili nella piattaforma.

## 2.2 Scelte architetturali

Le decisioni sono documentate in 25 *Architecture Decision Record* (`docs/adr/README.md`). Le più importanti:

1. **Monolite modulare (ADR-001).** Un solo repository e un solo progetto pubblicato, ma con moduli separati da regole verificate dal linter. L'harness non può importare i servizi di business né il codice del server MCP: per leggere o scrivere dati **deve** passare dal protocollo MCP su HTTP, come farebbe un client esterno. È il modo più semplice per dimostrare che l'harness è davvero un *client* MCP e non una scorciatoia.
2. **Server MCP senza stato (ADR-002).** Ogni richiesta HTTP crea un server MCP nuovo, autenticato da un token firmato di breve durata. Questo modello funziona bene su piattaforme serverless dove le istanze nascono e muoiono.
3. **Ciclo agentico scritto a mano (ADR-003).** È l'oggetto della valutazione. Si usano solo il client ufficiale MCP e i client "nudi" dei fornitori; la regola ESLint `no-restricted-imports` blocca i pacchetti dei framework agentici.
4. **Doppia difesa sulle scritture (ADR-006).** L'harness sospende l'esecuzione e chiede la conferma. Il server, indipendentemente, rifiuta qualsiasi scrittura priva di un token di conferma valido. Anche una chiamata diretta al server MCP non può quindi modificare i dati.
5. **Modelli configurati nella base dati (C06).** Identificativo, listino prezzi, fonte del prezzo, data di verifica e opzioni di ogni modello stanno nella tabella `ai_models`, non nel codice.

## 2.3 Componenti

![Architettura dei componenti](img/architettura.png)

*Figura 2.1 — Architettura dei componenti (sorgente `docs/diagrams/architettura.mmd`, qui disposto dall'alto in basso per la stampa).*

| Componente | Responsabilità | Cartella |
|---|---|---|
| Interfaccia web | 14 sezioni in italiano: panoramica, ordini, prodotti, magazzino, clienti, assistente AI, log, strumenti MCP, Test Center, architettura, documentazione, impostazioni | `src/app`, `src/components` |
| Business Services | Logica di dominio: prodotti, magazzino, clienti, ordini, vendite, audit. Usati sia dal gestionale manuale sia dal server MCP | `src/server/services` |
| Server MCP | Espone i 10 tool con schemi di ingresso e uscita; anteprima e conferma delle scritture | `src/server/mcp-server` |
| Client MCP | Scoperta dei tool e chiamate, con timeout e normalizzazione degli errori | `src/server/mcp-client` |
| Harness agentico | Ciclo, validazione, arresto, conferma, budget, log | `src/server/harness` |
| Fornitori dei modelli | Adattatori verso Anthropic, OpenAI/Gemini, Ollama e un modello simulato per i test | `src/server/providers` |
| Base dati | PostgreSQL con migrazioni versionate (Drizzle ORM) | `src/server/db`, `drizzle/` |

## 2.4 Tecnologie

| Livello | Tecnologia | Versione |
|---|---|---|
| Linguaggio | TypeScript (modalità `strict`) | 6.0 |
| Applicazione web e API | Next.js, React | 16.4, 19 |
| Base dati | PostgreSQL (Neon in produzione, Docker in locale) | 18.7 |
| Accesso ai dati | Drizzle ORM, driver `pg` | 0.45 |
| Protocollo dei tool | SDK ufficiale MCP per TypeScript (versione di protocollo `2026-07-28`) | 2.4.0 |
| Validazione | Zod nel server, Ajv (JSON Schema 2020-12) nell'harness | 4, 8 |
| Modelli | `@anthropic-ai/sdk`, `openai` (anche per Gemini), `ollama` | 1.14, 7.65, 0.6 |
| Test | Vitest (unitari e di integrazione), Playwright (end-to-end) | — |
| Pubblicazione | Vercel (regione Francoforte), Neon (piano gratuito), GitHub privato | — |

Il server MCP usa lo **stesso** codice di dominio dell'interfaccia manuale: un ordine creato dall'agente e uno creato a mano passano dalla stessa funzione `OrderService.createOrder` e producono gli stessi movimenti di magazzino.

## 2.5 Pubblicazione

L'applicazione è pubblicata su Vercel (https://ai-business-agent-lime.vercel.app), con una base dati Neon dedicata creata dal Marketplace di Vercel. I costi fissi sono **zero**:
- piano Hobby di Vercel;
- piano gratuito di Neon;
- repository GitHub gratuito.

Alcune scelte sono legate alla sicurezza:
- l'indirizzo con cui l'harness chiama il proprio server MCP viene dalle variabili della piattaforma, mai dall'intestazione `Host` della richiesta, per evitare che una richiesta lo manipoli (*server-side request forgery*);
- i segreti sono generati sul computer dello studente e salvati su Vercel come variabili cifrate: non compaiono né nel repository né nel browser;
- un processo pianificato giornaliero pulisce sessioni scadute, esecuzioni interrotte e prenotazioni di budget scadute.

Senza chiavi dei fornitori cloud l'applicazione funziona comunque: gestionale, server MCP, log e documentazione sono disponibili, e l'assistente si dichiara "non disponibile" invece di generare un errore (correzione C07: *provider giù non significa app giù*).
