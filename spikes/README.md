# Prove tecniche (spike) — FASE 01

Queste cartelle contengono il codice **usa e getta** con cui sono state verificate, prima di progettare il resto, le scelte tecniche più rischiose del Master Plan.
Il codice non fa parte dell'applicazione: resta nel repository come **evidenza** del processo di sviluppo, da citare nell'elaborato.
I file `spike-*-result.json` sono l'output **reale** delle esecuzioni del 30/11/2026: non sono stati modificati a mano.

| Spike | Cartella | Domanda | Esito |
|---|---|---|---|
| A | `mcp-v2/` | Il server MCP v2 (`@modelcontextprotocol/server` 2.4.0) funziona dentro una Route Handler di Next.js 16.4.6 senza stato? | ✅ Sì: `createMcpHandler` + `handler.fetch(request, { authInfo })` |
| B | `mcp-v2/` | Il token di conferma può viaggiare in `_meta` della `tools/call` senza passare dagli argomenti visti dal modello? | ✅ Sì: il tool lo legge in `ctx.mcpReq._meta` |
| C | `mcp-v2/` | Il controllo Bearer fatto da noi arriva ai tool? | ✅ Sì: `ctx.http.authInfo` (clientId, scopes) |
| D | `pg-tx/` | `pg` + `SELECT … FOR UPDATE` evita doppie vendite dell'ultimo pezzo? | ✅ Due ordini concorrenti → uno `OK`, uno `INSUFFICIENT_STOCK`; giacenza 0, 1 ordine |
| E | `pg-tx/` | Un `UPDATE` condizionale rende atomica la prenotazione del budget? | ✅ 10 prenotazioni concorrenti da 0,003 $ su 0,010 $ → solo 3 accettate (0,009 $) |
| F | `ollama/` | Un modello locale fa tool calling corretto? | ✅ `qwen3.5:4b` chiama `check_stock({items:[{sku:"MON-0001",quantity:5}]})`; ~1 s a caldo, 88 s al primo caricamento |
| G | — | La chiamata HTTP harness → `/api/mcp` funziona su una deployment Vercel protetta? | ⏸ Rimandata alla FASE 02/12: serve il login dell'utente a Vercel |

## Scoperte che cambiano il progetto

1. **Il client v2 di default parla il protocollo 2025** (`2025-11-25`). Con il server in modalità moderna (`legacy: 'reject'`) bisogna fissare la versione nel client:
   `new Client(info, { versionNegotiation: { mode: { pin: '2026-07-28' } } })`.
2. **Le eccezioni non gestite nei tool arrivano al client con il loro messaggio originale** (`"dettaglio interno da NON mostrare"`). Quindi ogni tool viene eseguito dentro un involucro che converte le eccezioni in `INTERNAL_ERROR` con messaggio generico e registra i dettagli solo nel log del server.
3. **Gli errori di validazione dello schema non sono eccezioni**: tornano come risultato con `isError: true` e testo `Input validation error: …`. L'harness li normalizza come `VALIDATION_ERROR`.
4. Un tool inesistente invece genera un `ProtocolError` lato client: anche questo va normalizzato (`TOOL_NOT_FOUND`).
5. Gli schemi JSON prodotti dall'SDK sono **draft 2020-12**: nell'harness si usa `Ajv2020` (non l'`Ajv` predefinito, che è draft-07).
6. **Nel test D il secondo tentativo con la stessa chiave di idempotenza ha restituito `INSUFFICIENT_STOCK`** invece del risultato già prodotto: il controllo di idempotenza va fatto **prima** di ogni verifica di business (la conferma già consumata restituisce il risultato salvato).
7. **Ollama usa di default un contesto di 4.096 token**: con 10 tool e la conversazione non basta. L'adattatore deve impostare `options.num_ctx` (es. 16.384) e `think: false`.
8. Latenze locali misurate (A): connessione 80 ms, `tools/list` 20 ms, `tools/call` 30 ms.

## Come rieseguire

```powershell
# A-B-C (serve Node 24)
cd spikes/mcp-v2; npm install; npx next dev -p 3101   # in un terminale
npx tsx client.ts                                      # in un altro

# D-E (serve Docker Desktop avviato)
cd spikes/pg-tx; npm install
docker run -d --name aba-spike-pg -e POSTGRES_PASSWORD=spike -e POSTGRES_DB=spike -p 127.0.0.1:55439:5432 postgres:17-alpine
$env:DATABASE_URL="postgres://postgres:spike@127.0.0.1:55439/spike"; node tx.mjs
docker rm -f aba-spike-pg

# F (serve Ollama con qwen3.5:4b)
curl http://127.0.0.1:11434/api/chat -d "@spikes/ollama/req.json"
```
