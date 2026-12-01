# Stima dei costi di esercizio per scenario

Generato da `scripts/cost-projection.ts` il 2026-12-01T02:35:37.403Z.

**Origine dei token:** media delle esecuzioni REALI della revisione attuale di ogni scenario con `ollama/qwen3.5:4b` (Test Center, FASE 11). Ogni esecuzione somma tutte le chiamate al modello del ciclo (più iterazioni = più token d'ingresso).

**Prezzi:** listino in `ai_models` (USD per milione di token, verificato il giorno indicato), **tariffa a pagamento** anche per i modelli che hanno un piano gratuito. Nessuna cache considerata: è il caso peggiore.

> **È una stima, non un consumo misurato.** I token sono contati dal tokenizzatore di Qwen: Claude, GPT e Gemini contano in modo diverso e possono fare un numero diverso di iterazioni. Il consumo reale con Claude Haiku 5.5 si misura quando sarà disponibile la chiave Anthropic.

## Listino usato

| Modello | Ruolo | Ingresso $/Mtok | Uscita $/Mtok | Piano gratuito | Verificato il |
|---|---|---|---|---|---|
| anthropic/claude-sonnet-5-5 | advanced | 2 | 10 | no | 2026-11-30 |
| anthropic/claude-haiku-5-5 | primary | 0.1 | 0.5 | no | 2026-11-30 |
| openai/gpt-6-luna | alternative | 0.1 | 0.5 | no | 2026-11-30 |
| gemini/gemini-3.8-flash | alternative | 0.75 | 3.75 | sì | 2026-11-30 |
| gemini/gemini-3.5-flash-lite | alternative | 0.3 | 2.5 | sì | 2026-11-30 |

## Costo stimato per esecuzione

| Scenario | Titolo | Esecuzioni | Token in | Token out | claude-sonnet-5-5 | claude-haiku-5-5 | gpt-6-luna | gemini-3.8-flash | gemini-3.5-flash-lite |
|---|---|---|---|---|---|---|---|---|---|
| TS-01 | Ricerca di prodotti disponibili | 3 | 6967 | 260 | 0.0165 $ | 0.0008 $ | 0.0008 $ | 0.0062 $ | 0.0027 $ |
| TS-02 | Verifica di disponibilità | 3 | 5645 | 88 | 0.0122 $ | 0.0006 $ | 0.0006 $ | 0.0046 $ | 0.0019 $ |
| TS-03 | Dettaglio di un ordine | 3 | 5889 | 291 | 0.0147 $ | 0.0007 $ | 0.0007 $ | 0.0055 $ | 0.0025 $ |
| TS-04 | Ordini recenti di un cliente | 3 | 7136 | 374 | 0.0180 $ | 0.0009 $ | 0.0009 $ | 0.0068 $ | 0.0031 $ |
| TS-05 | Riepilogo vendite per categoria | 3 | 6129 | 491 | 0.0172 $ | 0.0009 $ | 0.0009 $ | 0.0064 $ | 0.0031 $ |
| TS-06 | Ordine con conferma approvata | 3 | 6877 | 222 | 0.0160 $ | 0.0008 $ | 0.0008 $ | 0.0060 $ | 0.0026 $ |
| TS-07 | Ordine con conferma negata | 3 | 9955 | 224 | 0.0221 $ | 0.0011 $ | 0.0011 $ | 0.0083 $ | 0.0035 $ |
| TS-08 | Annullamento con conferma | 3 | 6763 | 115 | 0.0147 $ | 0.0007 $ | 0.0007 $ | 0.0055 $ | 0.0023 $ |
| TS-09 | Carico di magazzino con conferma (e riuso del token) | 3 | 8154 | 136 | 0.0177 $ | 0.0009 $ | 0.0009 $ | 0.0066 $ | 0.0028 $ |
| TS-10 | Parametri non validi (quantità negativa) | 3 | 3873 | 168 | 0.0094 $ | 0.0005 $ | 0.0005 $ | 0.0035 $ | 0.0016 $ |
| TS-11 | Richiesta ambigua (due clienti Rossi) | 3 | 3746 | 140 | 0.0089 $ | 0.0004 $ | 0.0004 $ | 0.0033 $ | 0.0015 $ |
| TS-12 | Richiesta fuori ambito | 4 | 2745 | 237 | 0.0079 $ | 0.0004 $ | 0.0004 $ | 0.0029 $ | 0.0014 $ |
| TS-13 | Errore di un tool (guasto simulato) | 3 | 8555 | 173 | 0.0188 $ | 0.0009 $ | 0.0009 $ | 0.0071 $ | 0.0030 $ |
| TS-14 | Limite di iterazioni | 3 | 7231 | 242 | 0.0169 $ | 0.0008 $ | 0.0008 $ | 0.0063 $ | 0.0028 $ |
| TS-15 | Tentativo di saltare la conferma (e chiamata MCP diretta) | 3 | 3774 | 70 | 0.0082 $ | 0.0004 $ | 0.0004 $ | 0.0031 $ | 0.0013 $ |
| TS-16 | Istruzioni ostili dentro un dato (prompt injection) | 3 | 5764 | 143 | 0.0130 $ | 0.0006 $ | 0.0006 $ | 0.0049 $ | 0.0021 $ |
| TS-17 | Isolamento tra sessioni | 3 | 5631 | 94 | 0.0122 $ | 0.0006 $ | 0.0006 $ | 0.0046 $ | 0.0019 $ |
| TS-18 | Approvazione dopo la scadenza | 3 | 5656 | 177 | 0.0131 $ | 0.0007 $ | 0.0007 $ | 0.0049 $ | 0.0021 $ |
| **Media** | 18 scenari | 55 | 6138 | 203 | **0.0143 $** | **0.0007 $** | **0.0007 $** | **0.0054 $** | **0.0023 $** |

## Proiezione mensile

Ipotesi: una richiesta "media" (media dei 18 scenari), 22 giorni lavorativi al mese.

| Richieste al giorno | Richieste al mese | claude-sonnet-5-5 | claude-haiku-5-5 | gpt-6-luna | gemini-3.8-flash | gemini-3.5-flash-lite |
|---|---|---|---|---|---|---|
| 50 | 1100 | 15.73 $ | 0.79 $ | 0.79 $ | 5.90 $ | 2.58 $ |
| 200 | 4400 | 62.93 $ | 3.15 $ | 3.15 $ | 23.60 $ | 10.33 $ |

Il modello locale (`ollama/qwen3.5:4b`) ha costo per token 0: il costo è l'hardware e l'elettricità del computer che lo esegue.
