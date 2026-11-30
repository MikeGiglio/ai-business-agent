/**
 * Seed dei dati CONDIVISI (anagrafiche e configurazione). È idempotente: rieseguirlo non duplica nulla.
 * Usato dallo script `npm run db:seed` e dai test di integrazione.
 */
import { sql } from 'drizzle-orm';
import { AI_MODEL_SEEDS } from '@/config/ai-models';
import { DEFAULT_AGENT_LIMITS, DEFAULT_BUDGET_LIMITS, DEFAULT_RATE_LIMITS, SETTING_KEYS } from '@/config/defaults';
import type { DbOrTx } from '../connection';
import { aiModels, appSettings, categories, customers, products } from '../schema';
import { CATEGORIES, PRODUCTS } from './catalog';
import { buildCustomers } from './generator';

export interface SharedSeedResult {
  categories: number;
  products: number;
  customers: number;
  aiModels: number;
  settings: number;
}

const centsToNumeric = (cents: number) => (cents / 100).toFixed(2);

export async function seedSharedData(
  db: DbOrTx,
  opts: { globalMonthlyBudgetUsd?: number } = {},
): Promise<SharedSeedResult> {
  await db
    .insert(categories)
    .values(CATEGORIES.map((c) => ({ slug: c.slug, name: c.name, description: c.description })))
    .onConflictDoNothing({ target: categories.slug });

  const cats = await db.select({ id: categories.id, slug: categories.slug }).from(categories);
  const catId = new Map(cats.map((c) => [c.slug, c.id]));

  await db
    .insert(products)
    .values(
      PRODUCTS.map((p) => {
        const categoryId = catId.get(p.category);
        if (!categoryId) throw new Error(`Categoria ${p.category} mancante`);
        return {
          sku: p.sku,
          name: p.name,
          description: p.description,
          categoryId,
          brand: p.brand,
          unitPrice: centsToNumeric(p.priceCents),
          vatRate: '22.00',
          attributes: p.attributes,
        };
      }),
    )
    .onConflictDoNothing({ target: products.sku });

  await db.insert(customers).values(buildCustomers()).onConflictDoNothing({ target: customers.customerCode });

  await db
    .insert(aiModels)
    .values(
      AI_MODEL_SEEDS.map((m) => ({
        provider: m.provider,
        modelId: m.modelId,
        displayName: m.displayName,
        tier: m.tier,
        enabled: m.enabled,
        isDefault: m.isDefault,
        supportsTools: m.supportsTools,
        contextWindow: m.contextWindow,
        maxOutputTokens: m.maxOutputTokens,
        defaultMaxOutputTokens: m.defaultMaxOutputTokens,
        pricing: m.pricing,
        pricingSourceUrl: m.pricingSourceUrl,
        pricingVerifiedAt: m.pricingVerifiedAt,
        requestOptions: m.requestOptions,
        notes: m.notes,
      })),
    )
    .onConflictDoNothing({ target: [aiModels.provider, aiModels.modelId] });

  const settings = [
    { key: SETTING_KEYS.aiEnabled, value: true },
    { key: SETTING_KEYS.enabledProviders, value: ['anthropic', 'openai', 'gemini', 'ollama'] },
    { key: SETTING_KEYS.agentLimits, value: DEFAULT_AGENT_LIMITS },
    {
      key: SETTING_KEYS.budgetLimits,
      value: {
        ...DEFAULT_BUDGET_LIMITS,
        globalMonthlyUsd: opts.globalMonthlyBudgetUsd ?? DEFAULT_BUDGET_LIMITS.globalMonthlyUsd,
      },
    },
    { key: SETTING_KEYS.rateLimits, value: DEFAULT_RATE_LIMITS },
  ];
  await db.insert(appSettings).values(settings).onConflictDoNothing({ target: appSettings.key });

  const [counts] = await db
    .execute<{ c: number; p: number; cu: number; m: number; s: number }>(
      sql`
    SELECT (SELECT count(*)::int FROM categories) AS c, (SELECT count(*)::int FROM products) AS p,
           (SELECT count(*)::int FROM customers) AS cu, (SELECT count(*)::int FROM ai_models) AS m,
           (SELECT count(*)::int FROM app_settings) AS s`,
    )
    .then((r) => r.rows);
  return {
    categories: counts!.c,
    products: counts!.p,
    customers: counts!.cu,
    aiModels: counts!.m,
    settings: counts!.s,
  };
}
