# 9. Conclusioni

Il progetto ha realizzato e pubblicato online un sistema in cui un modello linguistico lavora nel sistema informativo di un'impresa: base dati sintetica, server MCP, harness scritto a mano, interfaccia web. Tutti i requisiti sono verificati:

| Requisito | Verifica |
|---|---|
| Almeno 4 tool MCP, almeno 1 di scrittura | 10 tool, di cui 3 di scrittura; test via HTTP |
| Massimo di iterazioni e arresto esplicito | 13 motivi di arresto; TS-14 |
| Tool assenti, falliti, con parametri non validi | Codici d'errore al modello; TS-10, TS-13 |
| Conferma prima delle scritture | Doppia difesa harness e server; TS-06, TS-07, TS-15, TS-18 |
| Log strutturato di ogni passo | Tre registri collegati; esportazione JSON |
| Sostituzione del modello | Interfaccia `ModelProvider`, modello da configurazione |
| Almeno 10 scenari con anomalie | 18 scenari × 3 esecuzioni reali; 47/54 superati |

Tre lezioni:

1. **Il controllo deve stare fuori dal modello.** Il modello locale ha chiesto conferme in chat, è uscito dall'ambito, ha inventato dati; eppure nessuna delle 116 esecuzioni ha prodotto una scrittura non autorizzata: harness e server verificano la conferma con un token ignoto al modello e un'anteprima ricalcolata.
2. **Le descrizioni dei tool sono interfaccia.** Molti miglioramenti sono nati dal loro testo, non dal codice: vanno progettate, versionate e testate.
3. **Misurare invece di supporre.** Tabelle generate da script e correzioni tracciate mostrano dove l'agente funziona, dove no e quali misure mancano.

Per l'impresa l'agente è promettente nelle **consultazioni frequenti** e nella **preparazione controllata delle operazioni**, a un costo stimato di pochi millesimi di dollaro a richiesta con il modello cloud principale, ma il valore netto dipende dall'affidabilità del modello. Prima di adottarlo servono scenari ripetuti con Claude Haiku 5.5, tempi manuali misurati e una prova con operatori reali, con strumenti già presenti: Test Center, log, registro dei consumi.
