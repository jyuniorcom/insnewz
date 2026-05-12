# InsNews — Phase 1 Plan (OSS MVP)

**Status:** Draft v0.1
**Owner:** Aman Kumar (aman@jyunior.com)
**Last updated:** 2026-05-12
**Companion to:** `insnews_prd.md` §11 Phase 1, `tech-stack.md` §13 steps 5–12
**Phase 0 exit state:** all 10 workspaces typecheck green, Drizzle migration applies, RLS policies installed, `/health` returns `{db: ok, redis: ok, edition: community}` against local Postgres 16 + Redis 7. See `README.md`.

---

## 1. Objective

Ship **v0.1 OSS release**: single-tenant self-host that polls Indian market news, filters with Haiku, analyzes with Sonnet, and pushes severity-2+ alerts via Telegram + Resend email, plus a digest at user-defined times. One `docker compose up` from `.env.example` to working agent.

Cloud SaaS hardening (multi-tenant rls activation, BetterAuth orgs at request scope, Razorpay/Stripe, Inngest swap-in) is **Phase 2** — Phase 1 leaves the seams intact (Job interface, EDITION flag, BetterAuth org plugin already wired).

## 2. Scope summary

| In | Out (Phase 2+) |
|---|---|
| RSS ingestion (Moneycontrol, ET, Mint, BS, SEBI, RBI) | X/Twitter handles (Phase 3 — gated on API plan choice) |
| BSE + NSE corporate announcements polling | NSE Data Vendor licence evaluation |
| Filter agent (Haiku) w/ prompt-cached system prompt | Tenant-overridable rubric UI (config JSON only Phase 1) |
| Analyzer agent (Sonnet) for severity ≥ 2 | RAG (Phase 3), backtest evaluation (Phase 3) |
| Telegram bot push (instant) + Resend email (instant + digest) | WhatsApp Business API (v3) |
| SSE in-app toast for open dashboard tabs | Mobile push (v3) |
| Web feed view + config form (single tenant) | Calibration page (Phase 3 — needs predictions table writes) |
| BullMQ-backed jobs (community runtime) | Inngest cloud worker swap-in (Phase 2) |
| LiteLLM proxy sidecar container (provider-agnostic) | Per-tenant virtual keys + budgets (Phase 2) |
| `docker compose up` 4-container quickstart | Railway cloud deploy (Phase 2) |
| `LICENSE` (Apache 2.0 + ELv2 split) + Apache headers | SAML/OIDC for Enterprise (Phase 4) |

## 3. Workstreams

### 3.1 Ingestion — `/packages/core/ingestion`

**Adapter contract** (shared):
```ts
interface SourceAdapter {
  kind: 'rss' | 'bse_ann' | 'nse_ann' | 'sebi_rss' | 'rbi_html';
  fetch(source: Source, ctx: FetchContext): AsyncIterable<RawItemInput>;
}
interface FetchContext {
  etagCache: KvCache;        // Redis: lastModified/etag per source
  cookies?: CookieJar;       // NSE session cookies
  userAgent: string;
  signal: AbortSignal;
}
interface RawItemInput {
  sourceUrl: string;
  title: string;
  body: string;
  publishedAt?: Date;
  payload: Record<string, unknown>;
}
```

Dedupe: SHA-256 of `${source.id}|${canonicalUrl}|${title}` → `raw_items.hash` unique constraint. Bulk-insert with `ON CONFLICT DO NOTHING`, count returns indicate new items.

**Adapters** (priority order):
1. `rss` — generic feedparser, ETag/Last-Modified respect, 304 fast-path. Covers Moneycontrol, ET, Mint, BS, SEBI.
2. `bse_ann` — POST to `api.bseindia.com/.../AnnSubCategoryGetData/w` with `Origin: bseindia.com`, `Referer: bseindia.com`. JSON response. 60s cadence.
3. `nse_ann` — cookie warm-up GET to `nseindia.com`, refresh every 30 min, then `/api/corporate-announcements?index=equities` JSON. 60s cadence. Browser UA mandatory.
4. `rbi_html` — HTML scrape from `https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx`, parse table rows. 10 min cadence. No RSS available.

Operational guardrails:
- 1 req/s/domain cap via Redis token bucket.
- Real browser UA constant; rotation deferred.
- Per-source health: `last_success_at`, `error_rate_15m`, written to a `source_health` redis hash (`source:<id>:health`).

**Seed data:** A `seed.ts` in `/packages/db` inserts the default source set + one demo tenant + default tenant_config for the OSS first-run experience.

### 3.2 Filter agent — Haiku — `/packages/core/agents/filter`

**Model:** `claude-haiku-4-5` via `@anthropic-ai/sdk` direct.
**Schema:** Zod object emitted via tool-use (already supported in `@insnews/llm`).

```ts
const FilterResult = z.object({
  is_market_relevant: z.boolean(),
  sentiment: z.enum(['positive', 'negative', 'neutral']),
  severity: z.number().int().min(0).max(3),
  tickers: z.array(z.string()).max(20),
  indices: z.array(z.string()).max(10),
  themes: z.array(z.string()).max(8),
  rationale: z.string().max(280),
});
```

**Prompt cache layout** (4 breakpoints max, ordered shortest-volatility-first):
1. **Block A — Static rubric** (cached): sentiment definitions, severity rubric 0–3, output schema reminder, SEBI compliance constraints. ~1500 tokens. Rarely changes.
2. **Block B — Sector + ticker maps** (cached): NIFTY 50 list, BankNifty constituents, sector index members, common ticker → company aliases. ~3000 tokens. Updated quarterly.
3. **Block C — Tenant watchlist + custom instruction** (cached, evicted on config edit): `tenant_config.watchlist + themes_emphasis + themes_ignore + custom_instruction`. ~200–800 tokens. Per-tenant.
4. **Block D — Recent priors** (NOT cached): last 5 items the tenant marked as low-quality (negative feedback loop). 0–500 tokens.

User message: just the new item title + body + source.

Expected cache hit rate: 99% on blocks A+B (only invalidate on rubric edit / quarterly map refresh), 95% on block C (invalidate on tenant config update).

**Batching:** when queue depth ≥ 3, group up to 10 items into a single Haiku call, schema becomes an array of FilterResult. Single-item path falls back when queue depth is low (latency over throughput).

**Severity routing:**
- `0` → drop, audit row in `dropped_items` (new table).
- `1` → insert `digest_queue(tenant_id, item_id, scheduled_for)` at the tenant's next digest slot.
- `2` → emit `realtime_alert` event.
- `3` → emit `realtime_alert` event with `priority='breaking'` flag (Telegram + email both, no rate-limit).

### 3.3 Analyzer agent — Sonnet — `/packages/core/agents/analyzer`

**Model:** `claude-sonnet-4-6` default; `claude-opus-4-7` flag for Team+ tier (Phase 2).
**Trigger:** subscribes to `realtime_alert` event.
**Inputs:** filtered item + recent OHLC context for impacted indices (5 trading days from yfinance via a thin Bun fetch wrapper; Phase 3 swaps to jugaad-data if ToS allows).
**RAG context:** stub in Phase 1 (always empty). Real RAG arrives Phase 3.

**Output schema** (Zod):
```ts
const Prediction = z.object({
  instrument: z.string(),
  horizon: z.enum(['next_open', 'intraday', 'close_today', 'close_3d']),
  direction: z.enum(['up', 'down', 'flat']),
  range_low_pct: z.number(),
  range_high_pct: z.number(),
  probability: z.number().min(0).max(1),
  rationale: z.string().max(600),
});
const Analysis = z.object({
  summary: z.string().max(500),
  predictions: z.array(Prediction).min(1).max(4),
  citations: z.array(z.object({ source_id: z.string(), url: z.string().url() })),
});
```

**Disclaimer enforcement:** renderer (Telegram, email, web) prepends the SEBI disclaimer block from PRD §9.2 unconditionally. Analyzer output does NOT contain the disclaimer text — renderer owns it so it cannot be disabled via prompt injection.

**Persistence:** new tables this phase (additive migration):
- `filter_results(id, item_id, tenant_id, sentiment, severity, tickers[], indices[], themes[], rationale, model, tokens_in, tokens_out, cache_read_tokens, created_at)`
- `analyses(id, item_id, tenant_id, summary, citations_jsonb, model, tokens_in, tokens_out, cache_read_tokens, created_at)`
- `predictions(id, analysis_id, tenant_id, instrument, horizon, direction, range_low_pct, range_high_pct, probability, created_at)`
- `dropped_items(id, item_id, tenant_id, reason, created_at)`
- `digest_queue(id, tenant_id, item_id, scheduled_for, sent_at)`
- `notifications(id, tenant_id, channel, payload_jsonb, sent_at, status)`

All tenant-scoped tables get RLS policies in the same migration.

### 3.4 Worker jobs — `/apps/worker`

Replace `registerHeartbeat` with the four jobs already named in PRD §6.3:

```ts
import { createRuntime } from '@insnews/core';
import { registerPollSources }     from '@insnews/core/jobs/poll-sources';
import { registerFilterAndRoute }  from '@insnews/core/jobs/filter-route';
import { registerAnalyzeAndPush }  from '@insnews/core/jobs/analyze-push';
import { registerSendDigests }     from '@insnews/core/jobs/send-digests';

const runtime = createRuntime();
registerPollSources(runtime);     // cron */30s
registerFilterAndRoute(runtime);  // event: raw_item
registerAnalyzeAndPush(runtime);  // event: realtime_alert
registerSendDigests(runtime);     // cron at tenant digest_times_ist
await runtime.start();
```

Same handler bodies run on both BullMQ (OSS) and Inngest (cloud Phase 2) because the `JobContext` from `/packages/core/src/runtime/types.ts` is impl-agnostic.

### 3.5 Notification channels — `/packages/core/notifications`

- **Telegram** — single bot (`TELEGRAM_BOT_TOKEN`). Webhook handler at `POST /api/v1/webhooks/telegram` (already stubbed in API surface) authenticates the user via `/start <link_token>` flow (one-time token issued from dashboard). Replies stored in `notifications.payload_jsonb` for audit.
- **Resend** — transactional via `RESEND_API_KEY`. One template for instant push, one for digest. MJML or react-email — pick whichever has cleaner Bun support; MJML if Bun-compile issues with react-email.
- **SSE** — Hono route `GET /api/v1/realtime/stream` subscribes to Redis pub/sub channel `tenant:<id>`. Worker calls `redis.publish` after Telegram+email send. Browser uses `EventSource`.

### 3.6 Dashboard — `/apps/web`

| Route | Phase 1 deliverable |
|---|---|
| `/` | Marketing landing (basic) + sign-in link |
| `/sign-in`, `/sign-up` | Already scaffolded — wire org create on first sign-up (BetterAuth `signUp.email` + `organization.create` chained) |
| `/feed` | Server-rendered list of analyses (most recent 50); SSE client component appends new items live |
| `/config` | Watchlist editor (indices + tickers picker), themes emphasis/ignore textareas, digest times, push severity threshold, LLM model dropdown |
| `/api-keys` | Add/remove BYO keys (Anthropic mandatory in community, others optional). Key submitted, encrypted via `/packages/crypto`, stored in `api_keys` |
| `/sources` | List default sources, per-source enable/disable, last-success timestamp |

shadcn/ui components added as needed (`npx shadcn@latest add button input form table card`).

### 3.7 LiteLLM sidecar — `/deploy/compose`

Add fifth container per tech-stack §6.3:
```yaml
litellm:
  image: ghcr.io/berriai/litellm:main-latest
  environment:
    LITELLM_MASTER_KEY: ${LITELLM_MASTER_KEY}
    DATABASE_URL: postgres://insnews:insnews@postgres:5432/litellm
  ports: ['4000:4000']
```

`/packages/llm` gains optional `LITELLM_BASE_URL` + `LITELLM_API_KEY` env. When set, Anthropic client points at LiteLLM instead of `api.anthropic.com`. Community edition default: direct Anthropic (no LiteLLM cost overhead). Cloud edition (Phase 2): LiteLLM mandatory for per-tenant virtual keys + budgets + shared prompt cache.

### 3.8 OSS release polish

- Apache 2.0 header on every `.ts` in `/apps/*` and `/packages/core`, `/packages/db`, `/packages/auth`, `/packages/crypto`, `/packages/llm`. Elastic v2 header on `/packages/billing`, `/packages/sso`.
- Top-level `LICENSE` doc explaining dual-license split.
- `/docs/getting-started.md`, `/docs/byo-keys.md`, `/docs/sources.md`, `/docs/configuration.md`, `/docs/troubleshooting.md` (NSE cookie issues, Telegram bot setup, Resend domain verify).
- Pre-launch checklist: dependency scan (Socket / Snyk), pen-test from §9 P0 checklist, redact list for logger.
- v0.1 GitHub release notes + r/IndiaInvestments + r/IndianStreetBets soft post.

## 4. Sequence (target: Weeks 3–6, 4 weeks)

```
Week 3  ─ RSS adapter contract + 4 RSS sources + dedupe + raw_items writes
        ─ BSE poll adapter (60s, browser UA + headers)
        ─ Filter agent: prompt cache layout, single-item path, FilterResult Zod
        ─ Worker: pollSources + filterAndRoute jobs on BullMQ
Week 4  ─ NSE poll adapter + cookie warmup
        ─ SEBI + RBI adapters
        ─ Analyzer agent: Sonnet, predictions table, persistence
        ─ Worker: analyzeAndPush + sendDigests jobs
        ─ Severity routing → digest_queue / realtime_alert
Week 5  ─ Telegram bot: webhook handler, /start link flow, push renderer
        ─ Resend email: instant + digest templates
        ─ SSE stream + dashboard feed view live updates
        ─ Filter batching (≤10 items / Haiku call when queue depth allows)
Week 6  ─ Config form, sources page, BYO-keys flow
        ─ LiteLLM sidecar container + compose update to 5 containers
        ─ OSS docs, LICENSE split, dependency scan, README polish
        ─ v0.1 tag + GitHub release + announcement
```

## 5. Architecture decisions to lock during Phase 1

1. **Telegram tenant binding** — chosen approach: dashboard mints a one-time link token, user DMs `/start <token>` to bot, handler resolves token → tenant + saves `telegram_chat_id` on `tenant_config`. (Alternatives considered: web-app login button in Telegram. Skipped — login UX clunky for v0.1.)
2. **OHLC fetch source** — Phase 1 uses `yfinance` HTTP via a small Bun adapter (Yahoo Finance public endpoints, no key). Phase 3 evaluates jugaad-data after legal review.
3. **Email template engine** — start with `react-email`; fall back to MJML if Bun compile is unstable. Avoid raw HTML strings — escaping risk.
4. **Severity-3 push override** — `push_min_severity` is honored except for severity-3, which always pushes (rationale: macro shocks override user preference; documented in `/docs/configuration.md`).
5. **Auth on `/api/v1/realtime/stream`** — BetterAuth session cookie only. Token query param rejected to avoid token leakage in logs.

## 6. Risks specific to Phase 1

| Risk | Severity | Mitigation |
|---|---|---|
| NSE cookie warmup flaky | Medium | Health metric + email alert on 5 consecutive failures. Manual fallback: switch to BSE-only for NIFTY exposure (less granular but available). |
| Haiku rate limit on bursty news | Medium | Batch ≤10 items per call when depth ≥3. Tenant-level Redis token bucket on Haiku calls. |
| Telegram bot ban (spam classification) | Low | Single bot per InsNews deployment; rate-limited to ≤30 msgs/sec global (Telegram's hard cap). Severity-3 priority queue jumps ahead. |
| `claude-agent-sdk-typescript` maturity (tech-stack §12.1) | Medium | Phase 1 does NOT use agent-sdk's loop — direct Messages API with tool-use is enough. Re-evaluate at Phase 2 for analyzer multi-step. |
| Sonnet 4.6 availability under LiteLLM proxy | Low | Direct `@anthropic-ai/sdk` path in OSS; LiteLLM proxy is opt-in this phase. |
| Resend India region latency | Low | Resend has Mumbai PoP per recent docs; measure on first deploy. Fallback: AWS SES Mumbai (Phase 2 alt). |

## 7. Acceptance gates for v0.1 OSS ship

- Fresh laptop: `git clone && cp .env.example .env && edit keys && docker compose up -d` produces a polling, filtering, alerting system within 5 minutes of `up`.
- End-to-end latency: a manually-injected high-severity RSS item flows from `raw_items` → Telegram message in ≤ 60s on a single-CPU dev box.
- Filter precision ≥ 90% on a hand-labeled 200-item audit pulled from the first week's `raw_items`.
- All four runtime jobs survive a kill-restart of the worker container without losing in-flight items.
- `/health` returns `db: ok, redis: ok` from the api container.
- BYO-key flow: paste Anthropic key, dashboard shows "validated", filter agent runs within 30s.
- Telegram `/start <token>` binds a chat to a tenant, next severity-2 item arrives as DM.
- README quickstart copy works verbatim.

## 8. Cloud → Phase 2 seams kept open (no Phase 1 work, but design constraints)

- All worker jobs use `@insnews/core/runtime` Job interface — Inngest impl already exists, just unused in community.
- BetterAuth org plugin already wired — Phase 2 activates request-scoped tenant resolver in Hono middleware (already stubbed in `apps/api/src/middleware/tenant.ts`).
- `tenants.billing_provider` column already in schema; Razorpay/Stripe modules sit in `/packages/billing` (Elastic v2) and tree-shake out of community build.
- LiteLLM sidecar already documented in compose; Phase 2 mounts virtual keys per tenant.

## 9. Out-of-scope reminders (per PRD)

- No stock-level buy/sell calls — SEBI exposure (PRD §9, §12). Index direction only.
- No mobile apps (PRD §2 Non-Goals).
- No trade execution / brokerage integration.
- No paid X/Twitter ingestion in Phase 1 — Phase 3, pending cost test.

## 10. Open questions to resolve before kickoff

1. **Anthropic Admin API access for Phase 2** — request key now? Lead time can be weeks for tenant-key provisioning.
2. **yfinance vs alternatives** — confirm Yahoo's public endpoints are stable enough; fallback plan if rate-limited.
3. **Telegram bot username** — `@InsNewsBot` or branded variant; reserve before Week 5 push work.
4. **Resend domain** — pick sending domain (e.g., `insnews.in`, `inbox.insnews.in`); DNS records added in Week 6.
5. **Default sources file location** — committed in `/packages/db/src/seed.ts` so OSS users get a working set on first migrate.
