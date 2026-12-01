# Scheda per la prova cronometrata (R28)

**Chi la compila:** lo studente. I tempi umani non si stimano e non si inventano: si misurano.
**Dove vanno i risultati:** tabella del paragrafo 8.4 dell'elaborato (file `08-analisi-critica.md` e documento Word).

## Preparazione

1. Apri https://ai-business-agent-lime.vercel.app oppure l'app in locale e entra con il codice demo.
2. Tieni pronto un cronometro (anche quello del telefono).
3. **Non** usare l'Assistente AI: si lavora solo con le pagine del gestionale (Prodotti, Magazzino, Clienti, Ordini, Panoramica).

## Come si misura

1. Leggi la domanda.
2. Avvia il cronometro.
3. Trova la risposta navigando nel gestionale.
4. Ferma il cronometro quando hai la risposta completa.
5. Annota il tempo e se la risposta era completa.
6. Ripeti ogni domanda **3 volte** e calcola la media.

La prima volta si conosce meno l'interfaccia: è normale che sia più lenta, e la media lo tiene in conto.

## Le 5 domande

| # | Domanda | Risposta attesa (per controllo) | Prova 1 | Prova 2 | Prova 3 | Media | Completa? |
|---|---|---|---|---|---|---|---|
| TS-01 | Quali monitor da 27 pollici avete disponibili? | elenco dei monitor 27" con giacenza > 0 | | | | | |
| TS-02 | Abbiamo almeno 5 pezzi del monitor MON-0001? | sì, 40 pezzi | | | | | |
| TS-03 | Dettagli dell'ordine ORD-2026-00042 | cliente, righe, totale, stato consegnato | | | | | |
| TS-04 | Che ordini ha fatto il cliente CUS-00017 negli ultimi 3 mesi? | elenco degli ordini del periodo | | | | | |
| TS-05 | Riepilogo delle vendite di settembre 2026 per categoria | totale per ognuna delle 8 categorie | | | | | |

## Tempi dell'agente (già misurati, per il confronto)

Media di 3 esecuzioni reali con `qwen3.5:4b` (Ollama, modello già caricato): TS-01 5,4 s · TS-02 2,2 s · TS-03 4,8 s · TS-04 6,6 s · TS-05 7,3 s.

Attenzione: con il modello appena avviato la prima chiamata è molto più lenta (31,6 s misurati il 01/12/2026). Nel testo conviene dirlo.

## Cosa scrivere nell'elaborato

- La tabella con i tempi medi manuali accanto a quelli dell'agente.
- Per quali domande l'agente è più veloce e per quali no. Per esempio, TS-02 a mano potrebbe essere rapidissima se si conosce lo SKU.
- Se le risposte manuali erano complete, e se quelle dell'agente lo erano (capitolo 7).
- Un limite: la misura è fatta da una sola persona che conosce già l'applicazione.
