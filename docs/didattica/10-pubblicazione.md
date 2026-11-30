# Guida 10 — La pubblicazione online (Vercel, Neon, segreti)

## 1. A cosa serve

Il docente deve poter aprire **un indirizzo** e provare l'app senza installare nulla. Per questo il progetto vive su:
- **Vercel**, che esegue Next.js come *funzioni serverless*: niente server sempre acceso, ogni richiesta avvia (o riusa) una piccola istanza;
- **Neon**, un PostgreSQL gestito, dedicato al progetto;
- **GitHub**, un repository privato con tutta la storia del codice.

Indirizzo: https://ai-business-agent-lime.vercel.app

## 2. Quali file guardare

| File | Cosa fa |
|---|---|
| `vercel.json` | regione delle funzioni (`fra1`, Francoforte) e cron giornaliero |
| `src/config/env.ts` | valida le variabili d'ambiente; ricava l'indirizzo pubblico dalla piattaforma |
| `src/server/db/connection.ts` | pool `pg` con TLS verificato (`withVerifiedTls`) |
| `scripts/prod-env.ts` | genera e invia i segreti di produzione senza mostrarli |
| `scripts/_env.ts` | con `--prod` gli script leggono le variabili di produzione |
| `.vercelignore`, `.gitignore` | cosa **non** deve finire nel deploy o nel repository |

## 3. Il flusso passo per passo

1. **Segreti.** `npm run prod:env` crea i segreti casuali in `.env.production.local`:
   - la chiave che firma i token MCP;
   - il "pepe" delle sessioni;
   - il segreto del cron;
   - il codice demo.
   Il file è ignorato da git. Con `--push` li invia a Vercel.
2. **Database.** L'integrazione Neon del Marketplace crea il database e scrive su Vercel le variabili `DATABASE_URL` e `DATABASE_URL_UNPOOLED`. Dal PC si lanciano migrazioni e seed con `--prod`.
3. **Deploy.** `vercel deploy --prod` carica i file (tranne quelli in `.vercelignore`), esegue `next build` sui server di Vercel e pubblica la nuova versione sul dominio.
4. **A ogni richiesta** la funzione legge le variabili, valida la configurazione con Zod e apre (o riusa) una connessione al database.
5. **Ogni notte** Vercel chiama `/api/cron/cleanup` con il segreto del cron, per chiudere i run interrotti e le conferme scadute, cancellare le sessioni scadute e l'audit più vecchio di 90 giorni.

## 4. Gli snippet chiave

**L'indirizzo pubblico non viene dalla richiesta** (`src/config/env.ts`):

```ts
function defaultBaseUrl(): string {
  const { VERCEL_ENV, VERCEL_URL, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
  if (VERCEL_ENV === 'preview' && VERCEL_URL) return `https://${VERCEL_URL}`;
  if (VERCEL_PROJECT_PRODUCTION_URL) return `https://${VERCEL_PROJECT_PRODUCTION_URL}`;
  return 'http://localhost:3000';
}
```

L'harness chiama il server MCP a questo indirizzo, insieme al token. Se l'indirizzo arrivasse dall'header `Host` della richiesta, un attaccante potrebbe dirottare la chiamata, e il token, verso un server suo. È un attacco SSRF.

**TLS verificato verso il database** (`src/server/db/connection.ts`): `sslmode=require` diventa `verify-full`. Così il driver controlla sia il certificato sia il nome del server, e continuerà a farlo anche nella prossima versione, in cui `require` significherà "cifra ma non verificare".

**I segreti non passano dagli argomenti** (`scripts/prod-env.ts`): il valore arriva a `vercel env add` su *stdin*. Gli argomenti di un processo si vedono nell'elenco dei processi e nella cronologia del terminale; stdin no.

## 5. Errori tipici

- **Committare `.env.local`** o un file simile: il `.gitignore` lo impedisce. Prima del primo push abbiamo comunque cercato segreti in tutta la storia.
- **Aggiungere una variabile su Vercel e aspettarsi che valga subito:** vale dal deploy **successivo**.
- **Usare l'URL pooled per le migrazioni:** il pooler di Neon non è adatto ai comandi di schema. Si usa `DATABASE_URL_UNPOOLED`.
- **Pensare che senza chiave AI l'app sia rotta:** è voluto (C07). Gestionale, MCP, log e documentazione funzionano; solo l'assistente risulta "non disponibile".

## 6. Domande probabili all'esame

- *"Perché Vercel e Neon?"* → Il docente apre un link e basta. Il database è dedicato e gratuito, nella stessa regione delle funzioni (Francoforte), quindi la latenza è bassa. Il server MCP senza stato (ADR-002) funziona bene in serverless.
- *"Dove sono le chiavi API?"* → Solo nelle variabili d'ambiente di Vercel, di tipo *Secret*, e in un file locale ignorato da git. Nessuna ha il prefisso `NEXT_PUBLIC_`, quindi non arrivano mai al browser.
- *"Come fa il docente a entrare senza account?"* → Con un codice demo. Nel database è salvato solo l'hash; ogni accesso crea una sessione isolata, con un massimo di 50 sessioni.
- *"Cosa succede se il fornitore AI non risponde?"* → Il resto dell'app continua a funzionare. Il circuito del fornitore si apre e l'assistente lo segnala (C07).

## 7. Esercizio

1. Apri https://ai-business-agent-lime.vercel.app/api/health e spiega i due controlli che vedi.
2. Lancia `npm run prod:env -- --list` e verifica che stampi solo **nomi** di variabili.
3. In `tests/unit/env.test.ts` leggi il test "nelle preview usa l'indirizzo del singolo deploy" e spiega perché lo schema va ricaricato con `vi.resetModules()`.
