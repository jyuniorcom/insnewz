import { boolean, integer, jsonb, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.ts';

export const sources = pgTable('sources', {
  id: uuid().primaryKey().defaultRandom(),
  // kind: rss | bse_ann | nse_ann | sebi_rss | rbi_html | x_handle
  kind: text().notNull(),
  name: text().notNull(),
  url: text().notNull(),
  headersJson: jsonb(),
  pollIntervalS: integer().notNull().default(300),
  enabled: boolean().notNull().default(true),
});

export const tenantSources = pgTable(
  'tenant_sources',
  {
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceId: uuid()
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    enabled: boolean().notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.sourceId] })],
);
