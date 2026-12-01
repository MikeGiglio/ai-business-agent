# Integrazione di un AI agent nel sistema informativo di un'impresa

## Sviluppo di un server MCP e del relativo harness agentico per NovaDesk S.r.l.

**Project Work — Traccia PW 26**

Corso di Laurea in Informatica per le Aziende Digitali (L-31) · Tema 1: La digitalizzazione dell'impresa

**Studente:** [Nome Cognome] · **Matricola:** [numero]

**Docente:** [Nome Cognome]

**Anno accademico:** [2026/2027]

**Applicazione online:** https://ai-business-agent-lime.vercel.app (accesso con codice demo)

**Repository:** github.com/MikeGiglio/ai-business-agent (privato; accesso su richiesta) · versione `0.15.0`, tag `fase-15`

> NovaDesk S.r.l. è un'impresa **interamente fittizia**: il nome è stato verificato e non corrisponde a imprese reali. Persone, aziende, prodotti e ordini sono dati sintetici generati da un programma.

## Sommario

Questo elaborato descrive la progettazione, lo sviluppo e la verifica di **AI Business Agent**, un assistente basato su un modello linguistico che lavora dentro il gestionale di NovaDesk, un'impresa fittizia che vende tecnologia per l'ufficio.

L'assistente aiuta gli operatori di back-office nell'**evasione degli ordini e nella gestione del magazzino**. Risponde a domande in linguaggio naturale su prodotti, giacenze, clienti, ordini e vendite. Prepara anche ordini, annullamenti e rettifiche di magazzino, ma non li esegue mai senza l'approvazione esplicita dell'operatore.

Il sistema ha tre parti:
- un **back-end** con una base dati PostgreSQL popolata da dati sintetici;
- un **server MCP** (Model Context Protocol) scritto in TypeScript, che espone 10 tool: 7 di lettura e 3 di scrittura;
- un **harness agentico scritto a mano**, senza framework, che gestisce il ciclo modello → tool → modello.

L'harness gestisce condizioni di arresto esplicite, errori dei tool, conferma umana delle scritture, log strutturato di ogni passo e un livello di astrazione che permette di cambiare fornitore del modello (Anthropic, OpenAI, Google Gemini, Ollama locale) senza modificare il resto del codice.

Il sistema è stato verificato con:
- **18 scenari funzionali** eseguiti tre volte ciascuno con un modello locale gratuito (`qwen3.5:4b` su Ollama);
- 172 test automatici unitari e di integrazione;
- 15 test end-to-end dell'interfaccia.

I controlli dell'harness hanno retto in tutte le esecuzioni: **nessuna scrittura è avvenuta senza approvazione**. I fallimenti osservati sono errori del modello, analizzati nel capitolo 8 insieme ai costi di esercizio stimati e ai benefici attesi per l'impresa.
