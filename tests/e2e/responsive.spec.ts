import { expect, test } from '@playwright/test';

/** Telefono (progetto "telefono", Pixel 7): menu a pannello, pagine leggibili senza la barra laterale. */
const SHOTS = 'docs/evidence/fase-11/e2e';

test('su telefono la navigazione si apre dal menu e porta alle sezioni', async ({ page }) => {
  await page.goto('/panoramica');
  await expect(page.getByRole('complementary', { name: 'Navigazione principale' })).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/telefono-panoramica.png` });
  await page.getByRole('button', { name: 'Apri il menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Magazzino', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Magazzino' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/telefono-magazzino.png` });
});
