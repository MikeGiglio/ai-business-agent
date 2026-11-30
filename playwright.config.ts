import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

/**
 * Test END-TO-END dell'interfaccia (FASE 11): percorsi principali nel browser vero, schermate come evidenze.
 * Usa il Chrome già installato sul computer (`channel: 'chrome'`): nessun browser scaricato.
 * Richiede l'app avviata (`npm run dev` oppure `npm run build && npm start`) sulla porta 3210.
 * Non chiama mai un modello AI: verifica che l'interfaccia funzioni anche senza (correzione C07).
 */
if (existsSync('.env.local') && !process.env.CI) process.loadEnvFile('.env.local');

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  outputDir: '.playwright/results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3210',
    channel: 'chrome',
    locale: 'it-IT',
    timezoneId: 'Europe/Rome',
    storageState: '.playwright/session.json',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: '**/responsive.spec.ts',
      use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 } },
    },
    { name: 'telefono', use: { ...devices['Pixel 7'], channel: 'chrome' }, testMatch: '**/responsive.spec.ts' },
  ],
});
