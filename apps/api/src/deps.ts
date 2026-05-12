import { createAuth } from '@insnews/auth';
import { createDb } from '@insnews/db';
import IORedis from 'ioredis';
import { env } from './env.ts';

// Single shared instances per process. Tests can construct their own.
export const db = createDb(env.DATABASE_URL);
export const redis = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
export const auth = createAuth({
  db,
  edition: env.EDITION,
  baseUrl: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
});
