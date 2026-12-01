# Progettazione del database — v1.1 (FASE 01)

PostgreSQL 18.7 sia su Neon in produzione sia in Docker in locale (allineati in FASE 14) · ORM Drizzle 0.45 · driver `pg`.
Questa versione integra le correzioni **C01** (storico consumi indipendente), **C02** (budget atomico), **C03** (nessun riferimento tra sessioni), **C04** (versioni per invalidare le conferme), **C05** (idempotenza e recupero), **C06** (modelli configurabili).

## 1. Convenzioni

- Nomi `snake_case`; chiavi primarie `uuid DEFAULT gen_random_uuid()` (salvo dove indicato).
- Date `timestamptz`; importi `numeric(12,2)`; costi AI `numeric(14,6)` (frazioni di centesimo). Mai `float` per i soldi.
- Enum nativi Postgres; vincoli `CHECK` per le regole semplici.
- Estensioni: `pgcrypto` (hash), `pg_trgm` (ricerca testuale), `citext` (email). Tutte disponibili su Neon.
- **Colonna `version`** su `products`, `customers`, `inventory`, `orders`: un trigger `BEFORE UPDATE` la incrementa a ogni modifica. Serve a capire se un'anteprima è ancora valida (C04).
- Ogni chiave esterna ha una regola `ON DELETE` esplicita.

## 2. Gruppi di tabelle (26)

| Gruppo | Tabelle | Ciclo di vita |
|---|---|---|
| Identità e configurazione | `users`, `access_codes`, `demo_sessions`, `app_settings`, `ai_models`, `rate_limit_counters` | Permanenti (le sessioni scadono) |
| Anagrafiche condivise (sola lettura per l'agente) | `categories`, `products`, `customers` | Seed, mai cancellate |
| Dati transazionali **per sessione** | `inventory`, `inventory_movements`, `orders`, `order_items` | Ripristinabili, cancellati con la sessione |
| Agente **per sessione** | `agent_conversations`, `agent_messages`, `agent_runs`, `agent_steps`, `mcp_tool_executions`, `pending_confirmations` | Cancellati con la sessione |
| **Consumi e budget (indipendenti dalle sessioni)** | `ai_usage_ledger`, `budget_counters`, `budget_reservations`, `ai_cost_reconciliations` | **Mai cancellati da reset o scadenza** |
| Test | `test_scenarios`, `test_executions` | Lo storico degli esiti resta |
| Audit | `audit_logs` | Solo aggiunta, conservazione 90 giorni |

## 3. Enum

`user_role` (admin, operator) · `session_kind` (demo, test_sandbox, cli) · `session_status` (active, expired, revoked) · `customer_type` (business, consumer) · `order_status` (pending, confirmed, shipped, delivered, cancelled) · `order_channel` (seed, web_ui, agent) · `movement_type` (initial_load, sale, cancellation_restock, restock, damage, inventory_count, return, correction) · `actor_type` (system, user, admin, agent, test_runner) · `ai_provider` (anthropic, openai, gemini, ollama, mock) · `run_trigger` (chat, cli, test_runner) · `run_status` (running, awaiting_confirmation, interrupted, completed, stopped, failed) · `stop_reason` (completed, max_iterations, run_timeout, budget_exceeded, token_limit, consecutive_tool_errors, loop_detected, tools_unavailable, provider_error, output_truncated, confirmation_expired, cancelled_by_user, internal_error) · `message_role` (user, assistant, tool) · `step_type` (run_started, model_request, model_response, tool_validation, tool_call, tool_result, confirmation_requested, confirmation_decided, retry, recovery, error, stop) · `step_status` (started, completed, failed) · `tool_access` (read, write) · `tool_mode` (preview, execute) · `tool_outcome` (success, validation_error, business_error, confirmation_required, confirmation_invalid, confirmation_stale, confirmation_expired, idempotent_replay, unauthorized, internal_error, timeout) · `confirmation_status` (pending, approved, rejected, expired, invalidated, consumed, failed) · `usage_source` (reported, estimated, unavailable) · `budget_scope` (global, access_code, session, run) · `reservation_status` (reserved, settled, released, expired_charged) · `test_category` (read, write, anomaly, security) · `test_status` (passed, failed, error) · `confirmation_policy` (none, approve, reject, no_decision, approve_after_expiry) · `app_environment` (local, preview, production).

## 4. Isolamento tra sessioni con chiavi esterne composte (C03)

Regola: **ogni tabella di sessione ha `session_id NOT NULL`, una chiave `UNIQUE (session_id, id)` e punta alle altre tabelle di sessione con una FK composta `(session_id, x_id) → tabella(session_id, id)`.**
Così il database stesso rifiuta (errore `23503`) un ordine della sessione A collegato a una conferma della sessione B, anche se il codice avesse un bug.

| Tabella figlia | FK composta | Tabella madre | ON DELETE |
|---|---|---|---|
| `inventory` | `(session_id)` | `demo_sessions(id)` | CASCADE |
| `inventory_movements` | `(session_id, product_id)` | `inventory(session_id, product_id)` | CASCADE |
| `inventory_movements` | `(session_id, order_id)` | `orders(session_id, id)` | NO ACTION |
| `inventory_movements` | `(session_id, tool_execution_id)` | `mcp_tool_executions(session_id, id)` | NO ACTION |
| `orders` | `(session_id, confirmation_id)` | `pending_confirmations(session_id, id)` | NO ACTION |
| `order_items` | `(session_id, order_id)` | `orders(session_id, id)` | CASCADE |
| `agent_conversations` | `(session_id, user_id)` | `demo_sessions(id, user_id)` | CASCADE |
| `agent_runs` | `(session_id, conversation_id)` | `agent_conversations(session_id, id)` | CASCADE |
| `agent_messages` | `(session_id, conversation_id)` · `(session_id, run_id)` | `agent_conversations` · `agent_runs` | CASCADE · NO ACTION |
| `agent_steps` | `(session_id, run_id)` | `agent_runs(session_id, id)` | CASCADE |
| `mcp_tool_executions` | `(session_id, run_id)` (run facoltativo) | `agent_runs(session_id, id)` | NO ACTION |
| `pending_confirmations` | `(session_id, run_id)` · `(session_id, user_id)` | `agent_runs` · `demo_sessions(id, user_id)` | CASCADE |

Le FK verso le anagrafiche condivise (`products`, `customers`, `categories`) sono semplici e `RESTRICT`: il catalogo non si cancella.
Il `session_id` arriva **sempre** dal cookie o dal token firmato, mai dai parametri dei tool. Postgres RLS è un livello opzionale in più.

## 5. Dizionario dati

### 5.1 Identità e configurazione

**`users`** — chi opera. `id`, `role user_role`, `display_name varchar(80)`, `email citext NULL UNIQUE`, `password_hash text NULL` (scrypt, solo admin), `created_at`, `last_login_at`.
CHECK: un admin ha email e hash.

**`access_codes`** — codici demo (es. quello per il docente). `id`, `label varchar(80)`, `code_hash char(64) UNIQUE` (HMAC-SHA256 con pepper), `max_sessions int > 0`, `sessions_created int ≥ 0` (≤ max), `monthly_budget_usd numeric(10,4)`, `session_budget_usd numeric(10,4)`, `expires_at`, `is_active`, `created_by → users SET NULL`, `created_at`.

**`demo_sessions`** — spazio di lavoro isolato. `id`, `user_id → users CASCADE`, `access_code_id → access_codes SET NULL`, `kind session_kind`, `token_hash char(64) UNIQUE`, `status`, `preferences jsonb` (provider, modello, max iterazioni entro i limiti admin), `next_order_seq int DEFAULT 1001`, `data_version int`, `reset_count int`, `created_at`, `last_seen_at`, `expires_at` (> created_at).
`UNIQUE (id, user_id)` (per le FK composte). Indici: `(status, expires_at)`, `user_id`.

**`app_settings`** — impostazioni globali modificabili solo dall'admin. `key varchar(80) PK`, `value jsonb`, `updated_by → users SET NULL`, `updated_at`. Esempi: provider abilitati, limiti massimi, budget mensile globale, interruttore AI.

**`ai_models`** (C06) — catalogo dei modelli, **modificabile senza toccare il codice**. `id`, `provider ai_provider`, `model_id varchar(120)`, `display_name`, `tier` (primary/advanced/alternative/local), `enabled bool`, `is_default bool`, `supports_tools bool`, `context_window int`, `max_output_tokens int`, `default_max_output_tokens int`, `pricing jsonb` (valuta, input/output/cache per MTok, scaglioni), `pricing_source_url text`, `pricing_verified_at date`, `request_options jsonb` (es. `reasoning_effort: "none"` per OpenAI, `num_ctx: 16384` per Ollama), `availability_status` (available/unavailable/unknown), `availability_checked_at`, `availability_detail text`, `updated_by`, `updated_at`.
`UNIQUE (provider, model_id)`; indice parziale unico: un solo `is_default`.

**`rate_limit_counters`** — `key text`, `window_start timestamptz`, `count int`, PK `(key, window_start)`. Aggiornamento atomico con `INSERT … ON CONFLICT DO UPDATE`.

### 5.2 Anagrafiche condivise

**`categories`** — `id`, `slug varchar(60) UNIQUE`, `name varchar(80) UNIQUE`, `description`.

**`products`** — `id`, `sku varchar(12) UNIQUE` (CHECK `^[A-Z]{3}-[0-9]{4}$`), `name varchar(140)`, `description text`, `category_id → categories RESTRICT`, `brand varchar(60)`, `unit_price numeric(10,2) > 0`, `vat_rate numeric(4,2)` (0–30), `attributes jsonb`, `is_active`, `version`, `created_at`, `updated_at`.
Indici: `category_id`, GIN trigram su `name`.

**`customers`** — `id`, `customer_code varchar(10) UNIQUE` (`CUS-00017`), `customer_type`, `company_name varchar(140) NULL`, `first_name`, `last_name varchar(60)`, `email citext UNIQUE` (**CHECK dominio `example.com` o `example.org`**, riservati da RFC 2606), `city`, `province char(2)`, `region`, `is_active`, `version`, `created_at`.
CHECK: un cliente business ha `company_name`. Nessun telefono, nessun indirizzo reale. Indici trigram su `last_name`, `company_name`.

### 5.3 Dati transazionali per sessione

**`inventory`** — PK `(session_id, product_id)`; `quantity_on_hand int ≥ 0`, `reorder_level int ≥ 0`, `location varchar(20)`, `version`, `updated_at`.
Stato calcolato: `esaurito` (0) · `limitato` (≤ soglia di riordino) · `disponibile`.

**`inventory_movements`** — `id`, `session_id`, `product_id`, `movement_type`, `quantity_delta int ≠ 0`, `quantity_after int ≥ 0`, `order_id NULL`, `tool_execution_id NULL`, `actor_type`, `reason varchar(300)`, `created_at`. Indice `(session_id, product_id, created_at DESC)`.

**`orders`** — `id`, `session_id`, `order_number varchar(20)` (`ORD-2026-01042`), `customer_id → customers RESTRICT`, `status`, `channel`, `subtotal`, `vat_amount`, `total numeric(12,2)` (CHECK `total = subtotal + vat_amount`), `notes varchar(500)`, `idempotency_key uuid NULL`, `confirmation_id NULL`, `version`, `created_at`, `updated_at`, `cancelled_at`, `cancellation_reason`.
`UNIQUE (session_id, order_number)`, **`UNIQUE (session_id, idempotency_key)`**, `UNIQUE (session_id, id)`. CHECK `(status = 'cancelled') = (cancelled_at IS NOT NULL)`. Indici `(session_id, customer_id, created_at DESC)`, `(session_id, status)`, `(session_id, created_at)`.

**`order_items`** — `id`, `session_id`, `order_id`, `product_id → products RESTRICT`, `quantity int` 1–1000, `unit_price numeric(10,2)` (copiato al momento dell'ordine), `vat_rate`, `line_total` (CHECK `= quantity × unit_price`). `UNIQUE (order_id, product_id)`.

### 5.4 Agente (per sessione)

**`agent_conversations`** — `id`, `session_id`, `user_id`, `title varchar(140)`, `created_at`, `updated_at`. Indice `(session_id, updated_at DESC)`.

**`agent_messages`** — storico **normalizzato** da cui si ricostruisce il contesto del modello. `id`, `session_id`, `conversation_id`, `run_id NULL`, `seq int`, `role message_role`, `content jsonb` (blocchi `text` · `tool_call{id,name,arguments}` · `tool_result{call_id,ok,data|error}` · `provider_opaque{provider, payload}` per i blocchi da restituire tali e quali, es. ragionamento firmato di Anthropic), `created_at`. `UNIQUE (conversation_id, seq)`.

**`agent_runs`** — un'esecuzione del ciclo. `id`, `session_id`, `conversation_id`, `user_id`, `trigger`, **`client_request_id uuid`** (`UNIQUE (session_id, client_request_id)`: un doppio invio non crea due run — C05), `provider`, `model_id`, `prompt_version`, `status`, `stop_reason NULL`, `iteration_count`, `limits jsonb` (copia dei limiti applicati), contatori token, `estimated_cost_usd`, `usage_completeness` (complete/partial/unavailable), **`lease_owner uuid NULL`, `lease_expires_at NULL`** (un solo esecutore alla volta — C05), `started_at`, `finished_at`, `duration_ms`, `error_code`, `error_message_safe`.
CHECK: `stop_reason` valorizzato solo negli stati finali. Indice parziale sugli stati attivi.

**`agent_steps`** — **log strutturato e diario di esecuzione**. `id`, `session_id`, `run_id`, `seq int`, **`step_key text`** (`UNIQUE (run_id, step_key)`: rieseguire un passo dopo un crash non crea duplicati — C05), `iteration int`, `type step_type`, `status step_status`, `payload jsonb` (oscurato e troncato), `duration_ms`, `created_at`, `completed_at`. `UNIQUE (run_id, seq)`.

**`mcp_tool_executions`** — registro scritto **dal server MCP** (vale anche per client esterni). `id`, `session_id`, `run_id NULL`, `correlation_id varchar(120)`, `tool_name`, `access`, `mode`, `arguments jsonb`, `arguments_hash char(64)`, `outcome tool_outcome`, `result jsonb` (troncato), `error_code`, `confirmation_id NULL`, `duration_ms`, `created_at`. Indici `(session_id, created_at DESC)`, `(tool_name, outcome)`.

**`pending_confirmations`** — richieste di conferma. `id`, `session_id`, `user_id`, `run_id`, `tool_call_id varchar(80)`, `tool_name`, `arguments jsonb` (forma canonica RFC 8785), `arguments_hash char(64)`, `preview jsonb` (**generata dal server**), **`preview_snapshot jsonb` + `preview_fingerprint char(64)`** (valori e `version` delle righe coinvolte — C04), `status confirmation_status`, `token_hash char(64) NULL`, **`result jsonb NULL`** (esito salvato per la risposta idempotente — C05), `invalidated_reason text NULL`, `created_at`, `expires_at` (+10 min), `decided_at`, `decided_by_actor actor_type`, `consumed_at`.
Indice unico parziale: **una sola conferma aperta per run** (`status IN ('pending','approved')`). CHECK `consumed ⇒ consumed_at NOT NULL`.

### 5.5 Consumi e budget — indipendenti dalle sessioni (C01, C02)

**`ai_usage_ledger`** — **registro storico di ogni chiamata a un modello. Solo aggiunta** (un trigger blocca `UPDATE` e `DELETE`). **Nessuna FK a cascata**: `session_id`, `run_id` e `access_code_id` sono semplici `uuid` informativi, quindi cancellare, far scadere o ripristinare una sessione **non tocca** il ledger.
Campi: `id`, `occurred_at`, `provider`, `model_id`, `session_id uuid NULL`, `session_kind`, `access_code_id uuid NULL`, `run_id uuid NULL`, `step_key`, `call_status` (success/error/lost), `input_tokens NULL`, `output_tokens NULL`, `cache_read_tokens NULL`, `cache_write_tokens NULL`, `usage_source`, `pricing_snapshot jsonb` (prezzi usati per la stima), `estimated_cost_usd numeric(14,6) NULL`, `reservation_id uuid`, `latency_ms`.
**`NULL` = "non disponibile", mai uno 0 inventato.** Indici `(occurred_at)`, `(provider, model_id, occurred_at)`.

**`budget_counters`** — contatori di spesa. PK `(scope budget_scope, scope_ref text, period text)`; `limit_usd numeric(14,6)`, `spent_usd numeric(14,6) ≥ 0`, `reserved_usd numeric(14,6) ≥ 0`, `updated_at`.
Esempi: `(global, 'all', '2026-11')`, `(access_code, '<uuid>', '2026-11')`, `(session, '<uuid>', 'lifetime')`, `(run, '<uuid>', 'lifetime')`.
I contatori `global` e `access_code` **non dipendono dalle sessioni**: il reset della demo non azzera la spesa, e aprire tante sessioni con lo stesso codice non aggira il limite.

**`budget_reservations`** — `id`, `run_id uuid`, `counter_keys jsonb`, `amount_usd numeric(14,6) > 0`, `status reservation_status`, `created_at`, `expires_at`, `settled_at`, `actual_cost_usd NULL`, `ledger_id uuid NULL`. Indice parziale su `status = 'reserved'` per il recupero.

**`ai_cost_reconciliations`** — **costi reali** letti dalle console dei provider (inseriti dall'admin a fine periodo). `id`, `provider`, `period`, `real_cost_usd`, `source` (es. "Anthropic Console, Usage"), `evidence_path`, `note`, `recorded_by`, `recorded_at`. Serve a distinguere costo **reale** da costo **stimato**.

### 5.6 Test e audit

**`test_scenarios`** — copia nel DB degli scenari definiti nel codice. `id varchar(10) PK` (`TS-01`), `title`, `category`, `prompt`, `initial_conditions`, `setup jsonb`, `expected_outcome`, `assertions jsonb`, `confirmation_policy`, `limits_override jsonb`, `fault_injection jsonb`, `definition_hash char(64)`, `is_active`.

**`test_executions`** — esiti **reali**. `id`, `scenario_id → test_scenarios RESTRICT`, `run_id uuid NULL`, `sandbox_session_id → demo_sessions SET NULL`, `triggered_by`, `provider`, `model_id`, `status test_status`, `assertion_results jsonb`, `final_answer text`, `tools_invoked text[]`, `iterations`, token, `estimated_cost_usd`, `duration_ms`, `environment`, `git_sha`, **`log_snapshot jsonb`** (copia del log: l'evidenza sopravvive alla pulizia della sandbox), `evidence jsonb` (percorsi screenshot), `started_at`, `finished_at`.

**`audit_logs`** — `id bigint GENERATED ALWAYS AS IDENTITY`, `occurred_at`, `actor_type`, `actor_user_id → users SET NULL`, `session_id uuid NULL` (informativo), `action varchar(80)`, `entity_type`, `entity_id`, `metadata jsonb` (oscurato), `ip_hash char(64)`, `request_id`. **Solo aggiunta** (trigger); conservazione 90 giorni con un job dedicato.

## 6. Cosa succede quando…

| Evento | Effetto |
|---|---|
| Reset della demo | In una transazione: `DELETE` di movimenti, righe d'ordine, ordini, giacenze **della sola sessione**, poi nuovo seed; `data_version + 1`. Le conferme aperte vengono invalidate. **Ledger, contatori di budget, audit e storico test intatti.** |
| Scadenza della sessione (cron) | Cancellazione dell'utente demo → cascata su sessione e dati di sessione. **Ledger e contatori globali intatti.** |
| Cancellazione di un run | Non prevista (lo storico resta finché vive la sessione). |
| Crash durante una chiamata al modello | La prenotazione di budget scade e viene **addebitata per intero** (scelta prudente, `expired_charged`); il ledger registra `call_status = lost`. |

## 7. Seed deterministico

Seme fisso e data di riferimento fissa (`2026-11-30`), così gli scenari di test restano riproducibili.

| Dato | Quantità | Ambito |
|---|---|---|
| Categorie | 8 | condiviso |
| Prodotti | 60 | condiviso |
| Clienti | 120 (70 business, 50 privati) | condiviso |
| Giacenze | 60 | per sessione |
| Ordini | ~250 negli ultimi 12 mesi (~700 righe) | per sessione |
| Movimenti | ~1.000 | per sessione |

**Dati piantati per i test:** `MON-0001` con 40 pezzi; prodotti esauriti e sotto soglia; due clienti "Rossi" (richiesta ambigua); `ORD-2026-00042` consegnato; `ORD-2026-00238` confermato (annullabile); un ordine spedito (non annullabile); un prodotto con un testo di prompt injection nella descrizione (scenario 16). Una sessione occupa circa 2.000 righe.

## 8. Migrazioni

`drizzle-kit generate` produce file SQL numerati nella cartella `drizzle/`, che vengono **salvati nel repository**. Trigger, FK composte particolari e indici parziali non esprimibili in Drizzle stanno in migrazioni SQL scritte a mano. Le migrazioni si applicano con `npm run db:migrate` (URL non-pooled), **mai durante la build**.
