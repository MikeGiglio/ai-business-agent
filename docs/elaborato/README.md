# Elaborato del Project Work (FASE 15)

Testo dell'elaborato in Markdown, un file per capitolo, e la versione Word generata da questi file.

| File | Contenuto | Punti della traccia |
|---|---|---|
| `00-frontespizio.md` | Titolo, dati dello studente, sommario | — |
| `01-contesto.md` | Impresa, processo, compiti dell'agente, motivazioni | D1, A0 |
| `02-architettura.md` | Requisiti, scelte, componenti, tecnologie, pubblicazione | A1–A3 |
| `03-progettazione-uml.md` | Casi d'uso, classi, sequenza, stati, schema ER | D2 |
| `04-server-mcp.md` | Protocollo, i 10 tool, documentazione di `create_order` | A2, D3 |
| `05-harness.md` | Ciclo, arresto, errori, conferma, log, astrazione | A3, H1–H5 |
| `06-sviluppo-snippet.md` | Processo, snippet del ciclo e di un tool, uso dell'AI | D5 |
| `07-test.md` | 18 scenari, anomalie, schermate | D6 |
| `08-analisi-critica.md` | Errori, costi, benefici, confronto manuale, limiti | D7 |
| `09-conclusioni.md` | Conclusioni | — |
| `10-appendici.md` | Installazione, documentazione dei tool, costi, glossario | D3, D4 |
| `prova-cronometrata.md` | Scheda per la misura dei tempi manuali (da compilare) | D7 |
| `Elaborato-AI-Business-Agent.docx` | Versione Word, generata | tutti |

## Prima della consegna (a cura dello studente)

1. Rileggere tutto il testo e adattarlo: l'elaborato è dello studente.
2. Compilare frontespizio (nome, matricola, docente, anno) e paragrafo 8.4 (tempi manuali, con la scheda).
3. Se arriva la chiave Anthropic, rieseguire gli scenari con Haiku 5.5 e aggiornare 7.2 e 8.2.
4. Rigenerare il Word: `npm run elaborato:docx`. Poi, in Word, aggiornare l'indice (clic destro sull'indice → *Aggiorna campo*) ed esportare in PDF se richiesto.

## Come si rigenera

- Immagini dei diagrammi: `node scripts/render-diagrams.mjs` (usa il Chrome installato e la Mermaid del progetto).
- Tabella dei costi: `npm run costs:projection` (serve il database locale).
- Documento Word: `npm run elaborato:docx`.
