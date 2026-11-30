/**
 * Prepara e invia le variabili d'ambiente di PRODUZIONE senza mai stamparne i valori.
 * I valori stanno solo in `.env.deploy.local` (ignorato da git) e su Vercel.
 *
 * Uso:
 *   npm run prod:env                 crea/completa .env.deploy.local con i segreti casuali che mancano
 *   npm run prod:env -- --admin      chiede email e password dell'amministratore (la password non si vede
 *                                    mentre la scrivi) e salva solo l'HASH della password
 *   npm run prod:env -- --push       invia a Vercel (ambiente Production) tutte le variabili del file
 *   npm run prod:env -- --list       elenca i NOMI delle variabili presenti nel file
 *
 * Il progetto Vercel deve essere già collegato (`vercel link`, crea la cartella .vercel/).
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { hashPassword } from '../src/server/security/crypto';

// NON chiamarlo `.env.production.local`: Next.js lo caricherebbe da solo in `next build`/`next start`
// anche in locale, sostituendo i segreti di sviluppo con quelli di produzione (problema trovato in FASE 13).
const FILE = '.env.deploy.local';
const args = new Set(process.argv.slice(2));

function readEnvFile(): Map<string, string> {
  const map = new Map<string, string>();
  if (!existsSync(FILE)) return map;
  for (const line of readFileSync(FILE, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) map.set(m[1]!, m[2]!.replace(/^"(.*)"$/, '$1'));
  }
  return map;
}

function writeEnvFile(map: Map<string, string>): void {
  const lines = [
    '# Variabili di PRODUZIONE. NON committare. Generato e completato da `npm run prod:env`.',
    ...[...map].map(([k, v]) => `${k}=${v}`),
    '',
  ];
  writeFileSync(FILE, lines.join('\n'), { mode: 0o600 });
}

const secret = () => randomBytes(48).toString('base64url');
/** Codice demo leggibile (da dare al docente): 4 gruppi di 4 caratteri senza lettere ambigue. */
function demoCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(16);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join('')).join('-');
}

/** Legge una riga dal terminale; con `hidden` non mostra quello che si scrive. */
async function ask(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  const stdin = process.stdin;
  if (hidden && stdin.isTTY) stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let value = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.off('data', onData);
          if (hidden && stdin.isTTY) stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write('\n');
          resolve(value.trim());
          return;
        }
        if (ch === '\u0003') process.exit(130); // Ctrl+C
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

const env = readEnvFile();

if (args.has('--list')) {
  console.log([...env.keys()].join('\n') || '(file vuoto o assente)');
  process.exit(0);
}

if (args.has('--push')) {
  if (!existsSync('.vercel/project.json')) {
    console.error('❌ Progetto Vercel non collegato: esegui prima `npx vercel@latest link`.');
    process.exit(1);
  }
  let failed = 0;
  for (const [name, value] of env) {
    if (!value) continue;
    // Il valore passa via stdin: non compare mai negli argomenti del processo né nell'output.
    const r = spawnSync('npx', ['--yes', 'vercel@latest', 'env', 'add', name, 'production', '--force'], {
      input: value,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    const ok = r.status === 0;
    if (!ok) failed++;
    console.log(`${ok ? '✅' : '❌'} ${name}`);
  }
  process.exit(failed ? 1 : 0);
}

// Completa i segreti che mancano (quelli esistenti non si toccano).
const defaults: Record<string, () => string> = {
  MCP_TOKEN_SECRET: secret,
  SESSION_PEPPER: secret,
  CRON_SECRET: secret,
  DEMO_BOOTSTRAP_CODE: demoCode,
  AI_ENABLED: () => 'true',
  AI_MONTHLY_BUDGET_USD: () => '10',
};
const added: string[] = [];
for (const [k, make] of Object.entries(defaults)) {
  if (!env.get(k)) {
    env.set(k, make());
    added.push(k);
  }
}

if (args.has('--admin')) {
  const email = await ask('Email dell’amministratore: ');
  const password = await ask('Password (almeno 12 caratteri, non viene mostrata): ', true);
  if (!email.includes('@') || password.length < 12) {
    console.error('❌ Email non valida o password troppo corta: nulla è stato salvato.');
    process.exit(1);
  }
  env.set('ADMIN_EMAIL', email);
  env.set('ADMIN_PASSWORD_HASH', await hashPassword(password));
  added.push('ADMIN_EMAIL', 'ADMIN_PASSWORD_HASH');
}

writeEnvFile(env);
console.log(added.length ? `✅ Aggiunte: ${added.join(', ')}` : 'Nessuna variabile da aggiungere.');
console.log(`Variabili nel file: ${[...env.keys()].join(', ')}`);
