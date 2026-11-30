# Report FASE 05 — Server MCP e Client MCP

**Data:** 30/11/2026 · **Esito:** ✅ superata.

## Deliverable

| Elemento | File |
|---|---|
| Endpoint `POST /api/mcp` (Streamable HTTP, protocollo 2026-07-28, senza stato) | `src/app/api/mcp/route.ts` |
| Server: verifica JWT, controllo Origin, rate limit per sessione, factory `McpServer`, `safeExecute`, registro delle esecuzioni | `src/server/mcp-server/server.ts` |
| Modello a oggetti dei tool: `NovaDeskTool` → `ReadTool` / `WriteTool`, `ToolRegistry` | `tool.ts`, `registry.ts` |
| **10 tool** (7 lettura, 3 scrittura) con descrizioni in italiano e **schemi di ingresso e di uscita** | `tools/read-tools.ts`, `tools/write-tools.ts`, `tools/output-schemas.ts` |
| Esecuzione delle scritture con conferma lato server: anteprima → verifica → impronta con righe bloccate → savepoint → replay idempotente | `write-executor.ts` |
| Conferme: hash degli argomenti (JSON canonico), impronta dei dati, token HMAC, `ConfirmationService.decide` con ricontrollo C04 | `src/server/confirmation/*` |
| Token MCP (JWT HS256, 5 minuti, `sid`/`sub`/`rid`/`scope`/`aud`/`iss`) | `src/server/security/mcp-token.ts` |
| Client: `McpToolGateway` (discovery con classificazione prudente, chiamate con timeout e `_meta`, errori normalizzati) | `src/server/mcp-client/mcp-tool-gateway.ts` |
| Operazioni di scrittura uniformi, riusate da server MCP e conferme | `src/server/services/write-operations.ts` |
| **Documentazione dei tool generata dal codice** (1.908 righe: descrizione, effetti, annotazioni, esempio, schemi JSON) | `docs/tools/README.md` (`npm run docs:tools`) |
| Prova end-to-end sull'endpoint reale | `scripts/mcp-smoke.ts` (`npm run mcp:smoke`) |
| Guida didattica | `docs/didattica/03-server-mcp.md` |

## Evidenze (esecuzioni reali del 30/11/2026)

**Test automatici: 72/72** (16 nuovi d'integrazione MCP attraverso il client e il protocollo reali), tra cui:
- `tools/list` → 10 tool, tutti con schema di uscita; esattamente 3 di scrittura;
- token falso → `UNAUTHORIZED`;
- i 7 tool di lettura rispondono con dati conformi allo schema di uscita;
- errori normalizzati: `VALIDATION_ERROR` (anche "items e filter insieme"), `TOOL_NOT_FOUND`, `NOT_FOUND`;
- **chiamata diretta di scrittura senza conferma → `CONFIRMATION_REQUIRED`, DB invariato (TS-15b)**;
- quantità −3 → `VALIDATION_ERROR`, nessuna conferma creata (TS-10);
- **flusso completo:** anteprima (totale 1.762,90 €) → approvazione → esecuzione (`ORD-2026-01001`, giacenza 40 → 35, movimento collegato all'esecuzione MCP, attore `agent`) → **replay con lo stesso token: stesso ordine, `idempotent_replay: true`, nessuna seconda scrittura** (TS-06, TS-18);
- conferma rifiutata → `CONFIRMATION_INVALID`, DB invariato (TS-07);
- **C04 all'approvazione:** stock cambiato dopo l'anteprima → `invalidated`, nessun token;
- **C04 all'esecuzione:** stock cambiato dopo l'approvazione → `CONFIRMATION_STALE`, il +20 non viene applicato;
- argomenti modificati dopo l'approvazione (5 → 6) → `CONFIRMATION_INVALID`;
- conferma di un'altra sessione → `CONFIRMATION_INVALID` / `NOT_FOUND` (C03);
- conferma scaduta → `CONFIRMATION_EXPIRED`;
- token con sola lettura → `FORBIDDEN` sulle scritture;
- eccezione interna con un "segreto" nel messaggio → `internal_error`, nessun segreto nella risposta;
- ogni chiamata registrata in `mcp_tool_executions` con esito, hash e durata.

**Prova HTTP reale** (`npm run mcp:smoke` contro `next dev` sulla porta 3210, output in `docs/evidence/fase-05/mcp-smoke.json`):

| Passo | Risultato |
|---|---|
| `POST /api/mcp` senza token | `401 UNAUTHORIZED` |
| `tools/list` in rete | 10 tool con classificazione corretta |
| `search_products` "monitor 27" disponibili | 130 ms → MON-0001, MON-0003, MON-0007 |
| `check_stock` MON-0001 × 5 | disponibili 40, sufficiente |
| `create_order` in anteprima | `confirmation_required`, totale 1.762,90 € |
| `create_order` senza conferma | `CONFIRMATION_REQUIRED` |

Lint, controllo dei tipi, controllo delle dipendenze (850 pacchetti, nessun framework agentico) e build: ✅.

## Problemi trovati e risolti

1. MCP richiede che la radice dello schema d'ingresso sia un oggetto → `check_stock` e `get_customer` usano campi facoltativi con un controllo "uno solo", poi il servizio riceve la forma esatta.
2. Il campo `categorySlug` usava camelCase, unico tra gli output → rinominato `category_slug` per coerenza degli schemi.
3. **Token di conferma e recupero:** un token casuale salvato solo come hash avrebbe reso impossibile il retry dopo un crash → HMAC dell'id della conferma con il segreto del server (motivazione in `hashing.ts` e nella guida 03). È una **modifica di progetto rispetto al Master Plan v1.1 (§7.1)**, documentata qui e nell'ADR-006 aggiornato.

## Sicurezza e conformità

- Nessuna scrittura possibile senza conferma approvata, verificato sia nei test sia sul server reale.
- La sessione arriva solo dal JWT; le conferme sono legate a sessione, utente, tool, argomenti e dati.
- I messaggi d'errore interni non trapelano.

## Prossima fase

FASE 06 — Agent Harness: ciclo agentico scritto a mano, politiche, validazione Ajv2020, 13 condizioni di arresto, sospensione e ripresa sulle conferme, lease e passi idempotenti, budget atomico, `MockProvider` deterministico, CLI. **Traguardo M1: nucleo conforme alla traccia.**
