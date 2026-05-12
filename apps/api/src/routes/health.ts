import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { db, redis } from '../deps.ts';
import { env } from '../env.ts';

export const health = new Hono();

health.get('/health', async (c) => {
  const dbOk = await db
    .execute(sql`select 1 as ok`)
    .then(() => true)
    .catch(() => false);
  const redisOk = await redis
    .ping()
    .then((r) => r === 'PONG')
    .catch(() => false);
  const ok = dbOk && redisOk;
  return c.json(
    {
      ok,
      edition: env.EDITION,
      db: dbOk ? 'ok' : 'down',
      redis: redisOk ? 'ok' : 'down',
      version: '0.1.0',
      ts: new Date().toISOString(),
    },
    ok ? 200 : 503,
  );
});
