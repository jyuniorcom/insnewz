import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';
import { cors } from 'hono/cors';
import { auth } from './deps.ts';
import { env } from './env.ts';
import { health } from './routes/health.ts';

const app = new Hono();

app.use('*', logger());
app.use('*', secureHeaders());
app.use(
  '/api/v1/auth/*',
  cors({
    origin: env.BETTER_AUTH_URL,
    credentials: true,
    allowMethods: ['GET', 'POST', 'OPTIONS'],
  }),
);

// BetterAuth handler.
app.on(['GET', 'POST'], '/api/v1/auth/*', (c) => auth.handler(c.req.raw));

// Health (no auth).
app.route('/', health);

app.notFound((c) => c.json({ error: 'not_found', path: c.req.path }, 404));
app.onError((err, c) => {
  console.error('unhandled', err);
  return c.json({ error: 'internal_error' }, 500);
});

export default {
  port: env.PORT,
  fetch: app.fetch,
};
