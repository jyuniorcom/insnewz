import { createDb, type Database } from '@insnews/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { organization } from 'better-auth/plugins';

export type Edition = 'community' | 'cloud';

export interface AuthOptions {
  db?: Database;
  edition?: Edition;
  baseUrl?: string;
  secret?: string;
  googleClientId?: string;
  googleClientSecret?: string;
}

export function createAuth(opts: AuthOptions = {}) {
  const db = opts.db ?? createDb();
  const edition: Edition = opts.edition ?? (process.env.EDITION as Edition) ?? 'community';
  const secret = opts.secret ?? requireEnv('BETTER_AUTH_SECRET');
  const baseURL = opts.baseUrl ?? process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';

  const googleId = opts.googleClientId ?? process.env.GOOGLE_CLIENT_ID;
  const googleSecret = opts.googleClientSecret ?? process.env.GOOGLE_CLIENT_SECRET;

  return betterAuth({
    secret,
    baseURL,
    database: drizzleAdapter(db, { provider: 'pg' }),
    emailAndPassword: { enabled: true, requireEmailVerification: false },
    socialProviders:
      googleId && googleSecret
        ? { google: { clientId: googleId, clientSecret: googleSecret } }
        : undefined,
    plugins: [
      organization({
        // Each org maps 1:1 to a tenant row (created via hook in app code).
        allowUserToCreateOrganization: true,
      }),
    ],
    advanced: {
      cookiePrefix: 'insnews',
    },
    user: {
      additionalFields: {
        // edition is read from env, not stored — kept here only for type safety
        // in cloud edition where admin distinctions matter.
      },
    },
    appName: edition === 'cloud' ? 'InsNews Cloud' : 'InsNews',
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Awaited<ReturnType<Auth['api']['getSession']>>;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}
