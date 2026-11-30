# Guida 06 — Conferme, API web e sicurezza

> Requisito H3 della traccia (**conferma umana prima delle scritture**) visto dal lato dell'interfaccia web, più le protezioni aggiunte in FASE 08. File da aprire: `src/server/agent-api/` e `src/app/api/`.

## 1. Le API dell'assistente

| Metodo e percorso | A cosa serve |
|---|---|
| `GET /api/agent/models` | Modelli selezionabili e se sono configurati (nessuna chiave esposta) |
| `POST /api/agent/runs` | Invia un messaggio → nuovo run. Con `Accept: text/event-stream` gli eventi arrivano in tempo reale |
| `GET /api/agent/runs/:id` | Stato del run (es. in attesa di conferma) |
| `GET /api/agent/runs/:id/events?after=N` | Passi già registrati dopo il numero N: ricostruisce la timeline |
| `POST /api/agent/runs/:id/cancel` | Interrompe il run e invalida la conferma aperta |
| `POST /api/agent/runs/:id/recover` | Riprende un run interrotto ("Riprendi") |
| `GET /api/confirmations` | Conferme aperte della sessione, con l'anteprima del server |
| `POST /api/confirmations/:id` | `{ "decision": "approve" \| "reject" }` → registra la decisione **e riprende il run** |
| `GET /api/agent/conversations` · `/:id` | Conversazioni, trascritto leggibile, token, costi, tempi |
| `GET /api/agent/budget` | Budget residuo (sessione, codice demo, globale) |
| `GET /api/health` | Stato per componente: database, MCP, fornitori |

Le route sono **sottili**: leggono cookie e intestazioni e passano tutto a `AgentApiService`, dove stanno le regole. Così le regole si testano senza HTTP (`tests/integration/agent-api/`).

## 2. Il percorso di un ordine, visto dal browser

1. Il browser invia `POST /api/agent/runs` con il testo e un `clientRequestId` generato da lui.
2. Lo streaming mostra:
   - `run_started`;
   - i passi (modello, `check_stock`, `get_customer`…);
   - `confirmation_required` con l'**anteprima calcolata dal server**: prezzi, IVA, giacenza prima e dopo.
3. La risposta finisce con `outcome` e stato `awaiting_confirmation`. Ora **nessun processo è attivo**: il run è solo salvato nel database.
4. L'utente clicca **Approva** → `POST /api/confirmations/:id`. Il server:
   1. controlla cookie e origine;
   2. registra la decisione (ricalcolando l'impronta dei dati: se sono cambiati, la conferma diventa non valida, C04);
   3. riprende il run.
5. L'harness ricalcola da solo il token di conferma (HMAC con il segreto del server) ed esegue la scrittura. Il token **non** passa mai dal browser né dal modello.

Evidenza reale: `docs/evidence/fase-08/api-smoke-ollama-qwen3.5-4b-prompt-v3.txt` (ordine `ORD-2026-01001`, giacenza da 40 a 38).

## 3. Le protezioni, una per una

| Minaccia | Protezione | Dove |
|---|---|---|
| Un sito esterno invia richieste a nome dell'utente (CSRF) | Cookie `SameSite=Lax` + controllo `Origin` = host su **ogni** POST | `assertSameOrigin` |
| Leggere i dati di un'altra sessione (IDOR) | Ogni query filtra per `session_id`; id di altre sessioni → 404; FK composte nel DB (C03) | `agent-api-service.ts` |
| Il modello si auto-approva | L'approvazione richiede cookie + clic; il token resta sul server | `confirmations/[id]` |
| Doppio clic, doppio invio | Stessa decisione → stesso esito; stesso `clientRequestId` → stesso run, senza consumare quota | `ConfirmationService.decide`, `prepare` |
| Invii a raffica, spesa fuori controllo | Limite di run per sessione (ora e giorno) e per indirizzo IP; un solo run attivo per sessione, garantito da un lucchetto nel DB; budget prenotato prima di ogni chiamata al modello (C02) | `hitRateLimit`, `RunStore.startOrGet`, `BudgetGuard` |
| Messaggi d'errore interni visibili | Gli eventi verso il browser contengono solo i codici d'errore; i testi grezzi restano nel DB | `public-payload.ts` |
| Stato del sistema usato per spiare | `/api/health` pubblico solo sì/no; dettagli solo admin o cron | `api/health` |
| L'operatore alza i limiti | Iterazioni e budget del run si possono solo **abbassare** | `prepare` |
| Furto del token MCP (SSRF) | L'indirizzo del server MCP viene **solo** da `APP_BASE_URL`, mai dall'intestazione Host della richiesta | `runtime.ts` |
| Evidenze finte | Il modello simulato è vietato nella chat web (403) | `resolveModel` |
| Fornitore guasto che blocca tutti | Interruttore: dopo 3 errori di servizio, 2 minuti di sospensione con messaggio chiaro | `circuit-breaker.ts` |
| Errori che rivelano dettagli interni | Errori previsti → messaggio chiaro; imprevisti → `error_id`, il dettaglio solo nei log | `apiHandler`, `sse.ts` |

## 4. Perché lo streaming SSE e non i WebSocket

- **SSE** è una normale risposta HTTP che resta aperta e manda righe `event:` / `data:`. Funziona con le funzioni serverless di Vercel.
- **WebSocket** richiederebbe un server sempre acceso.
- Se il browser si chiude a metà, il lavoro **continua** (`waitUntil`). Riaprendo la pagina, la UI rilegge i passi con `events?after=N`. Nessuna perdita, perché tutto è già in `agent_steps`.

## 5. Scoperte reali di questa fase

- Prova via HTTP con il modello locale e prompt v2: **13 controlli su 14**. Le API erano corrette; il modello ha scritto "Verifico ora la disponibilità…" e ha chiuso il turno senza farlo, quindi non ha mai proposto l'ordine.
- Correzione: regola 10 del prompt (v3). Le due esecuzioni successive: **19/19**. Una quarta, dopo le correzioni di sicurezza: di nuovo **13/14**, perché il modello ha riassunto le verifiche senza proporre l'ordine. Conclusione: con un modello da 4B il v3 riesce **2 volte su 3**. Il prompt aiuta ma non garantisce; la **sicurezza** invece non dipende dal modello, e in nessuna prova è avvenuta una scrittura senza conferma.
- Una **revisione di sicurezza** indipendente ha trovato una corsa reale: 10 avvii in parallelo creavano 4 run nella stessa sessione. Correzione: un lucchetto per sessione nel database (`pg_advisory_xact_lock`). Il test lo dimostra: senza lucchetto fallisce, con il lucchetto passa.
- Il cron di manutenzione, alla prima esecuzione reale, ha chiuso un run vecchio rimasto in attesa di una conferma già scaduta (`expiredWaiting: 1`).

## 6. Domande probabili all'esame

- **"Come impedite che una pagina malevola approvi un ordine?"** → Due difese:
  - il browser non manda il cookie `SameSite=Lax` nelle POST tra siti;
  - il server rifiuta qualsiasi POST con `Origin` diverso dal proprio host.

  Il test reale lo verifica (403).
- **"Che succede se l'utente chiude il browser durante il run?"** → Il run prosegue sul server, i passi restano nel database e alla riapertura la timeline si ricostruisce. Se il run era in attesa di conferma, resta in attesa fino alla scadenza (10 minuti), poi il cron lo chiude **senza scrivere nulla**.
- **"Perché decisione e ripresa nella stessa richiesta?"** → Se fossero due chiamate separate e la seconda non arrivasse, il run resterebbe sospeso a metà. Così basta un clic (ADR-020).

## 7. Esercizio

1. Avvia il database, Ollama e il server:
   ```powershell
   npm run dev
   ```
2. In un altro terminale lancia la prova delle API:
   ```powershell
   npm run api:smoke
   ```
3. Nell'output trova:
   - i due controlli CSRF (403);
   - la riga `CONFERMA RICHIESTA` con l'anteprima del server;
   - il controllo "Doppio clic su Approva: stesso esito".
4. Apri `scripts/api-smoke.ts` e trova dove viene impostata l'intestazione `origin` falsa.
