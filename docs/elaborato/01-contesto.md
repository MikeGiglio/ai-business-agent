# 1. Contesto, processo e motivazioni

## 1.1 L'organizzazione

NovaDesk S.r.l. è un'impresa fittizia italiana che **rivende tecnologia e arredo per l'ufficio** a clienti *business* (aziende e studi professionali) e *consumer* (privati). Il catalogo ha otto categorie, ognuna con una soglia di riordino: monitor, notebook, periferiche, audio e video, connettività, arredo per ufficio, stampa, accessori.

La base dati sintetica contiene:
- **60 prodotti**, con codice SKU (es. `MON-0001`), prezzo IVA esclusa, aliquota IVA e giacenza;
- **120 clienti**, con codice (es. `CUS-00017`) ed email solo su domini riservati agli esempi;
- **240 ordini** storici in stati diversi, con i relativi movimenti di magazzino.

Un seme fisso rende i dati rigenerabili. Alcuni casi sono "piantati" per i test: un prodotto con esattamente 40 pezzi, prodotti esauriti o sotto soglia, due clienti "Rossi" (richiesta ambigua), una descrizione di prodotto con istruzioni ostili (prova di *prompt injection*).

## 1.2 Il processo selezionato: evasione ordini e gestione del magazzino

Il processo è il lavoro quotidiano del **back-office commerciale e di magazzino**. Gli operatori traducono in operazioni sul gestionale le richieste di clienti e colleghi (telefono, email, di persona):

1. **Consultazione**: "Abbiamo 5 monitor MON-0001?", "Quali prodotti sono da riordinare?".
2. **Inserimento di un ordine**: verifica di cliente e disponibilità, creazione al prezzo corrente, calo della giacenza.
3. **Annullamento di un ordine**: solo se non ancora spedito; la merce torna a magazzino.
4. **Rettifica del magazzino**: carichi da fornitore, resi, merce danneggiata, inventari.

Le consultazioni sono frequenti e ripetitive: richiedono più schermate, filtri e incroci di dati. Le scritture sono più rare ma delicate: un ordine per il cliente sbagliato, o su una giacenza non più disponibile, costa resi, spedizioni e clienti insoddisfatti.

## 1.3 I compiti dell'agente

L'agente lavora **per conto degli operatori di back-office**, non dei clienti finali:

| Compito | Esempi di richiesta | Tool usati | Effetto sui dati |
|---|---|---|---|
| Cercare e verificare | "Che monitor da 27 pollici abbiamo disponibili?" | `search_products`, `get_product_details`, `check_stock` | nessuno |
| Consultare clienti e ordini | "Mostrami l'ordine ORD-2026-00042" | `get_customer`, `get_order`, `list_orders` | nessuno |
| Analizzare le vendite | "Riepilogo delle vendite di settembre per categoria" | `get_sales_summary` | nessuno |
| Preparare operazioni | "Crea un ordine di 5 MON-0001 per CUS-00017" | `create_order`, `cancel_order`, `update_stock` | **solo dopo approvazione dell'operatore** |

Il principio è che **il modello propone e il sistema decide**: il modello usa solo i tool, mai la base dati, e ogni scrittura passa da un'anteprima calcolata dal server sui dati reali, che l'operatore approva o rifiuta con un clic.

## 1.4 Perché un agente può migliorare il processo

1. **Meno passaggi.** Una domanda in linguaggio naturale sostituisce più schermate, anche per chi non conosce filtri e codici del gestionale: l'agente sceglie i tool e il loro ordine (es. `get_customer`, poi `list_orders`) e riassume il risultato.
2. **Controlli sempre eseguiti.** La descrizione di `create_order` chiede al modello di verificare prima cliente e disponibilità; il server ricontrolla comunque prezzi, giacenze e stato del cliente.
3. **Tracciabilità completa.** Ogni passo è registrato (richieste al modello, tool, parametri, risultati, token, decisioni dell'operatore) e ogni ordine creato dall'agente porta con sé la conferma che lo ha autorizzato.
4. **Errori di inserimento contenuti.** L'anteprima mostra totali, IVA e giacenza risultante *prima* della scrittura; se i dati cambiano nel frattempo, la conferma decade.

Il capitolo 8 verifica questi benefici rispetto agli errori osservati e ai costi di esercizio.

## 1.5 Perimetro e vincoli

- **Dati.** Solo dati sintetici: nessun dato personale reale né aziendale riservato.
- **Framework.** Nessun framework agentico con il ciclo già pronto (LangChain, LangGraph, CrewAI, AutoGen e analoghi), solo gli SDK ufficiali MCP e le librerie client dei fornitori. Il divieto è verificato dal linter e da un controllo delle dipendenze in integrazione continua.
- **Modelli.** Si privilegiano modelli locali o gratuiti: tutti gli scenari sono stati eseguiti con `qwen3.5:4b` su Ollama; il modello cloud principale previsto è Claude Haiku 5.5.
- **Base dati.** PostgreSQL, non SQLite (scelta dello studente).
- **Ambiti esclusi.** Pagamenti, spedizioni reali, fatturazione e comunicazioni ai clienti.
