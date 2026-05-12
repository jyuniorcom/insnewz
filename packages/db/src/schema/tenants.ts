import { sql } from 'drizzle-orm';
import { integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { organization } from './auth.ts';

export const tenants = pgTable('tenants', {
  id: uuid().primaryKey().defaultRandom(),
  // 1:1 with BetterAuth organization (PRD §7.4)
  organizationId: text()
    .notNull()
    .unique()
    .references(() => organization.id, { onDelete: 'cascade' }),
  plan: text().notNull().default('free'), // free | pro | team | enterprise
  billingProvider: text(), // razorpay | stripe — locked at first checkout
  region: text().notNull().default('IN'),
  edition: text().notNull().default('community'), // community | cloud
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const tenantConfig = pgTable('tenant_config', {
  tenantId: uuid()
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  watchlist: jsonb().notNull().default(sql`'{"indices":[],"tickers":[]}'::jsonb`),
  themesEmphasis: jsonb().notNull().default(sql`'[]'::jsonb`),
  themesIgnore: jsonb().notNull().default(sql`'[]'::jsonb`),
  customInstruction: text().notNull().default(''),
  digestTimesIst: jsonb().notNull().default(sql`'["09:00","16:00"]'::jsonb`),
  pushMinSeverity: integer().notNull().default(2),
  llmConfig: jsonb().notNull().default(sql`'{"filter_model":"claude-haiku-4-5","analyzer_model":"claude-sonnet-4-6"}'::jsonb`),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
