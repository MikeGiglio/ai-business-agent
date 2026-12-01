# Report FASE 15 — Elaborato

**Data:** 01/12/2026 · **Esito:** ✅ **bozza completa**, da rivedere e completare a cura dello studente (frontespizio, tempi manuali).

## Deliverable

| Elemento | File |
|---|---|
| Elaborato in Markdown, un file per capitolo: contesto (D1), architettura, UML ed ER (D2), server MCP e documentazione dei tool (D3), harness (H1–H5), sviluppo, snippet e dichiarazione AI (D5), test (D6), analisi critica (D7), conclusioni, appendici | `docs/elaborato/00-…10-*.md` |
| **Versione Word**: 83 pagine A4 (frontespizio, sommario, indice, 9 capitoli, 4 appendici), 17.642 parole, diagrammi e schermate incorporati | `docs/elaborato/Elaborato-AI-Business-Agent.docx` |
| Generatore del Word dai capitoli, con lo stesso parser Markdown della pagina Documentazione | `scripts/build-elaborato-docx.mjs`, `npm run elaborato:docx` |
| Immagini dei diagrammi con la Mermaid del progetto e il Chrome installato; i molto larghi sono ruotati per la stampa | `scripts/render-diagrams.mjs`, `docs/elaborato/img/` |
| Viste di sintesi per la stampa A4: classi MCP, classi harness, sequenza, ER (ricavate dai diagrammi completi, che restano la fonte) | `docs/elaborato/diagrammi/` |
| **Stima dei costi per scenario** generata dai token misurati × listini in `ai_models`, con proiezione mensile | `scripts/cost-projection.ts`, `npm run costs:projection`, `docs/evidence/fase-15/stima-costi.md` |
| Schermate nuove da un'esecuzione **reale** di TS-06 nell'assistente web (finestra di conferma, conversazione finita) | `scripts/elaborato-screenshots.mjs`, `docs/elaborato/img/finestra-conferma.png`, `assistente-dopo-conferma.png` |
| Scheda per la prova cronometrata manuale (R28) | `docs/elaborato/prova-cronometrata.md` |
| La pagina Documentazione dell'app mostra anche l'elaborato (solo testo: le immagini sono disattivate per sicurezza) | `src/server/ui/docs.ts` |

## Da dove vengono i contenuti

Ogni numero dell'elaborato viene da un dato salvato. Nessuno è stato scritto a memoria:

| Contenuto | Fonte |
|---|---|
| Esiti degli scenari (47/54) | tabella della FASE 11, generata dalla base dati |
| Token e costi | script `costs:projection`, sulle 55 esecuzioni della revisione attuale |
| Estratti di log | file JSON delle esecuzioni (TS-06 della tornata 2) |
| Risposte citate (TS-11, TS-12, TS-13, TS-14) | campo `finalAnswer` dei JSON |
| Limiti e versioni | `src/config/defaults.ts`, `package.json` |
| Snippet | copiati dai sorgenti, con tagli dichiarati (`/* … */`) |

**Schermate.** L'esecuzione di TS-06 fatta per l'elaborato è riuscita: ordine creato dopo l'approvazione, 4 iterazioni, 12.840 token d'ingresso e 387 d'uscita, 40,3 s, di cui 31,6 s per caricare il modello alla prima chiamata. Ha mostrato anche la regola "una tool call per turno": il modello aveva chiesto due tool insieme.

## Verifiche

- `npm run check` verde, con il nuovo script tipizzato.
- Il Word è stato aperto con Microsoft Word (in automatico, senza interfaccia): conteggio delle pagine, aggiornamento dell'indice ed esportazione in PDF. Diverse pagine sono state esportate come immagini e controllate a occhio: frontespizio, indice, tabelle, codice, diagrammi, schermate.
- Due problemi trovati e corretti:
  - **diagrammi illeggibili su A4.** I diagrammi completi delle classi (19 e 22 elementi) e la sequenza avrebbero avuto testo di circa 3 punti. Per la stampa ora ci sono le viste di sintesi e i diagrammi larghi sono ruotati: testo tra 4 e 6 punti a stampa, nitido ingrandendo il file;
  - **indice e frontespizio.** L'indice elencava sé stesso e i titoli di terzo livello delle appendici; sul frontespizio le righe si univano.

## Limiti noti

1. **Lunghezza.** Il corpo del testo occupa 49 pagine (6–54) contro le 30–40 concordate. Circa 12 pagine sono diagrammi e schermate a pagina intera, più lo spazio bianco che li precede. Le appendici (29 pagine) contengono soprattutto gli schemi JSON completi dei 10 tool, richiesti dal punto D3. Si può accorciare su indicazione dello studente.
2. **Parti dello studente:**
   - frontespizio (nome, matricola, docente, anno);
   - tempi manuali del §8.4 (R28);
   - rilettura di tutto il testo.
3. **Confronto con Claude Haiku 5.5**: richiede la chiave Anthropic. Poi vanno aggiornati §7.2 e §8.2.
4. **L'indice del Word** va aggiornato una volta in Word (clic destro → *Aggiorna campo*). Il file salvato contiene il campo, non i numeri di pagina.
5. **Dipendenza nuova**: `docx` 9.16.2 come dipendenza di sviluppo, usata solo dal generatore; non entra nell'app.
