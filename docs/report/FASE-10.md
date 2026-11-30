# Report FASE 10 — Log e monitoraggio

**Data:** 30/11/2026 · **Esito:** ✅ **superata.**

## Deliverable

| Elemento | File |
|---|---|
| Servizio dei log, in sola lettura e filtrato per sessione: esecuzioni con conteggi, filtri e ricerca; dettaglio completo; esportazione; chiamate MCP; consumi per sessione e globali; costi reali; audit | `src/server/logs/log-service.ts` |
| Sezione "Log dell'agente" a schede: Esecuzioni, dettaglio di un'esecuzione, Chiamate MCP, Consumi AI, Stato del sistema, Audit (solo admin) | `src/app/(app)/log-agente/**`, `section-tabs.tsx` |
| Esportazione JSON (`ai-business-agent/run-export@1`) dalla UI e da riga di comando | `src/app/api/agent/runs/[id]/export/route.ts`, `scripts/export-run.ts` (`npm run logs:export`) |
| Controlli reali di database e server MCP (via HTTP, con token di sessione) | `src/server/agent-api/runtime.ts` (`dbSelfCheck`, `mcpSelfCheck`) |
| Azioni dell'admin: registrare il costo reale di un mese; verificare la disponibilità dei modelli (non consuma token). Entrambe con audit | `src/app/(app)/log-agente/actions.ts` |
| Conservazione dell'audit a 90 giorni nel cron | `AuditService.purgeExpired`, `src/app/api/cron/cleanup/route.ts` |
| Correzione del logger: i conteggi di token non vengono più oscurati | `src/server/logging/logger.ts` |
| Collegamento "Dettaglio completo nel log" nel riepilogo dell'assistente; funzione `plural` per i testi | `assistant-workspace.tsx`, `src/lib/format.ts` |
| Guida didattica 08, ADR-022 | `docs/didattica/08-log-e-monitoraggio.md`, `docs/adr/README.md` |

## Test

**152/152**: 50 unitari + 102 di integrazione su PostgreSQL reale.

**Nuovi test (9):**
- **7 di integrazione** (`tests/integration/logs/`):
  - conteggi, filtri e ricerca dentro la sessione;
  - dettaglio con l'ordine esatto delle chiamate MCP (`check_stock` → anteprima di `create_order` → esecuzione), correlationId, 3 chiamate al modello, conferma `consumed`;
  - dettaglio invisibile a un'altra sessione;
  - esportazione senza blocchi opachi;
  - conteggi MCP;
  - consumi di sessione dentro il totale globale;
  - costi reali accanto alla stima;
  - audit: cancellazione diretta rifiutata (42501), job che elimina solo le righe oltre i 90 giorni, autorizzazione che non sopravvive alla transazione.
- **2 unitari:** oscuramento dei token ma non dei conteggi; plurali.

**Controlli finali:**
- `npm run check`: verde;
- `npm run build`: verde (sei nuovi percorsi in `/log-agente`).

## Verifica nel browser (build di produzione, dati reali della sessione)

- **Esecuzioni:** le 5 richieste reali con Ollama. Il dettaglio dell'annullamento rifiutato mostra 10 passi, una sola chiamata MCP (l'anteprima, perché la scrittura non è mai partita), 2 chiamate al modello e la conferma "Rifiutata".
- **Esportazione:** file JSON scaricato. Senza token né segreti; 404 per un run di un'altra sessione.
- **Consumi:** totali coerenti, 30.400 + 747 = 31.147 token.
- **Stato del sistema:**
  - database in 15 ms;
  - server MCP via HTTP in 208 ms, con 10 strumenti di cui 3 di scrittura;
  - un modello utilizzabile.
- **Viste dell'amministratore:**
  - **Come le ho provate:** la password admin è casuale e nessuno la conosce, quindi ho usato una sessione admin **temporanea**, creata solo nel database locale con uno script tenuto fuori dal repository ed **eliminata a fine prova**.
  - **Consumi globali del mese:** 50 chiamate e 132.972 token, incluse le sessioni di prova delle fasi precedenti.
  - **Costo reale:** registrato quello **vero** di Ollama, novembre 2026, **0,00 $**, perché è un modello locale senza fatturazione.
  - **Verifica dei modelli:** 6 controllati, 1 disponibile; gli altri non hanno chiave.
  - **Audit:** sono comparse le azioni appena fatte.
  - **Pulizia finale:** eliminato l'utente temporaneo, le sue righe di audit sono rimaste **anonimizzate** (migrazione 0003).
- **Ispettore della skill** (build di produzione, 1440/768/390): **0 errori** su Esecuzioni, Dettaglio, Chiamate MCP, Consumi e Stato. Restano avvisi di "spazio vuoto" sugli elenchi, dovuti ai pochi dati di una sessione nuova (un solo run).

## Evidenze reali (`docs/evidence/fase-10/`)

6 esecuzioni reali con `qwen3.5:4b`, esportate con `npm run logs:export -- --latest 6`. Nessun segreto (verificato con una ricerca di JWT, `Bearer`, token di conferma e cookie).

| Run | Richiesta | Chiamate MCP |
|---|---|---|
| `3f3b18b9` | Ordine di 2 MON-0001 (approvato) | `create_order` anteprima → `create_order` eseguito |
| `6c1f92a9` | Annullamento di ORD-2026-00238 (rifiutato) | solo l'anteprima di `cancel_order` |
| `072126f9` | «Quali prodotti sono sotto il punto di riordino?» | `check_stock` con `filter: low_stock` |
| altri 3 | Letture e richieste in cui il modello ha chiesto conferma in chat | una lettura ciascuno |

**Osservazione per l'elaborato.** Alla domanda sul punto di riordino il modello ha elencato 3 prodotti. È corretto rispetto al filtro `low_stock` del tool, che però **esclude gli esauriti** (altri 3, anch'essi sotto soglia). È un'ambiguità nella definizione del tool, da valutare negli scenari della FASE 11.

## Sicurezza e conformità

- **Isolamento:** ogni vista dell'operatore è filtrata per sessione; consumi globali, costi reali e audit sono solo dell'admin, verificato sul server.
- **Esportazioni:** senza testi d'errore grezzi né blocchi opachi.
- **Azioni dell'admin:** registrate nell'audit.
- **`npm audit`:** invariato (4 segnalazioni moderate, solo negli strumenti di sviluppo).

## Limiti noti

1. **L'avviso di spazio vuoto** compare negli elenchi con pochi dati; con l'uso reale scompare.
2. **Le tabelle dei costi per scenario** si generano nella FASE 11, dagli esiti del Test Center.
3. **Il modello principale Haiku 5.5** non è ancora provato: serve `ANTHROPIC_API_KEY`.
