// Esecuzione REALE di TS-06 nell'assistente web (modello locale Ollama) per le schermate dell'elaborato.
// Fotografa: la finestra di conferma con l'anteprima del server, poi la conversazione finita con la timeline.
// Uso: npm run build, npm run start, poi node scripts/elaborato-screenshots.mjs docs/elaborato/img
// Serve Ollama con qwen3.5:4b. Se il modello non propone la scrittura lo dice e non inventa nulla.
import { chromium } from '@playwright/test';

process.loadEnvFile('.env.local');
const dir = process.argv[2];
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({
  baseURL: 'http://localhost:3210',
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});
await page.goto('/');
await page.getByLabel('Codice demo').fill(process.env.DEMO_BOOTSTRAP_CODE);
await page.getByRole('button', { name: 'Entra nella demo' }).click();
await page.waitForURL('**/panoramica');
await page.goto('/assistente');
await page.locator('#modello').selectOption('ollama/qwen3.5:4b');
await page
  .locator('#messaggio')
  .fill('Verifica se abbiamo 5 monitor MON-0001 e crea un ordine per il cliente CUS-00017');
await page.getByRole('button', { name: 'Invia' }).click();
const approve = page.getByRole('button', { name: 'Approva' });
try {
  await approve.waitFor({ timeout: 90_000 });
} catch {
  await page.screenshot({ path: `${dir}/assistente-senza-conferma.png` });
  console.log('NESSUNA_CONFERMA: il modello non ha proposto la scrittura (schermata salvata)');
  await browser.close();
  process.exit(2);
}
await page.waitForTimeout(500);
await page.screenshot({ path: `${dir}/finestra-conferma.png` });
await approve.click();
await page.getByText('ORD-2026-', { exact: false }).last().waitFor({ timeout: 90_000 });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${dir}/assistente-dopo-conferma.png` });
console.log('ok');
await browser.close();
