# Report FASE 14 — Audit finale

**Data:** 01/12/2026 · **Esito:** ✅ **superata**, con 5 rilievi minori lasciati aperti e documentati.

## Cosa è stato fatto

| Attività | Risultato | Evidenza |
|---|---|---|
| Descrizione del filtro `low_stock` (aperto dalla FASE 10) | Il modello ora legge che `low_stock` esclude gli esauriti e che per "tutto da riordinare" servono entrambi i filtri. Nuovo test di integrazione | `read-tools.ts`, `docs/tools/README.md` |
| PostgreSQL 18 in locale e in CI | Docker e CI su `postgres:18-alpine` (18.7, come Neon). Dati locali copiati e ripristinati senza perdite | `compose.yaml`, `.github/workflows/ci.yml` |
| Installazione pulita | Da una cartella nuova, seguendo solo la guida: tutti i passi superati | `docs/evidence/fase-14/installazione-pulita.md` |
| Controllo dei segreti | 0 segreti reali nella storia git, nei file per il browser e sul sito online | `controllo-segreti.txt`, `controlli-sito-pubblicato.txt` |
| Dipendenze | `npm audit --omit=dev`: **0 vulnerabilità** nell'app. 4 moderate solo in `drizzle-kit` (sviluppo) | `sicurezza.md` |
| Revisione del codice per la sicurezza | Nessun difetto grave. 3 rilievi medi e 1 basso corretti; altri 5 bassi documentati (vedi sotto) | questo report |
| Controlli sul sito pubblicato | 14/14: HSTS, CSP, `nosniff`, `DENY`, MCP 401, cron 401, CSRF 403 | `controlli-sito-pubblicato.txt` |
| Diagramma ER | Rigenerato dallo schema: identico a quello salvato | `docs/diagrams/er.mmd` |

## PostgreSQL 18: come è stato fatto il passaggio

1. Copia del database locale con `pg_dump` in `.backup/aba-pg17.dump` (cartella ignorata da git e da Vercel).
2. `compose.yaml`: immagine `postgres:18-alpine` e volume **nuovo** `aba_pgdata18`, montato su `/var/lib/postgresql` (dalla 18 l'immagine ufficiale tiene i dati in una sottocartella con la versione). Il volume della 17 (`aba_pgdata`) **non è stato cancellato**: resta come seconda copia.
3. `pg_restore` nella 18 e controllo dei conteggi: 116 esecuzioni del Test Center, 138 run, 1.309 passi, 293 righe di consumi. Sono gli stessi dati della FASE 11.
4. Tutti i test sulla 18: 56 unitari, 115 di integrazione, 15 end-to-end.

Altri container Docker presenti sul computer: non toccati.

## Installazione pulita

Fatta da una copia nuova del repository, con un database vuoto dedicato alla prova. Tutti i passi della guida sono superati: `npm install` (42 s), `db:setup`, `check`, 115 test di integrazione, build, `/api/health`, 14 test end-to-end, `mcp:smoke`.

`api:smoke` ha dato 13/14 nella copia pulita. In due prove su due il modello locale piccolo ha chiesto conferma in chat invece di proporre l'ordine. È l'errore del modello già classificato nella FASE 11, non un problema di installazione. Dopo le correzioni dell'audit la stessa prova ha dato **21/21**, con l'intero giro di conferma umana via API e la nuova verifica dell'uscita (`api-smoke-dopo-audit.txt`).

Correzioni alla guida emerse dalla prova:
- i 240 ordini nascono a ogni sessione demo, non con `db:setup`;
- conteggi dei test aggiornati;
- nuovo caso: "avevo il database con PostgreSQL 17".

## Revisione di sicurezza

Il codice è stato riletto da un **sotto-agente revisore di sicurezza**, indipendente e in sola lettura, con l'elenco delle aree da coprire. Ogni rilievo è stato poi **ricontrollato sul codice** prima di correggerlo. In parallelo ho fatto i controlli automatici: dipendenze, segreti e sito online.

### Rilievi corretti

Il n. 1 viene dai controlli sul sito; i n. 2, 3 e 4 dal revisore.

| # | Gravità | Problema | Correzione | Verifica |
|---|---|---|---|---|
| 1 | media | **Header CSP assente**, anche se la guida di sicurezza lo dichiarava | CSP "senza nonce" della guida Next.js 16 (ADR-025) | test end-to-end: header presente, 0 violazioni su tutte le sezioni e sui diagrammi Mermaid; online presente |
| 2 | media | **L'uscita cancellava solo il cookie**: la sessione restava valida sul server, quindi un cookie copiato prima dell'uscita continuava a funzionare (fino a 7 giorni, anche per l'amministratore) | revoca della sessione nell'API `/api/auth/logout` e nella Server Action | `api:smoke`: il vecchio cookie dopo l'uscita riceve 401; test di integrazione sulla revoca |
| 3 | media | **Il codice demo non si poteva cambiare**: impostando un nuovo `DEMO_BOOTSTRAP_CODE`, il vecchio restava attivo | i codici precedenti con la stessa etichetta vengono disattivati; le sessioni già aperte restano valide fino all'uscita o alla scadenza | test di integrazione sulla rotazione |
| 4 | bassa | `sql.raw` costruiva un pezzo di SQL dall'input. Era sicuro solo grazie alla validazione Zod. La guida diceva che ESLint lo vietava, ma la regola non c'era | l'unità di `date_trunc` arriva da una tabella fissa; nuova regola ESLint che vieta `sql.raw`, con le 2 eccezioni motivate riga per riga | `npm run lint` |
| 5 | — | Gli script `api:smoke`, `mcp:smoke` e `models:check` riscrivevano le evidenze delle FASI 05, 07 e 08 a ogni esecuzione (stesso problema dei test end-to-end nella FASE 13) | ora scrivono in `.playwright/`, ignorata da git; per salvarle come evidenza di una fase si usa `API_SMOKE_DIR` / `SMOKE_DIR` | le evidenze delle fasi chiuse non sono cambiate |

### Rilievi lasciati aperti (bassi), da discutere nell'elaborato

1. **Test Center e budget per sessione.** Ogni esecuzione dal Test Center crea una sessione sandbox nuova, quindi il tetto di 2 $ per sessione riparte da zero. Restano comunque il tetto per codice demo (5 $/mese), il tetto globale (10 $/mese) e i limiti di frequenza. Correzione possibile: addebitare la prova anche alla sessione di chi la lancia.
2. **IP del client da `X-Forwarded-For`.** Su Vercel l'intestazione è scritta dalla piattaforma, quindi è affidabile. Con un'installazione fuori da Vercel, dietro un proxy che non la riscrive, un client potrebbe cambiarla e aggirare il limite di tentativi sul codice demo.
3. **Scope `tools:read` non controllato** dai tool di lettura: solo le scritture controllano lo scope. Oggi ogni token emesso contiene comunque `tools:read`.
4. **Token MCP dopo la revoca:** un token MCP già emesso resta valido per al massimo 5 minuti anche se la sessione viene revocata o scade.
5. **CSP con `'unsafe-inline'` negli script:** scelta documentata nell'ADR-025. La difesa principale contro l'XSS resta il rendering senza HTML grezzo.

### Aree controllate e risultate corrette

- cookie di sessione: token casuale, nel database solo l'HMAC; `httpOnly`, `SameSite=Lax`, `Secure`;
- accesso amministratore: scrypt, confronto a tempo costante, limite di tentativi;
- protezione CSRF su tutte le route che modificano dati;
- isolamento tra sessioni in ogni query;
- conferma umana non aggirabile: approvazione solo dall'API con cookie, token derivato dal segreto, hash dei parametri, impronta ricontrollata sotto blocco;
- token MCP: algoritmo fisso, audience, scadenza;
- indirizzo del server MCP mai preso dall'header `Host`;
- nessuna variabile `NEXT_PUBLIC_`;
- log oscurati;
- visualizzatore dei documenti limitato a una lista consentita;
- Mermaid in modalità `strict`;
- cron protetto da segreto;
- limiti di frequenza atomici.

## Test automatici

- **172/172 Vitest:** 56 unitari e 116 di integrazione su PostgreSQL 18. Nuovi: filtro `low_stock`, rotazione del codice e revoca della sessione.
- **15/15 end-to-end.** Nuovo: la CSP.
- `npm run check` e `npm run build` verdi.
- `api:smoke` 21/21 e `mcp:smoke` con Ollama `qwen3.5:4b`.

## Pubblicazione

Deploy di produzione `ai-business-agent-p5b3qvdt2` (commit `af4a2ca`) pronto. Controlli online 14/14. La console del browser sulla pagina pubblica non mostra errori.

## Problemi durante la fase (trasparenza)

1. **Script PowerShell sbagliato.** Una sostituzione di testo su più file ha alterato 4 file: per quelli con una sola sostituzione, PowerShell ha trasformato l'elenco e ha cambiato singole lettere. Me ne sono accorto dalle statistiche di `git diff`. I file sono stati ripristinati da git prima di qualsiasi commit e la modifica è stata rifatta.
2. **File fuori dal progetto.** Un'altra sostituzione ha fatto leggere a PowerShell `${dir}` come una sua variabile, che era vuota. Per questo una prova di `mcp:smoke` è finita in `C:\mcp-smoke.json`. Il file contiene solo l'esito della prova, con dati fittizi e nessun segreto. Non è stato possibile cancellarlo da qui: **va eliminato a mano**. Lo script è corretto.

## Limiti noti

- L'assistente online resta "non disponibile" finché non c'è la chiave Anthropic. Le prove con Haiku 5.5 e il confronto dei costi (R10, R12, R27) si fanno quando arriva.
- L'installazione pulita ha clonato il repository locale, non GitHub: il contenuto è lo stesso commit.
- Snippet commentati (R21), testo dell'elaborato e prova cronometrata manuale (R28): FASE 15.
