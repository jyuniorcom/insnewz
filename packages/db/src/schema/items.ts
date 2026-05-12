import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sources } from './sources.ts';

export const rawItems = pgTable(
  'raw_items',
  {
    id: uuid().primaryKey().defaultRandom(),
    sourceId: uuid()
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    sourceUrl: text().notNull(),
    title: text().notNull(),
    body: text().notNull().default(''),
    publishedAt: timestamp({ withTimezone: true }),
    fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    payloadJsonb: jsonb(),
    // SHA-256 of (source + canonical_url + title), per PRD §5.1
    hash: text().notNull().unique(),
  },
  (t) => [
    index('raw_items_fetched_at_idx').on(t.fetchedAt),
    index('raw_items_source_id_idx').on(t.sourceId),
  ],
);
