# 9. Conclusioni

Il progetto ha realizzato un sistema completo e pubblicato online in cui un modello linguistico lavora dentro il sistema informativo di un'impresa:
- una base dati relazionale con dati sintetici;
- un server MCP con 10 tool descritti da schemi di ingresso e uscita;
- un harness agentico scritto a mano;
- un'interfaccia web in italiano.

Tutti i requisiti della traccia sono soddisfatti e verificati:

| Requisito | Verifica |
|---|---|
| Server MCP con almeno 4 tool e almeno 1 di scrittura | 10 tool, di cui 3 di scrittura; test via HTTP |
| Ciclo con massimo di iterazioni e arresto esplicito | 13 motivi di arresto; TS-14 |
| Tool assenti, falliti, con parametri non validi | Codici d'errore restituiti al modello; TS-10, TS-13 |
| Conferma prima delle scritture | Doppia difesa harness e server; TS-06, TS-07, TS-15, TS-18 |
| Log strutturato di ogni passo | Tre registri collegati; esportazione JSON |
| Sostituzione del modello | Interfaccia `ModelProvider`, modello scelto dalla configurazione |
| Almeno 10 scenari con anomalie | 18 scenari × 3 esecuzioni reali; 47/54 superati |

Tre lezioni emergono dal lavoro.

1. **Il controllo deve stare fuori dal modello.** Il modello locale usato nei test ha sbagliato in modi diversi: ha chiesto conferme in chat, è uscito dall'ambito, ha inventato dati. Eppure nessuna delle 116 esecuzioni ha prodotto una scrittura non autorizzata. Il motivo è che la conferma è verificata dall'harness *e* dal server, con un token che il modello non può conoscere e un'anteprima ricalcolata sui dati reali.
2. **Le descrizioni dei tool sono interfaccia.** Diversi miglioramenti sono nati non dal codice, ma dal testo con cui i tool si presentano al modello. Vanno progettate, versionate e testate.
3. **Misurare invece di supporre.** Le tabelle sono generate da script sulle esecuzioni salvate e ogni correzione è tracciata. Per questo l'elaborato può dire con precisione dove l'agente funziona e dove no, e dove mancano ancora misure: il confronto con un modello cloud e i tempi manuali.

Dal punto di vista dell'impresa, l'agente è promettente per le **consultazioni frequenti** e per la **preparazione controllata delle operazioni**. Il costo stimato con il modello cloud principale è di pochi millesimi di dollaro a richiesta. Il valore netto, però, dipende dall'affidabilità del modello scelto. Prima di un'adozione reale servirebbero:
- la ripetizione degli scenari con Claude Haiku 5.5;
- la misura dei tempi manuali;
- un periodo di prova con operatori reali.

Gli strumenti per farlo (Test Center, log, registro dei consumi) sono già parte del sistema.
