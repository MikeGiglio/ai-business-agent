# Report FASE 09 — Interfaccia web (SaaS in italiano)

**Data:** 30/11/2026 · **Esito:** ✅ **superata.** Log avanzati (FASE 10) e Test Center interattivo (FASE 11) sono già predisposti come pagine, ma senza le funzioni di quelle fasi.

## Deliverable

| Area | Contenuto | File |
|---|---|---|
| Presentazione e accesso | Cosa fa il prodotto, accesso con codice demo, accesso admin, anteprima **reale** di un ordine come esempio | `src/app/page.tsx`, `src/components/access/` |
| Guscio | Barra laterale comprimibile (preferenza in cookie), barra in alto con «Chiedi all'assistente» (precompila, non invia), tema chiaro/scuro/sistema, menu a pannello su telefono, contatore delle conferme in attesa | `src/components/shell/`, `src/app/(app)/layout.tsx` |
| Panoramica | Ordini da evadere, scorte da riordinare, conferme in attesa, ricavi; grafico mensile con le schede-indicatore; attività dell'agente | `src/app/(app)/panoramica/` |
| Gestionale | Ordini (filtri per stato, dettaglio, nuovo, annullamento), Prodotti (ricerca, categoria), Magazzino (filtri, rettifica, movimenti), Clienti (filtri, dettaglio) | `src/app/(app)/{ordini,prodotti,magazzino,clienti}/` |
| Scritture manuali | Anteprima del server → conferma → transazione → audit (attore `user`) | `src/server/ui/manual-writes.ts`, `src/app/(app)/ordini/actions.ts`, `write-dialog.tsx` |
| Assistente AI | Conversazioni, chat, scelta del modello, timeline dei passi in tempo reale, riepilogo token/costi/tempi, finestra di conferma con conto alla rovescia, chat bloccata durante la conferma, Interrompi e Riprendi | `src/components/agent/` |
| Strumenti MCP | Letti dal registro dei tool del server, con le chiamate della sessione | `src/app/(app)/strumenti-mcp/` |
| Log, Test Center | Elenco dei run (FASE 10 lo amplierà); scenari pianificati (esecuzione in FASE 11) | `src/app/(app)/{log-agente,test-center}/` |
| Architettura, Documentazione | Diagrammi Mermaid dai sorgenti; documenti di `docs/` con lista consentita dei percorsi | `src/app/(app)/{architettura,documentazione}/`, `src/server/ui/docs.ts` |
| Impostazioni | Preferenze modello e iterazioni (solo più basse), stato dei modelli, budget residuo, ripristino demo; impostazioni globali solo admin, con tetto dal server e audit | `src/app/(app)/impostazioni/` |
| Stati | Caricamento, errore con «Riprova», pagina non trovata, stati vuoti che mantengono la cornice | `loading.tsx`, `error.tsx`, `not-found.tsx` |

## Direzione visiva (skill design-taste-frontend)

**Stile:** "framed sheet", assegnato dallo script della skill (seme 829634007) tra due opzioni compatibili con un back-office.

**Motivazione:** strumento usato in sessioni lunghe, con colore solo sui dati.

**Scelte del "volto" del prodotto:**
- IBM Plex Sans per il testo;
- IBM Plex Mono **solo** per i codici del dominio;
- marchio disegnato per NovaDesk (piano di una scrivania con una stella);
- **elemento distintivo:** lo "scontrino" dell'anteprima del server, con la giacenza prima e dopo.

**Domande delle schermate principali:**

| Schermata | Domanda a cui risponde |
|---|---|
| Panoramica | «Cosa richiede attenzione oggi?» |
| Ordini | «Quali ordini devo seguire?» |
| Magazzino | «Cosa sta finendo?» |
| Assistente | «Cosa sta facendo l'agente, e cosa devo decidere io?» |

### Verifica

- **Controllo del codice** (`lint.mjs --app`): 0 errori; 16 avvisi, motivati:
  - monospaziato voluto per i codici;
  - ombre solo su menu e pannelli che si aprono sopra la pagina;
  - trattini per i valori mancanti;
  - conto alla rovescia `m:ss`.

  Un falso positivo (`slide-in-from-bottom` letto come gradiente) è segnato con il commento di eccezione.
- **Ispettore in un browser vero** (`inspect.mjs`, build di produzione, 1440/768/390 px): 11 pagine, **0 errori** (`docs/evidence/fase-09/inspect-summary.json`). Due avvisi motivati:
  - **Log, sessione nuova:** il vuoto c'è perché la sessione non ha richieste; la tabella resta comunque visibile;
  - **Home:** titolo da 48 px, ma è la pagina di presentazione e non una schermata di lavoro.
- **Eccezione dichiarata:** `placeholder-data` su Clienti, perché le email `@example.com` sono imposte dalla traccia (nessun dato reale).
- **Nota tecnica:** l'ispettore non gestisce i cookie. È stata usata una **copia locale** degli script, con il cookie di una sessione demo, senza modificare la skill installata.

**Correzioni nate dalle schermate**, in tre giri:
1. colore tolto dagli stati "normali" (Disponibile, Consegnato);
2. sfocatura tolta dagli sfondi delle finestre;
3. indicatori in griglia 2×2 su telefono;
4. tabelle che su telefono mostrano codice e nome nella stessa cella e nascondono le colonne secondarie;
5. griglie protette dagli sforamenti;
6. grafico più basso e valore mostrato solo al passaggio;
7. riquadro di scrittura dell'assistente con i margini corretti;
8. titolo dei documenti portato a h2.

## Test

**144/144** (49 unitari + 95 di integrazione).

**Nuovi test (12):**
- **9 unitari** su funzioni dell'interfaccia: unione dei passi della timeline, scontrino per le 3 scritture, link tra documenti, filtri, formattazione, colori di stato;
- **3 di integrazione:**
  - conteggio degli ordini per stato;
  - clienti per tipo;
  - ultime attività dell'agente, isolate per sessione.

**Controlli finali:**
- `npm run check`: verde;
- `npm run build`: 36 percorsi;
- `npm audit`: invariato, 4 segnalazioni moderate solo negli strumenti di sviluppo.

## Prove reali nel browser (30/11/2026, Ollama `qwen3.5:4b`)

| Prova | Esito | Evidenza |
|---|---|---|
| Domanda di lettura su MON-0001 | ✅ `check_stock` → risposta corretta (40 unità); timeline e riepilogo token/costi | — |
| Ordine di 2 MON-0001 per CUS-00017 | Il modello prima ha chiesto conferma **in chat**; dopo «Sì, procedi» ha proposto `create_order` → finestra con anteprima del server (705,16 €, giacenza 40 → 38) → **Approva** → `ORD-2026-01001`. Nel testo il modello aveva scritto «45 unità disponibili» (sbagliato); l'anteprima del server mostrava il valore vero | `assistente-conferma-ordine-scuro.jpg`, `assistente-ordine-creato-scuro.jpg` |
| Annullamento di ORD-2026-00238 | Il modello ha scritto «Eseguo l'annullamento…» **senza farlo** (limite noto, regola 10 non sempre rispettata); dopo «Procedi pure» → finestra (CAM-0002: 0 → 2, 363,56 €) → **Rifiuta** → `USER_REJECTED`. Verifica nel database: ordine ancora `confirmed`, giacenza CAM-0002 ancora 0 | `assistente-timeline-in-tempo-reale.jpg`, `assistente-conferma-annullamento.jpg`, `assistente-rifiuto-nessuna-scrittura.jpg` |
| Rettifica manuale di magazzino +5 su ACC-0001 | ✅ anteprima 60 → 65, conferma, movimento registrato | — |

## Problemi trovati e corretti

1. **Stato perso dopo un run in una conversazione nuova.**
   - Causa: l'indirizzo della pagina veniva cambiato durante il run.
   - Correzione: navigazione normale a fine lavoro e una istanza della pagina per conversazione.
2. **Avvisi del lint di React sugli effetti.**
   - Correzione: la conversazione arriva già caricata dal server e la preferenza del modello si legge con `useSyncExternalStore`.
3. **Diagrammi Mermaid fermi solo in sviluppo.**
   - In produzione funzionano.
   - I disegni ora sono in coda.

## Limiti noti

1. **Log e Test Center** sono essenziali: le funzioni complete arrivano nelle fasi 10 e 11.
2. **Il diagramma dei casi d'uso** è mostrato come sorgente PlantUML; l'SVG arriva nella FASE 13.
3. **Le preferenze dell'operatore** (modello, iterazioni) restano nel browser: non sono segreti e il server applica comunque i suoi limiti.
4. **Il modello principale Haiku 5.5** non è ancora stato provato: serve `ANTHROPIC_API_KEY`.
