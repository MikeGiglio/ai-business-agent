import { expect, test } from '@playwright/test';

/** Percorsi principali dell'interfaccia (FASE 11, R25): ogni sezione si apre, protezione dell'accesso, preferenze. */
// Le schermate vanno in una cartella di lavoro: per salvarle come evidenze di una fase, E2E_SHOTS=docs/evidence/fase-XX/e2e.
// Così una nuova esecuzione non riscrive le evidenze di una fase già chiusa.
const SHOTS = process.env.E2E_SHOTS ?? '.playwright/shots';

const SECTIONS = [
  { label: 'Panoramica', h1: 'Panoramica', slug: 'panoramica' },
  { label: 'Ordini', h1: 'Ordini', slug: 'ordini' },
  { label: 'Prodotti', h1: 'Prodotti', slug: 'prodotti' },
  { label: 'Magazzino', h1: 'Magazzino', slug: 'magazzino' },
  { label: 'Clienti', h1: 'Clienti', slug: 'clienti' },
  { label: 'Assistente AI', h1: 'Assistente AI', slug: 'assistente' },
  { label: "Log dell'agente", h1: "Log dell'agente", slug: 'log-agente' },
  { label: 'Strumenti MCP', h1: 'Strumenti MCP', slug: 'strumenti-mcp' },
  { label: 'Test Center', h1: 'Test Center', slug: 'test-center' },
  { label: 'Architettura', h1: 'Architettura', slug: 'architettura' },
  { label: 'Documentazione', h1: 'Documentazione', slug: 'documentazione' },
  { label: 'Impostazioni', h1: 'Impostazioni', slug: 'impostazioni' },
];

test.describe('accesso', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('senza sessione le pagine del gestionale riportano all’accesso', async ({ page }) => {
    await page.goto('/panoramica');
    await expect(page).toHaveURL(/\/\?sessione=scaduta$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Un agente che chiede prima di scrivere');
    await expect(page.getByRole('status')).toContainText('La sessione è scaduta');
    await page.screenshot({ path: `${SHOTS}/accesso.png` });
  });

  test('con l’accesso libero non si chiede il codice, ma un codice sbagliato resta rifiutato', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Entra nella demo' })).toBeVisible();
    await expect(page.getByLabel('Codice demo')).toHaveCount(0);
    const status = await page.evaluate(async () => {
      const res = await fetch('/api/demo/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'CODICE-SBAGLIATO' }),
      });
      return res.status;
    });
    expect(status).toBe(403);
  });
});

test.describe('gestionale', () => {
  test('ogni sezione si apre dalla barra laterale, senza errori', async ({ page }) => {
    await page.goto('/panoramica');
    for (const s of SECTIONS) {
      await page
        .getByRole('complementary', { name: 'Navigazione principale' })
        .getByRole('link', { name: s.label, exact: true })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: s.h1 })).toBeVisible();
      await expect(page.getByText('Qualcosa non ha funzionato')).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}/${s.slug}.png` });
    }
  });

  test('la Content-Security-Policy è attiva e nessuna pagina la viola (FASE 14)', async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
    });
    const res = await page.goto('/panoramica');
    const csp = res!.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    for (const s of SECTIONS) {
      await page.goto(`/${s.slug}`);
      await expect(page.getByRole('heading', { level: 1, name: s.h1 })).toBeVisible();
    }
    // Architettura: Mermaid disegna gli SVG nel browser, la parte più esposta alla policy.
    await page.goto('/architettura');
    await expect(page.getByRole('img', { name: 'Schema entità-relazioni', exact: true }).locator('svg')).toBeVisible({
      timeout: 30_000,
    });
    expect(violations).toEqual([]);
  });

  test('la pagina Architettura disegna tutti i diagrammi Mermaid, senza errori (FASE 13)', async ({ page }) => {
    await page.goto('/architettura');
    const titles = [
      'Architettura dei componenti',
      'Classi del server MCP',
      "Classi dell'harness e dei fornitori AI",
      'Sequenza del ciclo agentico (scenario ordine con conferma)',
      "Stati di un'esecuzione dell'agente",
      'Schema entità-relazioni',
    ];
    for (const t of titles) {
      // Ogni diagramma diventa un SVG dentro un elemento con ruolo "img" e il titolo come nome accessibile.
      await expect(page.getByRole('img', { name: t, exact: true }).locator('svg')).toBeVisible({ timeout: 30_000 });
    }
    await expect(page.getByRole('alert').filter({ hasText: 'non si può disegnare' })).toHaveCount(0);
    // Casi d'uso: immagine SVG esportata da PlantUML, mostrata come <img> e caricata davvero.
    const useCase = page.getByRole('img', { name: "Casi d'uso", exact: true });
    await expect(useCase).toBeVisible();
    expect(await useCase.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    // I diagrammi molto larghi si possono vedere a grandezza naturale, con scorrimento orizzontale.
    const panel = page.locator('#diagramma-classi-harness-mmd');
    const svg = panel.getByRole('img').locator('svg');
    const fitted = (await svg.boundingBox())!.width;
    await panel.getByRole('button', { name: /^Ingrandisci/ }).click();
    await expect(panel.getByRole('button', { name: 'Adatta alla pagina' })).toBeVisible();
    expect((await svg.boundingBox())!.width).toBeGreaterThan(fitted);
  });

  test('la barra laterale compressa resta compressa dopo il ricaricamento', async ({ page }) => {
    await page.goto('/panoramica');
    await page.getByRole('button', { name: 'Comprimi la barra laterale' }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Espandi la barra laterale' })).toBeVisible();
    await page.getByRole('button', { name: 'Espandi la barra laterale' }).click();
  });

  test('il tema scuro si applica a tutta l’interfaccia', async ({ page }) => {
    await page.goto('/panoramica');
    await page.getByRole('button', { name: "Tema dell'interfaccia" }).click();
    await page.getByRole('menuitemradio', { name: 'Scuro' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.screenshot({ path: `${SHOTS}/panoramica-scuro.png` });
    await page.getByRole('button', { name: "Tema dell'interfaccia" }).click();
    await page.getByRole('menuitemradio', { name: 'Chiaro' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('un ordine di un’altra sessione o inesistente dà “non trovato”', async ({ page }) => {
    // Nota: con lo streaming di Next lo stato HTTP resta 200 (intestazioni già inviate); conta ciò che vede l'utente.
    await page.goto('/ordini/ORD-2026-99999');
    await expect(page.getByRole('heading', { name: 'Pagina non trovata' })).toBeVisible();
  });
});
