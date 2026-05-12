-- Row-Level Security for tenant-scoped tables.
-- Applied after schema migration. Activated per request via:
--   SET LOCAL app.tenant_id = '<uuid>'
-- inside a transaction (see withTenant() in client.ts).
--
-- Column names are camelCase to match BetterAuth + Drizzle conventions; we
-- quote them so Postgres preserves the case.
--
-- Tables that DO NOT have RLS in Phase 0:
--   * tenants, sources       — global lookup tables
--   * raw_items              — shared item pool; tenant-scoping happens at
--                              filter_results / analyses layer (Phase 1)
--   * webhook_events         — admin-only; not exposed to tenant sessions
--   * BetterAuth tables       — managed by BetterAuth, tenancy via org membership

ALTER TABLE tenant_config   ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_sources  ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_keys     ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys        ENABLE ROW LEVEL SECURITY;

ALTER TABLE tenant_config   FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_sources  FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_keys     FORCE ROW LEVEL SECURITY;
ALTER TABLE api_keys        FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON tenant_config;
CREATE POLICY tenant_isolation ON tenant_config
  USING ("tenantId" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation ON tenant_sources;
CREATE POLICY tenant_isolation ON tenant_sources
  USING ("tenantId" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation ON tenant_keys;
CREATE POLICY tenant_isolation ON tenant_keys
  USING ("tenantId" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::uuid);

DROP POLICY IF EXISTS tenant_isolation ON api_keys;
CREATE POLICY tenant_isolation ON api_keys
  USING ("tenantId" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::uuid);
