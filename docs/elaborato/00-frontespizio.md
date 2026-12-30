# Integrazione di un AI agent nel sistema informativo di un'impresa

## Sviluppo di un server MCP e del relativo harness agentico per NovaDesk S.r.l.

**Project Work — Traccia PW 26**

Corso di Laurea in Informatica per le Aziende Digitali (L-31) · Tema 1: La digitalizzazione dell'impresa

**Studente:** [Nome Cognome] · **Matricola:** [numero]

**Docente:** [Nome Cognome]

**Anno accademico:** [2026/2027]

**Applicazione online:** https://ai-business-agent-lime.vercel.app (accesso libero, senza codice)

**Repository:** github.com/MikeGiglio/ai-business-agent (privato; accesso su richiesta) · versione `0.15.1`

> NovaDesk S.r.l. è un'impresa **interamente fittizia**: il nome è stato verificato e non corrisponde a imprese reali. Persone, aziende, prodotti e ordini sono dati sintetici generati da un programma.

## Sommario

L'elaborato descrive **AI Business Agent**, un assistente basato su un modello linguistico che lavora nel gestionale di NovaDesk, impresa fittizia che vende tecnologia per l'ufficio. Aiuta gli operatori di back-office nell'**evasione degli ordini e nella gestione del magazzino**: risponde a domande su prodotti, giacenze, clienti, ordini e vendite, e prepara ordini, annullamenti e rettifiche che esegue solo dopo l'approvazione dell'operatore.

Il sistema ha tre parti: una base dati PostgreSQL con dati sintetici; un **server MCP** in TypeScript con 10 tool (7 di lettura, 3 di scrittura); un **harness agentico scritto a mano**, senza framework, con condizioni di arresto, gestione degli errori, conferma umana, log strutturato e fornitore del modello intercambiabile.

La verifica comprende 18 scenari eseguiti tre volte con un modello locale gratuito, 172 test automatici e 15 test end-to-end. **Nessuna scrittura è avvenuta senza approvazione**; i fallimenti osservati sono errori del modello, analizzati nel capitolo 8 con costi e benefici.
