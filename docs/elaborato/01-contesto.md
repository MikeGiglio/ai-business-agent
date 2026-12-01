# 1. Contesto, processo e motivazioni

## 1.1 L'organizzazione

NovaDesk S.r.l. è un'impresa fittizia italiana che **rivende tecnologia e arredo per l'ufficio** a due tipi di clienti: aziende e studi professionali (clienti *business*) e privati (clienti *consumer*). Il catalogo è organizzato in otto categorie:

- monitor;
- notebook;
- periferiche (tastiere e mouse);
- audio e video;
- connettività;
- arredo per ufficio;
- stampa;
- accessori.

Ogni categoria ha una propria soglia di riordino.

La base dati sintetica rappresenta un'impresa piccola ma realistica:
- **60 prodotti**, ognuno con codice SKU (es. `MON-0001`), prezzo IVA esclusa, aliquota IVA e giacenza;
- **120 clienti**, con codice cliente (es. `CUS-00017`) e indirizzi email solo su domini riservati agli esempi (`example.com`, `example.org`);
- uno storico di **240 ordini** distribuiti nel tempo, con stati diversi (in attesa, confermato, spedito, consegnato, annullato), e i relativi movimenti di magazzino.

Il generatore dei dati usa un seme fisso: gli stessi dati si possono rigenerare in qualsiasi momento. Alcuni casi sono "piantati" di proposito per i test:
- un prodotto con esattamente 40 pezzi;
- prodotti esauriti o sotto soglia;
- due clienti di nome "Rossi", per una richiesta ambigua;
- un prodotto la cui descrizione contiene istruzioni ostili, per la prova di *prompt injection*.

## 1.2 Il processo selezionato: evasione ordini e gestione del magazzino

Il processo scelto è il lavoro quotidiano del **back-office commerciale e di magazzino**. Gli operatori ricevono richieste da clienti e colleghi (per telefono, email o di persona) e le traducono in operazioni sul gestionale:

1. **Consultazione.** "Abbiamo 5 monitor MON-0001?", "Che ordini ha fatto questo cliente negli ultimi tre mesi?", "Com'è andata la vendita per categoria a settembre?", "Quali prodotti sono da riordinare?".
2. **Inserimento di un ordine.** Si verificano il cliente e la disponibilità, poi si crea l'ordine con il prezzo corrente e la giacenza diminuisce.
3. **Annullamento di un ordine.** È possibile solo se l'ordine non è ancora spedito; la merce torna a magazzino.
4. **Rettifica del magazzino.** Riguarda carichi da fornitore, resi, merce danneggiata e inventari.

Le operazioni di consultazione sono frequenti e ripetitive. Richiedono di aprire più schermate, impostare filtri e incrociare dati: per sapere quale cliente ha comprato più pezzi di un prodotto servono l'elenco ordini, il dettaglio di ogni ordine e una somma.

Le operazioni di scrittura sono meno frequenti ma delicate: un ordine creato per il cliente sbagliato, o con una giacenza non più disponibile, produce costi reali come resi, spedizioni e clienti insoddisfatti.

## 1.3 I compiti dell'agente

L'agente lavora **per conto degli operatori di back-office** (utenti interni), non dei clienti finali. Ha quattro compiti:

| Compito | Esempi di richiesta | Tool usati | Effetto sui dati |
|---|---|---|---|
| Cercare e verificare | "Che monitor da 27 pollici abbiamo disponibili?" | `search_products`, `get_product_details`, `check_stock` | nessuno |
| Consultare clienti e ordini | "Mostrami l'ordine ORD-2026-00042" | `get_customer`, `get_order`, `list_orders` | nessuno |
| Analizzare le vendite | "Riepilogo delle vendite di settembre per categoria" | `get_sales_summary` | nessuno |
| Preparare operazioni | "Crea un ordine di 5 MON-0001 per CUS-00017" | `create_order`, `cancel_order`, `update_stock` | **solo dopo l'approvazione dell'operatore** |

La scelta di fondo è che **il modello propone e il sistema decide**:
- il modello non ha mai accesso diretto alla base dati, ma solo ai tool;
- ogni operazione di scrittura passa da un'anteprima calcolata dal server sui dati reali;
- l'anteprima viene mostrata all'operatore, che approva o rifiuta con un clic.

## 1.4 Perché un agente può migliorare il processo

1. **Meno passaggi per le domande frequenti.** Una domanda in linguaggio naturale sostituisce la navigazione tra più schermate. L'agente decide da solo quali tool chiamare e in che ordine, per esempio prima `get_customer` e poi `list_orders`, e riassume il risultato.
2. **Controlli sempre eseguiti.** La descrizione di `create_order` chiede al modello di verificare prima cliente e disponibilità. Il server, comunque, ricontrolla tutto al momento della scrittura: prezzi, giacenze, stato del cliente.
3. **Tracciabilità completa.** Ogni passo dell'agente viene registrato: richieste al modello, tool, parametri, risultati, token e decisioni dell'operatore. Un ordine creato dall'agente porta con sé la conferma che lo ha autorizzato.
4. **Errori di inserimento contenuti.** L'anteprima del server mostra all'operatore totali, IVA e giacenza dopo l'operazione *prima* della scrittura. Se nel frattempo i dati cambiano, la conferma viene invalidata.
5. **Accesso a chi non conosce il gestionale.** Un collega di un altro reparto può fare una domanda senza conoscere filtri e codici delle schermate.

I benefici vanno però verificati, non dati per scontati: il capitolo 8 li mette a confronto con gli errori osservati e con i costi di esercizio.

## 1.5 Perimetro e vincoli

- **Dati.** Nessun dato personale reale né dato aziendale riservato: tutto è sintetico.
- **Framework.** Nessun framework agentico che fornisca il ciclo già pronto (LangChain, LangGraph, CrewAI, AutoGen e strumenti analoghi). Sono ammessi solo gli SDK ufficiali MCP e le librerie client dei fornitori dei modelli. Il divieto è controllato da una regola automatica del linter e da un controllo delle dipendenze in integrazione continua.
- **Modelli.** Si privilegiano modelli locali o gratuiti: `qwen3.5:4b` su Ollama è il modello con cui sono stati eseguiti tutti gli scenari. Il modello cloud principale previsto è Claude Haiku 5.5.
- **Base dati.** PostgreSQL, non SQLite (scelta dello studente).
- **Ambiti esclusi.** Pagamenti, spedizioni reali, fatturazione e comunicazioni ai clienti.
