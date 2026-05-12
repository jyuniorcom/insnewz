import { jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

// Idempotent webhook receipts (Razorpay, Stripe, Telegram). PRD §7.2.
export const webhookEvents = pgTable(
  'webhook_events',
  {
    provider: text().notNull(),
    eventId: text().notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp({ withTimezone: true }),
    payload: jsonb().notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.eventId] })],
);
