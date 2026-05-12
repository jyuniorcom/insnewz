import type { Context, MiddlewareHandler } from 'hono';
import { auth } from '../deps.ts';

declare module 'hono' {
  interface ContextVariableMap {
    userId: string;
    tenantId: string | undefined;
  }
}

// Reads BetterAuth session, stashes userId and activeOrganizationId (= tenantId)
// on the Hono context. Tenant-scoped DB calls should use withTenant() from
// @insnews/db inside the handler — that wraps the work in a tx and sets
// `app.tenant_id` for RLS.
export const requireSession: MiddlewareHandler = async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: 'unauthorized' }, 401);
  c.set('userId', session.user.id);
  const orgId = (session.session as { activeOrganizationId?: string }).activeOrganizationId;
  // Map org → tenant in the handler that needs it (one extra lookup).
  // For Phase 0 we surface activeOrganizationId raw; the tenant resolver lands
  // alongside org-create webhook in Phase 1.
  c.set('tenantId', orgId);
  await next();
};

export function tenantOrThrow(c: Context): string {
  const id = c.get('tenantId');
  if (!id) throw new Error('no active tenant on session');
  return id;
}
