/**
 * Carica `.env.local` (se presente) per gli script da riga di comando, come fa Next.js per l'app.
 * Le variabili già presenti nell'ambiente hanno la precedenza.
 */
import { existsSync } from 'node:fs';

// Con `--prod` gli script usano le variabili di produzione: `.env.production.local` (segreti dell'app)
// e `.env.vercel.local` (database, scaricato da Vercel). Entrambi ignorati da git.
if (process.argv.includes('--prod')) {
  for (const file of ['.env.production.local', '.env.vercel.local']) if (existsSync(file)) process.loadEnvFile(file);
} else {
  for (const file of ['.env.local', '.env']) {
    if (existsSync(file)) {
      process.loadEnvFile(file);
      break;
    }
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`❌ Variabile d'ambiente mancante: ${name}`);
    process.exit(1);
  }
  return value;
}
