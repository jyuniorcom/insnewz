import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.ts';

// Per-tenant DEK, wrapped by MASTER_KEY (KEK). See tech-stack §5.
export const tenantKeys = pgTable('tenant_keys', {
  tenantId: uuid()
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  wrappedDek: text().notNull(), // base64 AES-256-GCM ciphertext of DEK
  kekVersion: text().notNull().default('v1'),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  rotatedAt: timestamp({ withTimezone: true }),
});

// BYO API keys, encrypted with tenant DEK.
export const apiKeys = pgTable('api_keys', {
  id: uuid().primaryKey().defaultRandom(),
  tenantId: uuid()
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  provider: text().notNull(), // anthropic | openai | google | openrouter | ollama
  encryptedKey: text().notNull(), // base64 AES-256-GCM ciphertext (key + iv + tag)
  label: text().notNull().default(''),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
