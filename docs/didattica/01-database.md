# Guida 01 — Il database

## 1. A cosa serve

È il **sistema informativo** della NovaDesk (requisito A1 della traccia): catalogo, clienti, magazzino, ordini. In più conserva tutto ciò che serve all'agente: conversazioni, passi del ciclo, conferme, consumi, test, audit.

## 2. File da guardare

| File | Cosa contiene |
|---|---|
| `src/server/db/schema/enums.ts` | Tipi enumerati (es. stati dell'ordine) |
| `src/server/db/schema/core.ts` | Utenti, sessioni demo, modelli AI, prodotti, clienti |
| `src/server/db/schema/session-data.ts` | Magazzino, ordini e tabelle dell'agente, con le **FK composte** |
| `src/server/db/schema/cost.ts` | Ledger dei consumi e budget (indipendenti dalle sessioni) |
| `drizzle/0001_schema.sql` | Il codice SQL **reale** generato dallo schema |
| `drizzle/0002_triggers.sql` | Trigger scritti a mano (versioni, registri solo-aggiunta) |
| `src/server/db/seed/generator.ts` | Generatore deterministico dei dati sintetici |
| `docs/diagrams/er.mmd` | Diagramma ER **generato dallo schema** (`npm run docs:er`) |
| `tests/integration/db/schema-integrity.test.ts` | Test sul database reale |

## 3. I concetti chiave, uno per volta

### 3.1 Anagrafiche condivise, transazioni isolate
Ogni persona che apre la demo riceve una **sessione** con i propri dati.
- **Condivisi (sola lettura):** catalogo prodotti e clienti. Sono uguali per tutti e l'agente non li modifica.
- **Per sessione:** giacenze, movimenti, ordini, righe d'ordine. Ogni riga ha la colonna `session_id`.

Così il docente può creare e annullare ordini senza disturbare nessun altro, e con "Ripristina demo" riparte dai dati iniziali.

### 3.2 Le chiavi esterne composte (correzione C03)
Una normale chiave esterna dice: "questa riga d'ordine punta a quell'ordine". Una **chiave composta** dice: "questa riga d'ordine della **sessione S** punta a quell'ordine **della stessa sessione S**".
```sql
FOREIGN KEY (session_id, order_id) REFERENCES orders (session_id, id)
```
Se per un bug il codice provasse a collegare una riga della sessione B a un ordine della sessione A, **il database rifiuta** l'operazione con l'errore `23503`. Lo dimostra il test *"rifiuta una riga d'ordine della sessione B collegata a un ordine della sessione A"*.

### 3.3 Il ledger dei consumi (correzione C01)
`ai_usage_ledger` registra ogni chiamata a un modello: token, costo stimato, modello, data. Due caratteristiche:
1. **non ha chiavi esterne** verso sessioni e run: se una sessione viene cancellata, lo storico dei consumi resta;
2. un **trigger** impedisce `UPDATE` e `DELETE` (tabella "solo aggiunta"): lo storico non si può ritoccare.

### 3.4 Le versioni di riga (correzione C04)
Prodotti, clienti, giacenze e ordini hanno una colonna `version` che un trigger aumenta di 1 a ogni modifica **effettiva**. Più avanti l'anteprima di una conferma salverà queste versioni: se nel frattempo una riga cambia, la conferma non vale più.

### 3.5 Dati sintetici deterministici
Il generatore usa un generatore pseudo-casuale con **seme fisso** (mulberry32, seme 2026). Stessi numeri ogni volta → stessi dati ogni volta. Per questo gli scenari di test possono citare codici precisi:
- `MON-0001` ha 40 pezzi;
- `CUS-00031` e `CUS-00058` sono i due "Rossi";
- `ORD-2026-00238` è confermato e quindi annullabile.

Le email usano solo `example.com`, un dominio riservato apposta dagli standard Internet: **nessuna email reale**. Il database stesso lo garantisce con un vincolo `CHECK`.

### 3.6 Coerenza del magazzino
Per ogni prodotto, la somma dei movimenti (carico iniziale + riassortimenti − vendite + annullamenti) è **uguale** alla giacenza, e la giacenza non è mai negativa in nessun momento. Lo verificano un test unitario e un test sul DB reale.

## 4. Errori tipici

- Usare `float` per i soldi → qui si usa `numeric(12,2)` e i calcoli in **centesimi interi**.
- Fidarsi solo del codice per l'isolamento → qui lo garantisce anche il DB con le FK composte.
- Modificare a mano il diagramma ER → si rigenera con `npm run docs:er`.

## 5. Domande probabili all'esame

- **"Come avete garantito che le sessioni demo non si mescolino?"** → `session_id` su tutti i dati di sessione, FK composte, e il `session_id` arriva sempre dal cookie o dal token firmato, mai dai parametri. Il test d'integrazione prova che il DB rifiuta i riferimenti incrociati.
- **"Perché il ledger dei consumi non ha chiavi esterne?"** → Perché deve sopravvivere alla cancellazione delle sessioni: è uno storico contabile, non un dato della sessione.
- **"Perché PostgreSQL e non SQLite?"** → Transazioni concorrenti con blocco di riga (`FOR UPDATE`), vincoli e trigger, ed è lo stesso motore in produzione (Neon) e in locale.

## 6. Esercizio

1. Avvia il database:
   ```powershell
   npm run db:up
   ```
2. Prepara schema e dati:
   ```powershell
   npm run db:setup
   ```
3. Apri `drizzle/0001_schema.sql` e cerca `order_items_order_fk`: è la FK composta del §3.2.
4. Lancia i test d'integrazione e guarda quali passano:
   ```powershell
   npm run test:integration
   ```
