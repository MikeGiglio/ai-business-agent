# Report FASE 01 — Progettazione architetturale

**Data:** 30/11/2026 · **Esito:** ✅ superata, con un punto rimandato (spike G) che non blocca le fasi successive.

## 1. Obiettivi

Congelare l'architettura v1.1 integrando le correzioni C01–C10, verificare con prove reali le scelte rischiose e verificare versioni, modelli, prezzi e nome dell'impresa.

## 2. Prerequisiti verificati

| Prerequisito | Esito |
|---|---|
| Cartella di lavoro `C:\Users\micha\Desktop\PW` | ✅ vuota all'inizio, ora repository Git (`main`) |
| Node.js 24 / npm | ✅ 24.11.1 / 11.6.2 |
| Docker Desktop | ✅ 29.8.1. Era spento ed è stato avviato; i container di altri progetti non sono stati toccati |
| Ollama | ✅ 0.34.2 con `qwen3.5:4b` e `qwen3.5:2b` già installati |
| GPU / RAM | RTX 5070 Laptop 8 GB / 16 GB |
| GitHub CLI, Vercel CLI, neonctl | ❌ non installati: serviranno con l'intervento dello studente (FASE 02/12) |

## 3. Deliverable

| Deliverable | File |
|---|---|
| Master Plan v1.1 | `docs/01-architettura/master-plan.md` |
| Analisi della traccia | `docs/00-requisiti/analisi-traccia.md` |
| Matrice di conformità (R, C, U) | `docs/00-requisiti/matrice-conformita.md` |
| Database v1.1 (26 tabelle, FK composte, ledger, budget) | `docs/01-architettura/database.md` |
| Contratti dei 10 tool | `docs/01-architettura/tool-mcp.md` |
| Harness, HITL, budget, recupero | `docs/01-architettura/harness-e-hitl.md` |
| Sicurezza e isolamento | `docs/01-architettura/sicurezza.md` |
| 18 scenari di test | `docs/01-architettura/scenari-test.md` |
| 19 ADR | `docs/adr/README.md` |
| Bozze dei diagrammi (casi d'uso, sequenza, stati, architettura) | `docs/diagrams/` |
| Verifiche (versioni, modelli, prezzi, nome) | `docs/01-architettura/verifiche-tecniche.md` |
| Prove tecniche con output reali | `spikes/` |
| Registro AI | `docs/ai-usage/registro-attivita.md` |

## 4. Prove tecniche (evidenze reali)

| Spike | Risultato | Evidenza |
|---|---|---|
| A — MCP v2 in Next 16.4.6 | ✅ connessione 80 ms, `tools/list` 20 ms, `tools/call` 30 ms; schemi JSON 2020-12; 401 senza token | `spikes/mcp-v2/spike-mcp-result.json` |
| B — token in `_meta` | ✅ ricevuto in `ctx.mcpReq._meta` | idem |
| C — `authInfo` ai tool | ✅ `ctx.http.authInfo` | idem |
| D — `FOR UPDATE` concorrente | ✅ un solo ordine sull'ultimo pezzo | `spikes/pg-tx/spike-pg-result.json` |
| E — budget atomico | ✅ 3 prenotazioni su 10, totale 0,009 ≤ 0,010 | idem |
| F — Ollama tool calling | ✅ `check_stock` corretto, 1,0 s a caldo | `spikes/ollama/spike-ollama-result.json` |
| G — MCP interno su preview Vercel | ⏸ rimandato (serve il login Vercel dello studente) | — |

## 5. Problemi trovati e corretti nella progettazione

1. Il client MCP v2 usa di default il protocollo 2025 → versione fissata a `2026-07-28`.
2. Le eccezioni dei tool mostrano il messaggio interno → involucro `safeExecute`.
3. L'idempotenza va controllata **prima** dei controlli di business (spike D).
4. Ollama con contesto di 4.096 token → `num_ctx` configurabile in `ai_models.request_options`.
5. TypeScript 7 non è compatibile con `typescript-eslint` → TypeScript 6.0.3.
6. Anthropic: `temperature` restituisce errore 400 sui modelli attuali → non viene inviata.
7. OpenAI `gpt-6-luna`: tool in Chat Completions solo con `reasoning_effort: "none"`.

## 6. Criteri di accettazione

| Criterio | Esito |
|---|---|
| Prove tecniche critiche superate | ✅ A–F |
| Correzioni C01–C10 integrate nella progettazione | ✅ (matrice, sezione B) |
| Nessun requisito obbligatorio senza mappatura | ✅ R01–R28 |
| Versioni e modelli verificati su fonti ufficiali | ✅ (un campo OpenAI da confermare con chiamata reale) |
| Nessuna evidenza inventata | ✅ output reali salvati |

## 7. Sicurezza e conformità

- Nessun segreto creato o salvato.
- `.gitignore` esclude `.env*`.
- Spike con credenziali solo locali e temporanee (Postgres di prova rimosso).

## 8. Prossima fase

FASE 02 — Inizializzazione del repository: scaffold Next.js 16.4.6, TypeScript 6.0.3 strict, Tailwind 4, shadcn, ESLint con confini e divieti, Vitest, Docker Compose, validazione delle variabili d'ambiente, CI. Il push su GitHub e il deploy di prova su Vercel aspettano l'intervento dello studente.
