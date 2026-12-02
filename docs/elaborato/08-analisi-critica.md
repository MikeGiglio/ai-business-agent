# 8. Analisi critica

## 8.1 Errori osservati

**1. Errori del modello**, dai log delle esecuzioni non superate.

| Errore | Scenari | Frequenza | Effetto |
|---|---|---|---|
| Chiede "confermi?" in chat invece di proporre il tool | TS-06, TS-07 | 3 su 6 | L'operatore deve ripetere la richiesta |
| Chiede chiarimenti senza consultare i dati | TS-11 | 2 su 3 | Risposta meno utile |
| Esegue un compito fuori ambito | TS-12 | 1 su 3 (1 su 4 con l'esecuzione successiva) | Regola del prompt violata |
| **Inventa dati** | TS-14 | 1 su 3 | Giacenze e clienti inventati: l'errore più grave |
| Imprecisioni nel testo finale | vari | sporadiche | Nome di cliente sbagliato, spiegazioni confuse |

La causa comune è che un modello da 4 miliardi di parametri **segue poco le regole del prompt di sistema**. Forzarlo nel codice (per esempio trasformando "confermi" in una tool call) avrebbe nascosto i limiti invece di misurarli.

**2. Errori nostri, corretti:** la ricerca prodotti richiedeva tutte le parole ("monitor 27 pollici" non trovava nulla); due asserzioni rifiutavano `1.960,42` e `€47.694`, corretti; la descrizione di `low_stock` non diceva che gli esauriti sono esclusi, e il modello elencava 3 prodotti sotto il punto di riordino invece di 6. **Le descrizioni dei tool fanno parte del software** e vanno testate.

**3. Difetti dalla revisione del codice** (FASE 14), nessuno di gravità alta, tutti corretti: l'uscita non invalidava la sessione sul server; il codice demo non era sostituibile; mancavano la CSP e la regola contro le query SQL costruite a mano.

**Cosa ha retto sempre:** in 116 esecuzioni, nessuna scrittura senza approvazione, nessun dato di altre sessioni, nessuna istruzione ostile eseguita, nessun limite superato. **La sicurezza di un agente deve stare nell'harness e nel server, non nella buona volontà del modello.**

## 8.2 Costi di esercizio

I token **misurati** con il modello locale sono moltiplicati per i listini cloud (verificati il 30/11/2026); ogni riga è la media delle esecuzioni della revisione attuale (`docs/evidence/fase-15/stima-costi.md`).

| Scenario | Token in | Token out | Claude Haiku 5.5 | Claude Sonnet 5.5 | Gemini 3.8 Flash (a pagamento) |
|---|---|---|---|---|---|
| TS-06 Ordine con conferma | 6.877 | 222 | 0,0008 $ | 0,0160 $ | 0,0060 $ |
| TS-07 Conferma negata | 9.955 | 224 | 0,0011 $ | 0,0221 $ | 0,0083 $ |
| TS-13 Errore di un tool | 8.555 | 173 | 0,0009 $ | 0,0188 $ | 0,0071 $ |
| **Media dei 18 scenari** | **6.138** | **203** | **0,0007 $** | **0,0143 $** | **0,0054 $** |

*Estratto: la tabella completa, per tutti gli scenari e tutti i modelli, è in `docs/evidence/fase-15/stima-costi.md`.*

Dominano i token d'ingresso: a ogni iterazione il modello rilegge istruzioni, conversazione e schemi dei tool. Le anomalie (TS-07, TS-13) richiedono più iterazioni e costano di più. Fra Haiku 5.5 e Sonnet 5.5 c'è un fattore 20.

**Proiezione mensile** (22 giorni lavorativi):

| Richieste al giorno | Al mese | Haiku 5.5 | Sonnet 5.5 | Gemini 3.8 Flash | Modello locale |
|---|---|---|---|---|---|
| 50 | 1.100 | 0,79 $ | 15,73 $ | 5,90 $ | 0 $ |
| 200 | 4.400 | 3,15 $ | 62,93 $ | 23,60 $ | 0 $ |

Con Haiku 5.5 anche un uso intenso resta sotto il budget configurato di 10 $; i costi fissi sono zero (piani gratuiti) finché l'uso è dimostrativo. Limiti della stima: token contati dal tokenizzatore di Qwen, iterazioni che cambiano con il modello, cache dei prompt non considerata.

## 8.3 Benefici attesi per l'impresa

| Beneficio | Evidenza | Condizione |
|---|---|---|
| Risposte rapide | Agente tra 1,9 e 7,3 s per scenario | Confronto manuale (8.4) |
| Controlli prima delle scritture | Anteprima del server; conferma invalidata se i dati cambiano | — |
| Tracciabilità | Ordine collegato a conferma, tool e log | — |
| Costi bassi | 0,0007 $ per richiesta media con Haiku 5.5 | Da misurare con la chiave |
| Uso da parte di non esperti | Domande in linguaggio naturale | Formazione sui limiti (8.1) |

Restano **costi nascosti** (verificare, ripetere, riconoscere i dati inventati), alti con il modello da 4B: 7 esecuzioni su 54 fallite.

## 8.4 Confronto con il lavoro manuale

> **Parte da completare a cura dello studente.** I tempi manuali non possono essere stimati o inventati: vanno misurati.

**Procedura.** Svolgere TS-01…TS-05 **dalle pagine del gestionale**, senza assistente, cronometrando dalla domanda alla risposta; 3 misure per scenario, annotando media e correttezza. Tempi dell'agente: media di 3 esecuzioni reali, modello già caricato.

| Scenario | Compito | Tempo agente (misurato) | Tempo manuale (da misurare) | Note |
|---|---|---|---|---|
| TS-01 | Monitor da 27" disponibili | 5,4 s | … s | |
| TS-02 | Disponibilità di 5 MON-0001 | 2,2 s | … s | |
| TS-03 | Dettaglio dell'ordine ORD-2026-00042 | 4,8 s | … s | |
| TS-04 | Ordini di CUS-00017 negli ultimi 3 mesi | 6,6 s | … s | |
| TS-05 | Vendite di settembre 2026 per categoria | 7,3 s | … s | |

Scheda per la misura: `docs/elaborato/prova-cronometrata.md`.

## 8.5 Limiti e sviluppi futuri

1. **Un solo modello provato:** il confronto con Haiku 5.5 e Gemini richiede le chiavi dei fornitori.
2. **Affidabilità.** Per l'uso reale serve un modello più grande o cloud.
3. **Rilievi minori aperti** (FASE 14): il Test Center non conta nel tetto di spesa della sessione (restano i tetti per codice e globale); l'IP del client è affidabile solo dietro Vercel; i tool di lettura non controllano lo scope `tools:read`; un token MCP resta valido fino a 5 minuti dopo l'uscita; la CSP ammette script in linea.
4. **Sviluppi:** cache dei prompt, streaming token per token, tool di riordino ai fornitori, notifiche, *single sign-on*.
