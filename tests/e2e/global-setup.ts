import { mkdirSync } from 'node:fs';
import { chromium, type FullConfig } from '@playwright/test';

/**
 * Un solo accesso per tutta la suite (c'è un limite di accessi per indirizzo), con il pulsante senza codice:
 * la sessione viene salvata e riusata dai test. Ogni esecuzione della suite parte quindi da una sessione nuova.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]!.use.baseURL!;
  mkdirSync('.playwright', { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ baseURL });
  await page.goto('/');
  await page.getByRole('button', { name: 'Entra nella demo' }).click();
  await page.waitForURL('**/panoramica');
  await page.context().storageState({ path: '.playwright/session.json' });
  await browser.close();
}
