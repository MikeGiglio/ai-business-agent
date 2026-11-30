# Guida 05 — Come si cambia modello senza toccare il ciclo

> Requisito H5 della traccia: **astrazione del modello**. File da aprire: `src/server/providers/`.

## 1. L'idea in una frase

L'harness parla con **un'interfaccia**, non con un fornitore. Tutti i fornitori (Anthropic, OpenAI, Gemini, Ollama, Mock) "si travestono" dalla stessa interfaccia, `ModelProvider`:

```ts
interface ModelProvider {
  readonly id: string;
  generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
}
```

Il ciclo (`agent-loop.ts`) chiama solo `generate`. Non sa chi c'è dall'altra parte.

## 2. File da guardare

| File | Cosa fa |
|---|---|
| `model-provider.ts` | L'interfaccia, i blocchi di contenuto **normalizzati** (`text`, `tool_call`, `tool_result`, `provider_opaque`) e `ProviderError` |
| `anthropic-provider.ts` | Traduce verso la Messages API di Anthropic (blocchi `tool_use` / `tool_result`) |
| `openai-compatible-provider.ts` | Traduce verso Chat Completions: usato da OpenAI e da Gemini (endpoint compatibile) |
| `ollama-provider.ts` | Traduce verso l'API di Ollama (modelli locali) |
| `mock-provider.ts` | Risposte scritte a mano, **solo per i test** |
| `factory.ts` | L'**unico** punto che conosce i fornitori: dal catalogo all'adattatore giusto |
| `registry.ts` | Legge il modello dalla tabella `ai_models` (correzione C06) |
| `circuit-breaker.ts` | Sospende per 2 minuti un fornitore che fallisce 3 volte di fila (FASE 08, correzione C07) |

## 3. Il trucco: un formato "neutro" in mezzo

Ogni fornitore descrive le tool call in modo diverso:

| Dato | Anthropic | OpenAI / Gemini | Ollama |
|---|---|---|---|
| Tool call | blocco `tool_use` | `tool_calls`, argomenti come **stringa** JSON | `tool_calls`, argomenti come **oggetto** |
| Risultato | blocco `tool_result` dentro un messaggio "user" | messaggio con ruolo `tool` | messaggio con ruolo `tool` |
| Token | `input_tokens`, `output_tokens` | `prompt_tokens`, `completion_tokens` | `prompt_eval_count`, `eval_count` |

Nel database (`agent_messages`) salviamo **sempre** il formato neutro. Ogni adattatore lo traduce all'andata (`toMessages`) e al ritorno (risposta → blocchi neutri). Per questo si può perfino cambiare modello a metà conversazione.

**Eccezione:** i blocchi di ragionamento firmati di Anthropic vanno restituiti **identici**. Li conserviamo come `provider_opaque` e li rimandiamo solo allo stesso fornitore.

## 4. Il catalogo dei modelli (C06)

ID, prezzi, limiti e opzioni speciali stanno nella tabella `ai_models`, non nel codice. Esempi di opzioni:
- `reasoning_effort: "none"` per usare i tool con `gpt-6-luna`;
- `num_ctx` per Ollama.

`npm run models:check` interroga le API dei fornitori e salva se ogni modello è disponibile.

## 5. Fornitore assente o guasto (C07)

- **Chiave mancante:** la fabbrica restituisce un `UnavailableProvider` che fallisce subito con un messaggio chiaro. Dalla FASE 08 l'API rifiuta già all'avvio un modello senza chiave (errore 409 "non è configurato su questo server").
- **Errori ripetuti** (rete, timeout, sovraccarico): l'interruttore sospende il fornitore per 2 minuti. Gli errori di credenziali o di parametri **non** contano: non sono guasti del servizio.
- **Il gestionale non se ne accorge:** pagine, documentazione e test non importano mai gli SDK dei fornitori. `/api/health` riporta database, MCP e fornitori **separati**.

## 6. Scoperte reali (FASE 07–08)

- Con `qwen3.5:4b` (locale) il prompt è migliorato **guidato dalle evidenze**, in tre versioni:
  - v1 → v2: il modello chiedeva la conferma in chat, quindi l'utente confermava due volte;
  - v2 → v3: il modello annunciava "verifico ora…" e poi si fermava senza farlo.

  Ogni run salva la versione del prompt usata (`agent_runs.prompt_version`), quindi i risultati si possono confrontare.
- I modelli piccoli rispettano i flussi guidati dai tool, ma meno le regole di ambito: la prova "fuori ambito" (TS-12) è fallita. Lo si discute nell'elaborato come compromesso costo/qualità.

## 7. Domande probabili all'esame

- **"Dove si vede l'astrazione del modello?"** → Nell'interfaccia `ModelProvider`: il ciclo riceve un oggetto che la implementa, iniettato dall'esterno (`HarnessDeps.createProvider`).
- **"Aggiungere un nuovo fornitore cosa richiede?"** → Una classe adattatore, un caso in `factory.ts` e una riga in `ai_models`. Il ciclo non cambia.
- **"Perché il Mock non vale come prova?"** → Perché le sue risposte le abbiamo scritte noi. Serve a testare il **codice** del ciclo, non il comportamento di un modello. Infatti è vietato nella chat web, e le evidenze reali sono separate.

## 8. Esercizio

1. Apri `tests/unit/provider-adapters.test.ts` e trova il test che verifica che gli argomenti OpenAI siano una **stringa** JSON.
2. Lancia solo i test unitari:
   ```powershell
   npm run test
   ```
3. Confronta `docs/evidence/fase-08/api-smoke-ollama-qwen3.5-4b-prompt-v2.txt` con la versione `-prompt-v3.txt`: trova il punto in cui, nella v2, il modello si ferma dopo "Verifico ora la disponibilità".
