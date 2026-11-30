import { expect, test } from '@playwright/test';

/**
 * Scritture MANUALI dall'interfaccia (FASE 09): anteprima calcolata dal server → conferma → dati aggiornati.
 * È lo stesso principio della conferma umana dell'agente, applicato all'operatore.
 */
// Le schermate vanno in una cartella di lavoro: per salvarle come evidenze di una fase, E2E_SHOTS=docs/evidence/fase-XX/e2e.
// Così una nuova esecuzione non riscrive le evidenze di una fase già chiusa.
const SHOTS = process.env.E2E_SHOTS ?? '.playwright/shots';

test('rettifica di magazzino: anteprima prima/dopo, conferma, giacenza aggiornata', async ({ page }) => {
  await page.goto('/magazzino?q=ACC-0002');
  const row = page.getByRole('row', { name: /ACC-0002/ });
  const before = Number((await row.getByRole('cell').nth(2).innerText()).replace(/\./g, ''));
  await row.getByRole('button', { name: 'Rettifica la giacenza di ACC-0002' }).click();
  await page.getByLabel('Variazione').fill('3');
  await page.getByRole('button', { name: 'Vedi anteprima' }).click();
  await expect(page.getByText(`Giacenza ${before} → ${before + 3}`)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/rettifica-anteprima.png` });
  await page.getByRole('button', { name: 'Conferma rettifica' }).click();
  await expect(row.getByRole('cell').nth(2)).toHaveText(String(before + 3));
});

test('nuovo ordine manuale: anteprima del server, conferma, pagina dell’ordine', async ({ page }) => {
  await page.goto('/ordini/nuovo');
  await page.getByLabel('Cliente').selectOption('CUS-00017');
  await page.getByLabel('Prodotto').selectOption('MON-0002');
  await page.getByLabel('Quantità').fill('1');
  await page.getByRole('button', { name: 'Vedi anteprima' }).click();
  await expect(page.getByText('Nuovo ordine', { exact: true })).toBeVisible();
  await expect(page.getByText('Da confermare')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/nuovo-ordine-anteprima.png` });
  await page.getByRole('button', { name: /Conferma e crea l.ordine/ }).click();
  await expect(page).toHaveURL(/\/ordini\/ORD-2026-\d{5}$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ordine ORD-2026-');
});

test('annullamento manuale di un ordine da confermare: motivo, anteprima, conferma', async ({ page }) => {
  await page.goto('/ordini/ORD-2026-00240');
  await page.getByRole('button', { name: 'Annulla ordine' }).click();
  await page.getByLabel("Motivo dell'annullamento").fill('Prova end-to-end: ordine non più necessario');
  await page.getByRole('button', { name: 'Vedi anteprima' }).click();
  await expect(page.getByText('Annullamento ordine')).toBeVisible();
  await page.getByRole('button', { name: 'Conferma annullamento' }).click();
  await expect(page.getByText('Annullato', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Prova end-to-end/)).toBeVisible();
});
