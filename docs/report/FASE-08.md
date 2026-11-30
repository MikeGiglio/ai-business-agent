# Report FASE 08 — Human-in-the-loop via web e sicurezza

**Data:** 30/11/2026 · **Esito:** ✅ **superata**, con il modello locale. Il modello principale Claude Haiku 5.5 resta da provare quando arriva la chiave (vedi FASE 07).

## Deliverable

| Elemento | File |
|---|---|
| Servizio applicativo dell'assistente: validazione Zod, modelli ammessi, limiti "solo più bassi", quote per sessione, decisione + ripresa, letture per la UI, manutenzione | `src/server/agent-api/agent-api-service.ts` |
| Composizione nel server web (harness, client MCP, fornitori, interruttore); URL MCP solo da `APP_BASE_URL` | `src/server/agent-api/runtime.ts` |
| Streaming **SSE** con battito periodico, lavoro che prosegue se il browser si disconnette (`waitUntil`), errori sicuri | `src/server/agent-api/sse.ts` |
| 12 nuove route API (agent, confirmations) + `/api/health` per componente + cron esteso | `src/app/api/**` |
| Interruttore per fornitore (3 errori di servizio → 2 minuti di sospensione) | `src/server/providers/circuit-breaker.ts` |
| Prompt **v3** (regola 10), nato dalla prova reale | `src/server/harness/prompt-builder.ts` |
| Prova end-to-end delle API via HTTP | `scripts/api-smoke.ts` (`npm run api:smoke`) |
| ADR-020, guide didattiche 05 e 06 | `docs/adr/README.md`, `docs/didattica/` |

## Test automatici

**132/132**: 40 unitari + 92 di integrazione su PostgreSQL reale.
- **17 nuovi test di integrazione** (`tests/integration/agent-api/`), di cui 3 nati dalla revisione di sicurezza:
  - corpi non validi;
  - mock vietato;
  - modello senza chiave, fornitore disattivato, assistente spento;
  - limiti "solo più bassi";
  - quota 429 con doppio invio non conteggiato;
  - approvazione con token mai restituito e doppio clic idempotente;
  - rifiuto;
  - isolamento tra sessioni;
  - annullamento che invalida la conferma;
  - eventi dopo `seq`;
  - trascritto senza blocchi opachi;
  - budget;
  - streaming SSE ed evento `error`;
  - manutenzione;
  - 10 avvii paralleli → un solo run;
  - quota per indirizzo IP;
  - filtro dei messaggi d'errore grezzi.
- **4 nuovi test unitari** sull'interruttore dei fornitori.

Il modello in questi test è il `MockProvider`, con risposte scritte a mano: verificano il **codice**, non il comportamento di un modello.

Controlli finali:
- `npm run check`: lint, tipi, dipendenze vietate e test unitari verdi;
- `npm run build`: 21 route compilate.

## Evidenze reali (30/11/2026, `docs/evidence/fase-08/`)

Prova via HTTP vero: Next.js in sviluppo su `localhost:3210`, sessione demo con cookie, Ollama `qwen3.5:4b` su RTX 5070.

| Esecuzione | Prompt | Controlli | Note | File |
|---|---|---|---|---|
| 1 | v2 | **13/14** ❌ | Tutte le API corrette. Il modello ha chiamato `get_customer`, poi ha scritto "Verifico ora la disponibilità…" e ha **chiuso il turno** senza proporre l'ordine | `api-smoke-ollama-qwen3.5-4b-prompt-v2.*` |
| 2 | v3 | **19/19** ✅ | `create_order` proposto subito; anteprima del server (2 × 289 € + IVA = 705,16 €, giacenza 40 → 38); approvazione via API → `ORD-2026-01001` | `…-prompt-v3.*` |
| 3 | v3 | **19/19** ✅ | Sequenza completa `get_customer` → `check_stock` → anteprima → approvazione | `…-prompt-v3-run2.*` |
| 4 | v3 (dopo le correzioni di sicurezza) | **13/14** ❌ | Tutte le API corrette. Il modello ha verificato cliente e disponibilità, poi ha **riassunto e chiuso il turno** senza proporre l'ordine | `…-prompt-v3-dopo-revisione.*` |

**Lettura onesta dei risultati.** Con il prompt v3 il flusso di scrittura è riuscito **2 volte su 3**. Il prompt non è stato ritoccato ancora per "far passare" la prova: la variabilità di un modello da 4B è un dato da discutere nell'elaborato (FASE 11, ripetizioni nel Test Center). In **nessuna** esecuzione è avvenuta una scrittura senza conferma.

Controlli verificati (quelli sulla conferma solo nelle esecuzioni 2 e 3, in cui il modello ha proposto l'ordine):
- 401 senza cookie;
- 403 senza `Origin` e con origine esterna (anche sull'approvazione);
- 400 su corpo non valido;
- 403 sul mock;
- 404 su conferma inesistente e su id non valido;
- streaming completo (`run_started` … `outcome`);
- doppio invio → stesso run;
- eventi passati;
- 409 su un nuovo messaggio durante una conferma aperta;
- token di conferma assente;
- doppio clic → stesso esito.

Altre verifiche:
- **Versione del prompt** controllata nel database (`agent_runs.prompt_version`): v2 per l'esecuzione 1, v3 per la 2.
- **Cron reale** (`/api/cron/cleanup`):
  - 401 senza segreto;
  - con il segreto ha chiuso 1 run rimasto in attesa di una conferma scaduta (`expiredWaiting: 1`).
- **Evidenze senza segreti:** cercati JWT, `Bearer`, token di conferma e cookie, nessuna corrispondenza.

Costo: 0 $. Il modello è locale e ha prezzo 0 nel catalogo; i token riportati sono quelli reali di Ollama.

## Sicurezza e conformità

- CSRF su tutte le POST nuove, isolamento per sessione su ogni lettura, quote per sessione, limiti solo abbassabili, URL MCP non manipolabile, mock vietato in chat (C09), errori senza dettagli interni.
- `npm audit`: invariato rispetto alla FASE 07 (4 moderate in `esbuild` di `drizzle-kit`, solo sviluppo).

## Revisione di sicurezza

Un sotto-agente in **sola lettura** ha rivisto il codice nuovo. Ha confermato come corretti:
- isolamento tra sessioni;
- CSRF su tutte le POST;
- token di conferma mai esposto;
- URL MCP non manipolabile;
- concorrenza su decisione, ripresa e annullamento.

Ha segnalato 7 punti, nessuno grave. Le correzioni:

| # | Segnalazione | Gravità | Correzione | Verifica |
|---|---|---|---|---|
| 1 | Avvii paralleli con `clientRequestId` diversi creano più run attivi nella stessa sessione | Media | Lucchetto `pg_advisory_xact_lock` per sessione in `startOrGet` | Test con 10 avvii paralleli. **Senza lucchetto: 4 run creati** (bug reale confermato); con il lucchetto: 1 |
| 2 | `/api/health` pubblico rivela fornitori, latenze e sospensioni, e interroga il DB a ogni chiamata | Media/bassa | Risposta pubblica solo sì/no; dettagli con il segreto del cron o la sessione admin; cache di 10 s | Prova HTTP: pubblico `{database, mcp}`, con segreto anche i dettagli |
| 3 | Un utente può far sospendere un fornitore a tutti (timeout causati dalla scadenza del proprio run) | Bassa/media | Le interruzioni decise dal chiamante non contano; interruttore per fornitore **e modello** | Nuovo test unitario |
| 4 | Testo d'errore grezzo (SDK, rete) visibile negli eventi | Bassa | Filtro `public-payload.ts` su eventi SSE e su `/events`: solo codici; nel DB resta tutto per il debug | Nuovo test |
| 5 | `maxIterations` poteva salire da 8 a 15 | Bassa | Ora solo più basso del valore globale | Test aggiornato |
| 6 | Quota solo per sessione: più sessioni = più quota | Bassa | Quota aggiuntiva per indirizzo IP (3 × quella per sessione) | Nuovo test |
| 7 | Errori di dominio nello streaming mostrati come "errore interno"; `readJson` legge tutto il corpo prima del controllo | Bassa | Stessa mappatura delle risposte JSON (`errorToResponseBody`); rifiuto anticipato con `Content-Length` | Test SSE esistente |

**Non corretto, documentato:** un annullamento mentre **un altro processo** sta eseguendo il run restituisce solo lo stato, senza fermarlo. Le scritture richiedono comunque la conferma, quindi l'effetto è solo sul costo, che resta coperto dal budget.

## Limiti noti e cose da fare

1. **Ollama su Vercel:** `OLLAMA_HOST` ha un valore predefinito, quindi il fornitore risulta "configurato" anche online, dove Ollama non c'è. In FASE 12 andrà disattivato con `ai.enabled_providers`.
2. L'interruttore è in memoria del singolo processo (protezione di cortesia; budget e quote restano nel database).
3. Il modello principale (Haiku 5.5) non è ancora provato: serve `ANTHROPIC_API_KEY`.
