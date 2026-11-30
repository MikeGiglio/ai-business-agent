# Analisi della traccia universitaria — PW 26

**Corso:** Informatica per le Aziende Digitali (L-31) · **SSD:** INF/01, ING-IND/35 · **Tema 1:** La digitalizzazione dell'impresa
**Traccia PW 26:** Integrazione di AI agent nel sistema informativo di un'impresa: sviluppo di un server MCP (Model Context Protocol) e del relativo harness agentico.
**Fonte:** documento ufficiale fornito dallo studente (2 pagine), analizzato integralmente il 30/11/2026.

> Il settore ING-IND/35 (economico-gestionale) rende obbligatoria nei fatti una parte solida su processo aziendale, costi e benefici: non è un'appendice.

## 1. Obiettivi formativi

| ID | Lo studente sarà in grado di… |
|---|---|
| O1 | progettare e implementare un semplice sistema informativo aziendale con base dati popolata da dati sintetici realistici |
| O2 | sviluppare un server MCP in un linguaggio a oggetti (Python, Java, TypeScript…) che esponga funzionalità come tool descritti da uno schema dei parametri |
| O3 | implementare un harness agentico: ciclo (richiesta al modello, invocazione dei tool, restituzione dei risultati, condizioni di arresto), gestione degli errori, tracciamento delle operazioni |
| O4 | integrare un LLM tramite un livello di astrazione dal fornitore, **privilegiando modelli locali o servizi con piano gratuito** |
| O5 | verificare l'agente su scenari strutturati e valutarne criticamente limiti, costi e benefici per l'impresa |

## 2. Requisiti obbligatori del software

| ID | Requisito |
|---|---|
| A0 | Selezionare un'impresa e un processo, individuando i compiti che l'agente svolge per conto degli utenti (clienti, operatori, personale interno) |
| A1 | Back-end semplice con base dati relazionale popolata con dati sintetici |
| A2 | Server MCP con **almeno 4 tool**, di cui **almeno 1 con effetti di scrittura** |
| A3 | Harness agentico con interfaccia minimale (**riga di comando o web**) che **si connette al server MCP** |
| H1 | Ciclo di esecuzione con **numero massimo di iterazioni** e **condizioni di arresto esplicite** |
| H2 | Gestione dei tool **non disponibili**, **falliti** o invocati con **parametri non validi** |
| H3 | **Richiesta di conferma all'utente** prima dei tool con effetti di scrittura (human-in-the-loop) |
| H4 | **Log strutturato di ogni passo**: richieste al modello, tool invocati, parametri, risultati, token consumati |
| H5 | Livello di astrazione che permette di **sostituire il modello** senza modificare il resto del codice |

## 3. Vincoli

| Tipo | Contenuto |
|---|---|
| Ammesso | SDK ufficiali MCP, librerie client dei fornitori di modelli |
| **Vietato** | Framework agentici che forniscono il ciclo già pronto ("es. LangChain, LangGraph, CrewAI, AutoGen"). L'elenco è esemplificativo: per analogia sono esclusi anche il ciclo con tool del Vercel AI SDK, OpenAI Agents SDK, Anthropic Tool Runner e Claude Agent SDK, LlamaIndex/Mastra/Semantic Kernel agents e i **connettori MCP ospitati dai provider** (in quel caso è il fornitore a chiamare il server MCP, non il nostro harness) |
| Consigliato | Modelli locali (es. Ollama) o servizi con piano gratuito |
| **Vietato** | Dati personali reali, dati aziendali riservati |
| Vincolo dello studente | Niente SQLite come database principale |

## 4. Contenuti obbligatori del rapporto

| ID | Contenuto |
|---|---|
| D1 | Contesto dell'organizzazione, processo selezionato, motivi per cui un agente può migliorarlo |
| D2 | Diagramma dei casi d'uso, diagramma delle classi **del server MCP e dell'harness**, diagramma di sequenza **di un ciclo agentico completo con almeno un'invocazione di tool** (UML); schema della base dati (ER) |
| D3 | Documentazione dei tool: nome, descrizione, schema dei parametri di **ingresso e di uscita**, effetti sui dati, esempio di invocazione |
| D4 | Codice di back-end, server MCP e harness su repository Git, con README di installazione ed esecuzione |
| D5 | Resoconto del processo di sviluppo, con descrizione dettagliata degli snippet più interessanti (**obbligatori: il ciclo agentico e almeno un tool**) e **indicazione dell'uso di assistenti AI** per programmazione e stesura dell'elaborato |
| D6 | Test funzionale su **almeno 10 scenari** (richiesta in linguaggio naturale, esito atteso, esito ottenuto), con situazioni anomale (**richiesta ambigua o fuori ambito, errore di un tool, conferma negata**), documentati con **estratti di log e screenshot** |
| D7 | Analisi critica: errori osservati, **stima dei costi di esercizio (token per scenario)**, benefici attesi per l'impresa |

## 5. Diagrammi obbligatori

1. Casi d'uso (UML) · 2. Classi del server MCP e dell'harness (UML) · 3. Sequenza di un ciclo completo con ≥ 1 tool (UML) · 4. Schema ER.

## 6. Riproducibilità e dichiarazione AI

- Repository Git + README con installazione ed esecuzione; dati sintetici rigenerabili.
- Dichiarazione dell'uso di assistenti AI sia per il codice sia per l'elaborato (dentro D5).

## 7. Lacune del documento (da chiarire con il docente)

1. La **rubrica di valutazione** è citata ma **non allegata**.
2. Non sono indicati numero di pagine, formato e scadenza.
3. Pubblicazione online, modalità demo, interfaccia avanzata e BPMN **non sono richiesti**: nel progetto sono funzionalità aggiuntive.
4. "Privilegiando modelli locali o gratuiti" è una preferenza, non un obbligo: viene comunque soddisfatta con Ollama locale e Gemini (piano gratuito), testati come il modello principale.
