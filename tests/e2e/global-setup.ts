import { mkdirSync } from 'node:fs';
import { chromium, type FullConfig } from '@playwright/test';

/**
 * Un solo accesso con il codice demo per tutta la suite (il codice ha un limite di tentativi per indirizzo):
 * la sessione viene salvata e riusata dai test. Ogni esecuzione della suite parte quindi da una sessione nuova.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]!.use.baseURL!;
  const code = process.env.DEMO_BOOTSTRAP_CODE;
  if (!code) throw new Error('DEMO_BOOTSTRAP_CODE non impostato (.env.local).');
  mkdirSync('.playwright', { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ baseURL });
  await page.goto('/');
  await page.getByLabel('Codice demo').fill(code);
  await page.getByRole('button', { name: 'Entra nella demo' }).click();
  await page.waitForURL('**/panoramica');
  await page.context().storageState({ path: '.playwright/session.json' });
  await browser.close();
}
