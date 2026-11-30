import { expect, test } from '@playwright/test';

/**
 * Assistente SENZA chiamare un modello (C07 e nessun costo nei test): la pagina funziona anche senza chiavi cloud,
 * i modelli non configurati sono indicati, la domanda dalla barra in alto viene solo PRECOMPILATA (mai inviata).
 */
test('i modelli senza chiave sono indicati e non selezionabili', async ({ page }) => {
  await page.goto('/assistente');
  const select = page.getByLabel('Modello', { exact: true });
  await expect(select.locator('option', { hasText: 'Claude Haiku 5.5 (non configurato)' })).toBeDisabled();
  await expect(select.locator('option', { hasText: 'Qwen 3.5 4B' })).toBeEnabled();
});

test('la barra «Chiedi all’assistente» precompila la domanda senza inviarla', async ({ page }) => {
  await page.goto('/panoramica');
  await page.getByLabel("Chiedi all'assistente").fill('Quali ordini sono da confermare?');
  await page.getByLabel("Chiedi all'assistente").press('Enter');
  await expect(page).toHaveURL(/\/assistente\?domanda=/);
  await expect(page.getByLabel("Messaggio per l'assistente")).toHaveValue('Quali ordini sono da confermare?');
  // Nessun run è partito: nella timeline compare solo il testo d'attesa.
  await expect(page.getByText('I passi dell’agente compariranno qui mentre lavora.')).toBeVisible();
});

test('un esempio riempie la casella di testo', async ({ page }) => {
  await page.goto('/assistente');
  await page.getByRole('button', { name: 'Abbiamo 5 unità disponibili di MON-0001?' }).click();
  await expect(page.getByLabel("Messaggio per l'assistente")).toHaveValue('Abbiamo 5 unità disponibili di MON-0001?');
});
