/**
 * Tabelle di identità, configurazione e anagrafiche condivise.
 * Riferimento: docs/01-architettura/database.md §5.1 e §5.2.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { aiProvider, availabilityStatus, customerType, modelTier, sessionKind, sessionStatus, userRole } from './enums';
import { citext, sha256Hex } from './types';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

// ───────────────────────────── Identità e accesso ─────────────────────────────

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    role: userRole('role').notNull(),
    displayName: varchar('display_name', { length: 80 }).notNull(),
    email: citext('email').unique(),
    passwordHash: text('password_hash'),
    createdAt: createdAt(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  },
  (t) => [
    check(
      'users_admin_credentials_chk',
      sql`${t.role} <> 'admin' OR (${t.email} IS NOT NULL AND ${t.passwordHash} IS NOT NULL)`,
    ),
  ],
);

export const accessCodes = pgTable(
  'access_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    label: varchar('label', { length: 80 }).notNull(),
    codeHash: sha256Hex('code_hash').notNull().unique(),
    maxSessions: integer('max_sessions').notNull().default(20),
    sessionsCreated: integer('sessions_created').notNull().default(0),
    monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 10, scale: 4 }).notNull().default('5'),
    sessionBudgetUsd: numeric('session_budget_usd', { precision: 10, scale: 4 }).notNull().default('2'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    check('access_codes_max_sessions_chk', sql`${t.maxSessions} > 0`),
    check(
      'access_codes_sessions_created_chk',
      sql`${t.sessionsCreated} >= 0 AND ${t.sessionsCreated} <= ${t.maxSessions}`,
    ),
    check('access_codes_budget_chk', sql`${t.monthlyBudgetUsd} >= 0 AND ${t.sessionBudgetUsd} >= 0`),
  ],
);

export const demoSessions = pgTable(
  'demo_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessCodeId: uuid('access_code_id').references(() => accessCodes.id, { onDelete: 'set null' }),
    kind: sessionKind('kind').notNull().default('demo'),
    tokenHash: sha256Hex('token_hash').notNull().unique(),
    status: sessionStatus('status').notNull().default('active'),
    preferences: jsonb('preferences').notNull().default({}),
    nextOrderSeq: integer('next_order_seq').notNull().default(1001),
    dataVersion: integer('data_version').notNull().default(1),
    resetCount: integer('reset_count').notNull().default(0),
    createdAt: createdAt(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    // Necessaria per le FK composte (session_id, user_id) delle tabelle dell'agente (correzione C03).
    unique('demo_sessions_id_user_uq').on(t.id, t.userId),
    check('demo_sessions_expiry_chk', sql`${t.expiresAt} > ${t.createdAt}`),
    check('demo_sessions_seq_chk', sql`${t.nextOrderSeq} > 0`),
    index('demo_sessions_status_expiry_idx').on(t.status, t.expiresAt),
    index('demo_sessions_user_idx').on(t.userId),
  ],
);

export const appSettings = pgTable('app_settings', {
  key: varchar('key', { length: 80 }).primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: updatedAt(),
});

/** Catalogo dei modelli AI modificabile senza toccare il codice (correzione C06, ADR-012). */
export const aiModels = pgTable(
  'ai_models',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: aiProvider('provider').notNull(),
    modelId: varchar('model_id', { length: 120 }).notNull(),
    displayName: varchar('display_name', { length: 120 }).notNull(),
    tier: modelTier('tier').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    isDefault: boolean('is_default').notNull().default(false),
    supportsTools: boolean('supports_tools').notNull().default(true),
    contextWindow: integer('context_window').notNull(),
    maxOutputTokens: integer('max_output_tokens').notNull(),
    defaultMaxOutputTokens: integer('default_max_output_tokens').notNull().default(2048),
    /** Prezzi in USD per milione di token, con eventuali scaglioni (es. Haiku 5.5 oltre 100k token di prompt). */
    pricing: jsonb('pricing').notNull(),
    pricingSourceUrl: text('pricing_source_url'),
    pricingVerifiedAt: date('pricing_verified_at'),
    /** Opzioni specifiche del modello (es. reasoning_effort per OpenAI, num_ctx per Ollama). */
    requestOptions: jsonb('request_options').notNull().default({}),
    availabilityStatus: availabilityStatus('availability_status').notNull().default('unknown'),
    availabilityCheckedAt: timestamp('availability_checked_at', { withTimezone: true }),
    availabilityDetail: text('availability_detail'),
    notes: text('notes'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('ai_models_provider_model_uq').on(t.provider, t.modelId),
    uniqueIndex('ai_models_single_default_uq')
      .on(t.isDefault)
      .where(sql`${t.isDefault} = true`),
    check(
      'ai_models_limits_chk',
      sql`${t.contextWindow} > 0 AND ${t.maxOutputTokens} > 0 AND ${t.defaultMaxOutputTokens} > 0 AND ${t.defaultMaxOutputTokens} <= ${t.maxOutputTokens}`,
    ),
  ],
);

export const rateLimitCounters = pgTable(
  'rate_limit_counters',
  {
    key: text('key').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] }), index('rate_limit_window_idx').on(t.windowStart)],
);

// ───────────────────────────── Anagrafiche condivise ─────────────────────────────

export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 60 }).notNull().unique(),
  name: varchar('name', { length: 80 }).notNull().unique(),
  description: text('description'),
});

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sku: varchar('sku', { length: 12 }).notNull().unique(),
    name: varchar('name', { length: 140 }).notNull(),
    description: text('description').notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    brand: varchar('brand', { length: 60 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
    vatRate: numeric('vat_rate', { precision: 4, scale: 2 }).notNull().default('22.00'),
    attributes: jsonb('attributes').notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('products_sku_format_chk', sql`${t.sku} ~ '^[A-Z]{3}-[0-9]{4}$'`),
    check('products_price_chk', sql`${t.unitPrice} > 0`),
    check('products_vat_chk', sql`${t.vatRate} >= 0 AND ${t.vatRate} <= 30`),
    index('products_category_idx').on(t.categoryId),
    index('products_name_trgm_idx').using('gin', sql`${t.name} gin_trgm_ops`),
  ],
);

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerCode: varchar('customer_code', { length: 10 }).notNull().unique(),
    customerType: customerType('customer_type').notNull(),
    companyName: varchar('company_name', { length: 140 }),
    firstName: varchar('first_name', { length: 60 }).notNull(),
    lastName: varchar('last_name', { length: 60 }).notNull(),
    email: citext('email').notNull().unique(),
    city: varchar('city', { length: 80 }).notNull(),
    province: char('province', { length: 2 }).notNull(),
    region: varchar('region', { length: 40 }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    check('customers_code_format_chk', sql`${t.customerCode} ~ '^CUS-[0-9]{5}$'`),
    // Dati sintetici garantiti dal database: solo domini riservati dalla RFC 2606 (requisito R13).
    check('customers_email_domain_chk', sql`${t.email}::text ~* '@example\\.(com|org)$'`),
    check('customers_business_company_chk', sql`${t.customerType} <> 'business' OR ${t.companyName} IS NOT NULL`),
    index('customers_last_name_trgm_idx').using('gin', sql`${t.lastName} gin_trgm_ops`),
    index('customers_company_trgm_idx').using('gin', sql`${t.companyName} gin_trgm_ops`),
  ],
);
