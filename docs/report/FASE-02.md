# Report FASE 02 — Inizializzazione del repository

**Data:** 30/11/2026 · **Esito:** ✅ superata in locale. Due attività aspettano l'accesso dello studente (push GitHub, deploy di prova su Vercel) e **non bloccano** le fasi 03–06, che sono locali.

## Deliverable

| Elemento | File |
|---|---|
| Progetto Next.js 16.4.6 + React 19.3.1, TypeScript **6.0.3 strict** (`noUncheckedIndexedAccess`, `noImplicitOverride`) | `package.json`, `tsconfig.json` |
| Tutte le dipendenze a **versione esatta** | `package.json` |
| Tailwind CSS 4.3.5 + shadcn/ui 4.23 (stile `radix-nova`, base Radix, icone Lucide, font Geist) | `components.json`, `src/app/globals.css`, `src/lib/utils.ts` |
| ESLint 9.39.5 + `eslint-config-next`: **divieto dei framework agentici** e **confini tra moduli** (harness ↛ servizi/MCP; servizi ↛ Next/MCP; server MCP ↛ harness; UI ↛ server) | `eslint.config.mjs` |
| Controllo delle dipendenze vietate anche indirette (520 pacchetti) | `scripts/check-forbidden-deps.ts` |
| Vitest 5 con progetti `unit` e `integration` | `vitest.config.ts` |
| Variabili d'ambiente validate con Zod, chiavi AI **facoltative** (C07), mai `NEXT_PUBLIC_` | `src/config/env.ts`, `.env.example` |
| PostgreSQL 17 locale dedicato (`aba-postgres`, porta 55432, database `aba` e `aba_test`) | `compose.yaml`, `docker/postgres/init/` |
| Header di sicurezza, `poweredByHeader: false` | `next.config.ts` |
| Endpoint `/api/health` | `src/app/api/health/route.ts` |
| CI GitHub Actions: controllo dipendenze, lint, tipi, test unitari, integrazione con Postgres, build, gitleaks | `.github/workflows/ci.yml` |
| README di base, licenza MIT, `.gitattributes` (LF), `.editorconfig`, `.nvmrc` | radice |

## Evidenze (esecuzioni reali del 30/11/2026)

| Controllo | Risultato |
|---|---|
| `npm run lint` | 0 errori, 0 avvisi |
| `npm run typecheck` | 0 errori |
| `npm run check:deps` | "Nessun framework agentico tra 520 pacchetti installati" |
| `npm test` | 2 file, **7 test superati**, tra cui 3 test che dimostrano che ESLint blocca davvero `ai`, `@langchain/core`, l'import dei servizi dall'harness e di `next/server` dai servizi |
| `next build` | ✅ (`/`, `/api/health`) |
| `GET /api/health` (dev) | `{"status":"ok", "checks":{"databaseConfigured":true}}` |
| Header su `/` | `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, nessun `X-Powered-By` |
| `docker compose up --wait` | `aba-postgres` healthy, PostgreSQL 17.12, database `aba` e `aba_test` presenti |

## Problemi trovati e risolti

1. **ESLint 10 non compatibile** con `eslint-plugin-react` (peer `^9.7`) → ESLint 9.39.5, registrato in `verifiche-tecniche.md`.
2. `shadcn init` installa le dipendenze con `^` → tutte riportate a versioni esatte.
3. Il pacchetto `cn` installato da shadcn è stato verificato: è del maintainer ufficiale (`shadcn`, repo `shadcn-ui/cn`).
4. Avvisi CRLF di Git su Windows → `.gitattributes` con `eol=lf`.
5. Il pacchetto `server-only` farebbe fallire i test Node → stub dedicato in Vitest.

## Sicurezza e conformità

- `.env.local` creato con segreti casuali **solo locali**; Git lo ignora (verificato con `git check-ignore`).
- Nessun dato reale.
- Il Postgres locale usa una password di sviluppo dichiarata come tale ed esposta solo su `127.0.0.1`.

## In attesa dell'intervento dello studente (non bloccante)

1. **GitHub:** creare il repository **privato** `ai-business-agent` e autorizzare il push (o installare `gh` ed eseguire `gh auth login`).
2. **Vercel:** login e collegamento del progetto, per il deploy di prova e lo spike G.

## Prossima fase

FASE 03 — Database PostgreSQL e dati sintetici (schema Drizzle delle 26 tabelle, migrazioni, trigger, FK composte, seed deterministico, test d'integrità).
