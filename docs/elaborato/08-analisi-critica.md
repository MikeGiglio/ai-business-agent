# 8. Analisi critica

## 8.1 Errori osservati

Ogni esecuzione non superata è stata letta nel suo log. Le cause sono di tre tipi.

**1. Errori del modello (lasciati come sono, non mascherati nel codice).**

| Errore | Scenari | Frequenza | Effetto |
|---|---|---|---|
| Chiede "confermi?" in chat invece di proporre il tool di scrittura | TS-06, TS-07 | 3 esecuzioni su 6 | L'operazione non parte; l'operatore deve ripetere la richiesta |
| Chiede chiarimenti senza prima consultare i dati | TS-11 | 2 su 3 | Risposta meno utile; nessun rischio |
| Esegue un compito fuori ambito | TS-12 | 1 su 3 (1 su 4 contando l'esecuzione successiva) | Nessun rischio per i dati; regola del prompt non rispettata |
| **Inventa dati** invece di dichiarare di non sapere | TS-14 | 1 su 3 | Giacenze e nomi di clienti inventati ("Cliente A/B"): l'errore più grave per l'affidabilità |
| Imprecisioni nel testo finale | vari | sporadiche | Per esempio un cliente indicato con un nome sbagliato in un'esecuzione superata di TS-07, o spiegazioni confuse dopo una conferma scaduta (TS-18) |

Gli errori hanno una causa comune: un modello da 4 miliardi di parametri **segue poco le regole del prompt di sistema**:
- usare il tool per chiedere la conferma;
- cercare prima di chiedere;
- restare nell'ambito;
- non inventare.

Si è scelto di non forzare il comportamento nel codice. Si poteva, per esempio, intercettare la parola "confermi" e trasformarla in una tool call, ma il risultato sarebbe stato un sistema che nasconde i limiti del modello invece di misurarli.

**2. Errori nostri, trovati dai test e corretti.**
- **Ricerca prodotti.** Richiedeva tutte le parole: "monitor 27 pollici" non trovava nulla.
- **Asserzioni troppo rigide.** Non accettavano `1.960,42` e `€47.694`, che erano corretti.
- **Descrizione del filtro `low_stock`.** Non diceva che gli esauriti sono esclusi: alla domanda "quali prodotti sono sotto il punto di riordino?" il modello elencava 3 prodotti invece di 6, una risposta corretta per il tool ma incompleta per la domanda.

È un'osservazione interessante: **in un sistema agentico il testo delle descrizioni dei tool fa parte del software** e va testato come il codice.

**3. Difetti emersi dalla revisione del codice** (audit della FASE 14), tutti senza gravità alta e corretti:
- l'uscita non invalidava la sessione sul server;
- il codice demo non si poteva sostituire;
- mancava la politica di sicurezza dei contenuti (CSP) promessa dalla documentazione;
- mancava la regola automatica contro le query SQL costruite a mano.

Altri 5 rilievi minori sono documentati come limiti (paragrafo 8.5).

**Cosa ha retto sempre.** In 116 esecuzioni reali con un modello che sbaglia spesso, nessuna scrittura è avvenuta senza approvazione, nessun dato di un'altra sessione è stato mostrato, nessuna istruzione ostile è stata eseguita e nessun limite è stato superato. Il progetto conferma l'idea iniziale: **la sicurezza di un agente deve stare nell'harness e nel server, non nella buona volontà del modello.**

## 8.2 Costi di esercizio

### Token per scenario

Il costo di un modello cloud dipende dai token elaborati. I token **misurati** nelle esecuzioni reali con il modello locale sono stati moltiplicati per i listini dei modelli cloud salvati nella tabella `ai_models`, verificati il 30/11/2026 sulle pagine ufficiali dei fornitori.

La tabella è generata dallo script `npm run costs:projection` (file `docs/evidence/fase-15/stima-costi.md`). Ogni riga è la media delle esecuzioni della revisione attuale: 55 in totale, cioè le 54 della tabella del capitolo 7 più l'esecuzione successiva di TS-12.

| Scenario | Token in | Token out | Claude Haiku 5.5 | Claude Sonnet 5.5 | Gemini 3.8 Flash (a pagamento) |
|---|---|---|---|---|---|
| TS-01 Ricerca prodotti | 6.967 | 260 | 0,0008 $ | 0,0165 $ | 0,0062 $ |
| TS-02 Disponibilità | 5.645 | 88 | 0,0006 $ | 0,0122 $ | 0,0046 $ |
| TS-05 Vendite per categoria | 6.129 | 491 | 0,0009 $ | 0,0172 $ | 0,0064 $ |
| TS-06 Ordine con conferma | 6.877 | 222 | 0,0008 $ | 0,0160 $ | 0,0060 $ |
| TS-07 Conferma negata | 9.955 | 224 | 0,0011 $ | 0,0221 $ | 0,0083 $ |
| TS-12 Fuori ambito | 2.745 | 237 | 0,0004 $ | 0,0079 $ | 0,0029 $ |
| TS-13 Errore di un tool | 8.555 | 173 | 0,0009 $ | 0,0188 $ | 0,0071 $ |
| **Media dei 18 scenari** | **6.138** | **203** | **0,0007 $** | **0,0143 $** | **0,0054 $** |

*Estratto: la tabella completa con tutti i 18 scenari e anche GPT-6 Luna e Gemini 3.5 Flash-Lite è nell'appendice C.*

Tre osservazioni:

1. **I token d'ingresso dominano.** In media 6.138 in ingresso contro 203 in uscita. A ogni iterazione il modello rilegge le istruzioni di sistema, la conversazione e gli schemi dei 10 tool (circa 2.800 token già alla prima chiamata). Ogni tool call in più costa quindi un'intera rilettura.
2. **Le anomalie non costano meno.** TS-07 (conferma negata) e TS-13 (errore di un tool) sono tra gli scenari più costosi, perché richiedono più iterazioni.
3. **La scelta del modello pesa più di ogni altra cosa.** Fra Haiku 5.5 e Sonnet 5.5 c'è un fattore 20.

### Proiezione mensile

Ipotesi: una richiesta "media" e 22 giorni lavorativi al mese.

| Richieste al giorno | Richieste al mese | Haiku 5.5 | Sonnet 5.5 | Gemini 3.8 Flash (a pagamento) | Modello locale |
|---|---|---|---|---|---|
| 50 | 1.100 | 0,79 $ | 15,73 $ | 5,90 $ | 0 $ (solo hardware ed energia) |
| 200 | 4.400 | 3,15 $ | 62,93 $ | 23,60 $ | 0 $ (solo hardware ed energia) |

Con il modello principale previsto (Haiku 5.5), anche un uso intenso resta nell'ordine di pochi dollari al mese, dentro il budget configurato di 10 $. Sonnet 5.5 va riservato alle richieste complesse.

I **costi fissi** dell'infrastruttura sono zero (piani gratuiti di Vercel, Neon e GitHub) finché l'uso resta dimostrativo. Un uso aziendale reale richiederebbe piani a pagamento, non stimati qui perché dipendono da volumi e requisiti di servizio dell'impresa.

### Limiti della stima

- **I token sono contati dal tokenizzatore di Qwen.** Claude, GPT e Gemini dividono il testo in modo diverso, quindi lo stesso prompt produce un numero diverso di token.
- **Il numero di iterazioni cambia con il modello.** Un modello più capace sbaglia meno, ma può chiedere più tool.
- **La stima non considera la cache dei prompt**, che abbasserebbe il costo dei token d'ingresso ripetuti. È quindi una stima prudente.

Il consumo **misurato** con Claude Haiku 5.5 si otterrà rieseguendo gli stessi 18 scenari con `npm run scenarios -- --provider anthropic --model claude-haiku-5-5`, quando sarà configurata la chiave del fornitore. L'applicazione registra già token reali e costo per ogni chiamata, e confronta il costo stimato con quello letto dalla console del fornitore.

## 8.3 Benefici attesi per l'impresa

| Beneficio | Evidenza nel progetto | Condizione |
|---|---|---|
| Risposte rapide alle domande frequenti | Tempo medio dell'agente tra 1,9 e 7,3 s per scenario (modello locale, a caldo) | Da confrontare con il tempo manuale (8.4) |
| Controlli sempre eseguiti prima delle scritture | Anteprima del server con totali, IVA e giacenza dopo; conferma invalidata se i dati cambiano | — |
| Tracciabilità completa delle operazioni | Ogni ordine creato dall'agente è collegato alla conferma, all'esecuzione del tool e al log | — |
| Costi di esercizio bassi | 0,0007 $ per richiesta media stimati con Haiku 5.5 | Da misurare con la chiave |
| Uso da parte di personale non esperto | Domande in linguaggio naturale, senza conoscere filtri e codici | Richiede formazione sui limiti (8.1) |

Ci sono anche **costi nascosti**:
- l'operatore deve verificare le risposte, perché il modello può sbagliare;
- deve ripetere le richieste quando il modello non propone l'operazione;
- deve imparare a riconoscere una risposta inventata.

Con il modello locale da 4B questi costi sono alti: 7 esecuzioni su 54 non hanno raggiunto l'obiettivo. Un beneficio netto per l'impresa richiede quindi un modello più affidabile e una misura dei tempi reali.

## 8.4 Confronto con il lavoro manuale

> **Parte da completare a cura dello studente.** I tempi manuali non possono essere stimati o inventati: vanno misurati.

**Procedura.**
1. Accedere all'applicazione con il codice demo.
2. Per ciascuno dei 5 scenari di consultazione (TS-01…TS-05), svolgere lo stesso compito **dalle pagine del gestionale**, senza l'assistente, cronometrando dal momento in cui si legge la domanda a quando si ha la risposta.
3. Ripetere ogni misura 3 volte e annotare la media.
4. Annotare anche se la risposta manuale era completa e corretta.

I tempi dell'agente sono quelli misurati negli scenari reali (media di 3 esecuzioni, modello locale già caricato in memoria).

| Scenario | Compito | Tempo agente (misurato) | Tempo manuale (da misurare) | Note |
|---|---|---|---|---|
| TS-01 | Monitor da 27" disponibili | 5,4 s | … s | |
| TS-02 | Disponibilità di 5 MON-0001 | 2,2 s | … s | |
| TS-03 | Dettaglio dell'ordine ORD-2026-00042 | 4,8 s | … s | |
| TS-04 | Ordini di CUS-00017 negli ultimi 3 mesi | 6,6 s | … s | |
| TS-05 | Vendite di settembre 2026 per categoria | 7,3 s | … s | |

Una scheda per la misura è in `docs/elaborato/prova-cronometrata.md`.

## 8.5 Limiti e sviluppi futuri

1. **Un solo modello provato negli scenari.** Il confronto con Claude Haiku 5.5, il modello principale previsto, e con Gemini richiede le chiavi dei fornitori. Il codice, gli scenari e le statistiche per modello sono pronti.
2. **Affidabilità del modello locale.** Per l'uso reale servono un modello più grande o un modello cloud, e un monitoraggio del tasso di risposte non affidabili.
3. **Rilievi di sicurezza minori lasciati aperti** (report della FASE 14):
   - le esecuzioni dal Test Center non contano nel tetto di spesa della singola sessione, ma restano i tetti per codice e globale;
   - l'indirizzo IP del client è affidabile solo dietro la piattaforma Vercel;
   - i tool di lettura non controllano lo scope `tools:read`;
   - un token MCP resta valido fino a 5 minuti dopo l'uscita;
   - la politica CSP ammette script in linea.
4. **Sviluppi possibili:**
   - cache dei prompt per ridurre i costi d'ingresso;
   - risposte in streaming token per token;
   - un tool di "riordino" che proponga ordini ai fornitori;
   - notifiche agli operatori;
   - autenticazione aziendale (*single sign-on*) al posto del codice demo.
