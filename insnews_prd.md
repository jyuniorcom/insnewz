# InsNews — Product Requirements Document

**Status:** Draft v0.1
**Owner:** Aman Kumar (aman@jyunior.com)
**Last updated:** 2026-05-12
**Distribution model:** Open-source self-host + paid cloud SaaS

---

## 1. Overview

**InsNews** is an AI agent that monitors Indian stock market news (Economic Times, LiveMint, Hindu BusinessLine, The Hindu Business, Google News India aggregate), exchange filings (BSE/NSE corporate announcements), and regulatory updates (SEBI, RBI), then produces:

- **Filtered, sentiment-tagged news** (positive / negative / neutral) relevant to user-defined indices and watchlists.
- **Impact analysis** — predicted direction (up/down/flat) and magnitude band for NIFTY 50, BankNifty, Sensex, and sectoral indices, with calibrated probability.
- **Hybrid notifications** — instant push for high-severity events + user-scheduled digests for routine flow.

Two distributions share one codebase:

1. **Community (OSS, Apache 2.0)** — self-host via single `docker compose up`. User brings their own LLM API keys.
2. **Cloud (paid SaaS)** — multi-tenant, hosted in India region, managed keys or BYO-keys, GST-compliant billing via Razorpay (INR) and Stripe (ROW).

## 2. Goals & Non-Goals

### Goals (v1)
- Surface market-moving news within **≤ 60 seconds** of source publication for high-severity events.
- Filter out > 90% of irrelevant items before the analyzer agent runs (cost containment).
- Produce a single index-level prediction (direction + range + probability) per high-severity event.
- Let users define a personalised filter (index, sector, stock watchlist, custom instructions in natural language).
- Ship a self-host Docker compose path that works with any LLM provider (Anthropic, OpenAI, Google, OpenRouter, Ollama).
- Ship a cloud SaaS with auth, billing (Razorpay + Stripe), GST invoicing, and tenant isolation.
- Track prediction accuracy against actual index moves and surface calibration metrics to users (trust building).

### Non-Goals (v1)
- Trade execution / brokerage integration (no order routing).
- Personalised buy/sell calls on individual stocks (SEBI registration risk — see §12).
- Intraday tick-level alerts (we do news-driven alerts, not price-driven).
- Mobile native apps (web responsive + email + Telegram is enough for v1).
- WhatsApp Business API (v3 — pending business verification + per-msg cost).

## 3. Personas

| Persona | Description | Primary need |
|---|---|---|
| **Active retail trader** | Trades NIFTY/BankNifty F&O 2–5x/week, reads moneycontrol all day. | Don't miss the headline that just moved BankNifty 100 pts. |
| **Long-term investor** | Holds 10–30 stocks, checks once or twice daily. | One clean daily digest filtered to the watchlist + macro events. |
| **Quant / hobbyist dev** | Wants the engine for their own pipeline; builds dashboards, runs backtests. | Self-host with own keys; programmatic API access. |
| **Small RIA / advisory firm** | Already SEBI-registered, uses InsNews as a research aid. | Multi-user accounts, custom RAG over their own research notes. |

## 4. User Stories (priority-ordered)

1. As a trader, I open the dashboard and see today's relevant news, each tagged with sentiment, severity (0–3), and an index-impact prediction.
2. As a user, I set my watchlist (e.g., NIFTY 50 + BankNifty + RELIANCE.NS, HDFCBANK.NS) and a free-text instruction ("emphasise oil prices, RBI rate signals, US Fed spillover"), and the filter agent obeys it.
3. As a user, I choose 2 daily digest times (e.g., 9:00 IST pre-open, 16:00 IST post-close); I receive an email summary at each.
4. As a user, when severity ≥ 2 (high-impact event), I receive an instant alert via Telegram + email, plus an in-dashboard SSE toast if a tab is open.
5. As a self-hoster, I `docker compose up`, paste my Anthropic key in `.env`, and the agent starts polling within 60 seconds.
6. As a cloud user, I sign up with Google, pick a plan (Free / Pro INR or USD), pay via UPI AutoPay or card, and receive a GST-compliant invoice.
7. As a user, I view a calibration page showing "of predictions tagged 70% probability up, X% actually closed up" — for trust.
8. As a user, I upload a few PDFs (broker reports, my notes) and the analyzer cites them when relevant via RAG.
9. As an admin, I see per-tenant LLM cost, alert volume, and source-feed health.

## 5. Functional Requirements

### 5.1 News ingestion

**Sources (v1):**

| Class | Source | Endpoint | Cadence |
|---|---|---|---|
| Exchange filings | BSE Corporate Announcements (primary) | `https://www.bseindia.com/data/xml/announcements.xml` + `https://www.bseindia.com/data/xml/notices.xml` (open RSS, no cookies) | poll every 60s |
| Exchange filings | BSE JSON API (attachment/metadata enrichment) | `https://api.bseindia.com/BseIndiaAPI/api/AnnSubCategoryGetData/w` (with `Origin`, `Referer` headers) | poll every 60s, on-demand for PDFs |
| Exchange filings | NSE official RSS hub (primary) | `https://nsearchives.nseindia.com/content/RSS/*.xml` — 22 feeds incl. `Online_announcements.xml`, `Board_Meetings.xml`, `Insider_Trading.xml`, `Circulars.xml`, `Corporate_action.xml`, `Financial_Results.xml`, `Annual_Reports.xml`, `BRSR.xml`, `Voting_Results.xml`, `Shareholding_Pattern.xml` (cookie-free) | poll every 60s |
| Exchange filings | NSE JSON API (fallback for attachment URL + ISIN) | `https://www.nseindia.com/api/corporate-announcements?index=equities` (cookie-primed session) | fallback only, used to enrich items where RSS lacks fields |
| Regulator | SEBI press releases & circulars | `https://www.sebi.gov.in/sebirss.xml` (valid RSS, ttl=60m) | poll every 5 min |
| Regulator | RBI press releases | `https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx` (HTML scrape via trafilatura — note: site's `Bs_viewRSS.aspx` is HTML, not real RSS) | poll every 10 min |
| Newswire | Economic Times Markets | `economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms` + IPOs/earnings feeds (300-char summary, fresh sub-minute) | poll every 5 min |
| Newswire | LiveMint | `/rss/markets`, `/rss/companies`, `/rss/money` (120-250 char summary, IP-friendly robots.txt) | poll every 5 min |
| Newswire | Hindu BusinessLine | `/markets/feeder/default.rss`, `/markets/stock-markets/feeder/default.rss`, `/economy/feeder/default.rss`, `/companies/feeder/default.rss` (60 items/feed, fresh) | poll every 5 min |
| Newswire | The Hindu Business | `/business/markets/feeder/default.rss`, `/business/feeder/default.rss` (60 items, mainstream IP-respectful publisher) | poll every 5 min |
| Aggregator | Google News India RSS firehose | `news.google.com/rss/search?q=NSE+OR+BSE+OR+nifty+OR+sensex&hl=en-IN&gl=IN&ceid=IN:en` (~100 items, 452-789 char descriptions; aggregates 50+ Indian publishers) | poll every 5 min |

**Dropped from v1 (post-verification):**
- **Moneycontrol (all 5 RSS URLs)** — `marketsnews.xml` Akamai bot-walled (503); other 4 frozen since Aug 2024; robots.txt explicitly bans `GPTBot`, `ChatGPT-User`, `CCBot`, `Google-Extended` — AI ingestion would violate ToS. Network18/Reliance owned.
- **Business Standard (all 3 RSS URLs)** — HTTP 403 under any UA incl. their own `/robots.txt`; Akamai-enforced bot wall. Reconsider in v2 if licensed feed is purchased.
- **X / Twitter (paid API)** — deferred to Phase 2 / v2. Replaced by self-hosted **RSSHub** (Docker, `TWITTER_AUTH_TOKEN` env var) covering `@NSEIndia, @BSEIndia, @SEBI_India, @RBI, @CNBCTV18News, @ETMarkets, @EconomicTimes, @livemint, @NDTVProfitIndia, @ReutersIndia, @deepakshenoy, @MarketsMojo` (configurable per tenant). Nitter effectively dead post-2024.

**Ingestion contract:**
- Each fetched item normalised to `RawItem { id, source, source_url, title, body, published_at, fetched_at, raw_payload }`.
- Dedupe by SHA-256 of (source + canonical_url + title) before enqueueing the filter agent.
- Per-source `Last-Modified` / `ETag` cache → respect 304s, exponential backoff on 5xx/429.
- Each source has a health metric (last successful fetch, error rate). Surfaced on admin dashboard.

**Operational guardrails:**
- Cap polling to 1 req/s per exchange domain.
- Real browser User-Agent for all sources.
- NSE session-cookie helper (one warmup GET to `nseindia.com` per worker boot, refresh every 30 min) — only needed for the JSON fallback path; primary RSS hub at `nsearchives.nseindia.com` is cookie-free.
- Use **lenient RSS parser** (e.g. `feedparser`-style) — several Indian publisher feeds emit malformed XML.
- Article body extraction (when RSS gives link only): **`trafilatura`** (F1 ≈ 0.958, fastest; beats `newspaper4k` and `goose3`).
- NSE/BSE data clients (price context + historical): **`jugaad-data`** (active maintenance Dec 2025, built-in cookie cache) + **`nsepython`** for option-chain/derivatives.

### 5.2 Filter agent (cost-optimised)

- **Model:** `claude-haiku-4-5` (default), swappable per tenant via LiteLLM (Gemini Flash, GPT-4.1-mini, Llama 3.1 8B for self-hosters running Ollama).
- **Prompt-cached system prompt** containing: tenant watchlist, sector mapping, custom instructions, sentiment rubric, severity rubric.
- **Output schema (structured JSON via tool-use):**
  ```json
  {
    "is_market_relevant": true,
    "sentiment": "positive | negative | neutral",
    "severity": 0,            // 0=skip, 1=digest-only, 2=push, 3=breaking
    "tickers": ["RELIANCE.NS"],
    "indices": ["NIFTY 50", "NIFTY ENERGY"],
    "themes": ["earnings", "regulatory", "macro"],
    "rationale": "≤ 280 chars"
  }
  ```
- **Severity rubric (default; tenant-overridable):**
  - 0 — irrelevant (lifestyle, sport, foreign micro-cap).
  - 1 — relevant but routine (analyst coverage change, small-cap result).
  - 2 — meaningful (large-cap result beat/miss, sector regulation, RBI minutes).
  - 3 — breaking macro (rate decision surprise, geopolitical shock, index-heavy guidance cut).
- Sub-200ms latency target per item; batch up to 10 items per Haiku call when queue depth allows.
- Items with `is_market_relevant=false` are dropped (kept in `dropped_items` table for audit + future retraining).

### 5.3 Analyzer agent (depth)

- **Model:** `claude-sonnet-4-6` default; `claude-opus-4-7` available on Pro tier.
- **Triggers:** any item with severity ≥ 2 OR end-of-window batch for severity 1 items rolled into digest.
- **Inputs:** filtered item + tenant RAG context (custom uploads) + recent index price context (last 5 trading days OHLC for the affected indices, fetched via yfinance / jugaad-data).
- **Output schema:**
  ```json
  {
    "summary": "≤ 500 chars plain-language summary",
    "predictions": [
      {
        "instrument": "NIFTY 50",
        "horizon": "next_open | intraday | close_today | close_3d",
        "direction": "up | down | flat",
        "range_low_pct": -0.4,
        "range_high_pct": 0.2,
        "probability": 0.62,
        "rationale": "≤ 600 chars"
      }
    ],
    "citations": [{"source_id": "...", "url": "..."}],
    "disclaimer_required": true
  }
  ```
- All predictions written to `predictions` table for backtest evaluation (§5.7).
- Hard requirement: **every analyzer output must include the SEBI-style disclaimer block** (§12). Renderer enforces it; user cannot disable.

### 5.4 Custom filters & instructions

- Per-tenant config object:
  ```yaml
  watchlist:
    indices: ["NIFTY 50", "BANKNIFTY", "NIFTY IT"]
    tickers: ["RELIANCE.NS", "HDFCBANK.NS", "INFY.NS"]
  themes_emphasis: ["RBI policy", "crude oil", "US Fed"]
  themes_ignore: ["lifestyle", "sport"]
  custom_instruction: "free-text up to 1000 chars"
  digest_times_ist: ["09:00", "16:00"]
  push_min_severity: 2
  llm:
    filter_model: "claude-haiku-4-5"
    analyzer_model: "claude-sonnet-4-6"
    api_keys: {anthropic: "...", openai: "..."}   # encrypted at rest
  ```
- Edited via web dashboard (form) or YAML upload (advanced).
- Changes apply on next poll cycle (≤ 60s).

### 5.5 Notification system

**Hybrid model:**

```
[Cron @30s] fetch RSS+X for active sources
   → enqueue raw_item events (dedupe by hash)
[Filter step] Haiku → severity tag
   → severity ≥ 2: emit realtime_alert event
   → severity == 1: insert into digest_queue(user_id, scheduled_for)
   → severity == 0: drop (audit row)
[Analyzer step] (on realtime_alert) Sonnet/Opus + RAG
   → fan-out: Telegram bot push + transactional email (Resend)
              + Redis pub/sub → SSE to open dashboard tabs
[Cron @user_digest_hour] drain digest_queue → render template → email
```

Channels v1: **Telegram bot DM (primary instant push)**, **email (instant + digest, Resend)**, **in-app feed + SSE toast**.
v3: WhatsApp Business API, mobile push.

### 5.6 RAG (custom index)

- pgvector + pgvectorscale on Postgres (single DB, RLS for tenant isolation).
- User uploads PDF / TXT / MD / DOCX up to 50 files / 50 MB total on Pro tier.
- Chunking: 800-token chunks, 100-token overlap, `text-embedding-3-large` (or BAAI/bge-m3 for self-host).
- Retrieval: top-k=8 per analyzer call, filtered by tenant_id and recency.
- Migration path: if a tenant > 5M chunks, swap backend to Qdrant transparently (interface gated).

### 5.7 Backtest / accuracy tracker

- `predictions` table: `{prediction_id, tenant_id, item_id, instrument, horizon, direction, range_low, range_high, probability, created_at}`.
- Daily Inngest job at 18:00 IST: for each prediction whose horizon has elapsed, fetch the actual index move (yfinance), compute outcome, write `prediction_outcomes`.
- Dashboard surfaces per-instrument: hit rate by direction, calibration curve (predicted prob bucket vs realised hit rate), Brier score.
- Public marketing benefit: published calibration page proves trust.

## 6. Tech Architecture

### 6.1 Stack

| Layer | Choice | Rationale |
|---|---|---|
| Runtime | **Bun 1.x** | Fastest TS runtime, native TS, built-in bundler/test. |
| Backend API | **Hono on Bun** | Edge-ready, smallest deps, ~150k req/s. Single language with frontend. |
| Frontend | **Next.js 15 (App Router) + shadcn/ui + Tailwind** | Server components for dashboard, edge for marketing. |
| ORM | **Drizzle** | Type-safe, SQL-first, fast cold-start, edge-compatible. |
| Validation | **Zod** | Boundary validation + LLM tool schema via `zod-to-json-schema`. |
| Background jobs (cloud) | **Inngest TS SDK** | Durable steps, fan-out, cron, retries — multi-step LLM with failure recovery. |
| Background jobs (OSS) | **BullMQ + Redis** | TS-native, no Python dep. Same `Job` interface as Inngest. |
| DB | **Postgres 16** | Single source of truth. RLS for tenant isolation. |
| Vector | **pgvector + pgvectorscale** | Same Postgres, RLS-scoped. |
| Cache / queue broker | **Redis 7** | BullMQ broker, rate-limit token buckets, source ETag cache, pub/sub. |
| Auth (both editions) | **BetterAuth** + Drizzle adapter | Unified codepath, orgs, seats, MFA, OAuth, self-hostable, no vendor lock. |
| LLM gateway | **LiteLLM proxy** (Python sidecar container) | BYO-keys per tenant, virtual keys, per-key budgets, provider-agnostic. |
| Anthropic direct | `@anthropic-ai/sdk` | Prompt-cache + tool-use bypass LiteLLM where deeper SDK features needed. |
| Email | **Resend** | Cheapest reliable transactional in India region. |
| Instant push | **Telegram bot** + Email | Free, sub-second, browser-absent users. |
| In-app realtime | **Redis pub/sub → SSE** | No separate WS server. In-app feed only; Telegram primary async channel. |
| RSS parsing | **`feedparser`-style lenient parser** (TS port or Python sidecar) | Tolerates malformed XML emitted by FE / CNBC / Outlook feeds. |
| Article body extraction | **`trafilatura`** (Python sidecar) | F1 ≈ 0.958 in independent benchmarks, beats `newspaper4k` / `goose3`; 4.8× faster than `news-please`. |
| Twitter/X bridge (Phase 2) | **Self-hosted RSSHub** Docker w/ `TWITTER_AUTH_TOKEN` | Defers paid X API to v2; Nitter dead. |
| NSE/BSE Python clients (price context, derivatives) | **`jugaad-data`** + **`nsepython`** | Active maintenance Dec 2025; built-in cookie cache. |
| Storage (uploads) | **Tigris / Cloudflare R2** (cloud) / **MinIO** (OSS) | S3-compat, zero/low egress. |
| Hosting (cloud) | **Railway (Singapore, Mumbai when GA)** for API + worker + LiteLLM + managed Postgres + Redis, **Vercel** for Next.js | Single-vendor backend, managed PG+Redis built-in, internal networking for sidecars. |
| Hosting (OSS) | Single `docker compose` | Postgres + Redis + app (api+worker+web) + LiteLLM in four containers. |

### 6.2 Repo layout (monorepo)

```
/apps/web          Next.js 15 (App Router, RSC)
/apps/api          Hono + Bun — same code, both editions
/apps/worker       Inngest fns (cloud) | BullMQ tasks (OSS) — shared core via Job interface
/packages/core     ingestion adapters, agents, RAG  (Apache 2.0)
/packages/billing  Razorpay + Stripe                (Elastic License v2 — cloud-only)
/packages/sso      SAML / OIDC                      (Elastic License v2 — cloud-only)
/packages/db       Drizzle schema + migrations
/packages/auth     BetterAuth config
/packages/crypto   envelope encryption helpers
/packages/llm      LiteLLM client + Anthropic SDK wrapper
/deploy/compose    docker-compose.yml + .env.example for self-host
/deploy/railway    railway.json + service configs for cloud
/docs              user-facing setup docs
```

Edition gate: `EDITION=community|cloud` env var. Community build tree-shakes `/packages/billing` and `/packages/sso`.

### 6.3 Hybrid realtime + scheduled flow (concrete)

```ts
// apps/worker/src/fns/poll-sources.ts
export const pollSources = inngest.createFunction(
  { id: "poll-sources" },
  { cron: "*/30 * * * * *" },                   // every 30s
  async ({ step }) => {
    for (const source of await activeSources()) {
      const items = await step.run(`fetch:${source.id}`, () => fetch(source));
      for (const item of items) {
        if (await dedupe.seen(item)) continue;
        const { id } = await store(item);
        await step.sendEvent("raw_item", { name: "raw_item", data: { itemId: id } });
      }
    }
  },
);

export const filterAndRoute = inngest.createFunction(
  { id: "filter-and-route" },
  { event: "raw_item" },
  async ({ event, step }) => {
    const item = await loadItem(event.data.itemId);
    const tenant = item.tenant;
    const result = await step.run("filter", () => haikuFilter(item, tenant.config));
    if (result.severity >= 2) {
      await step.sendEvent("realtime_alert", {
        name: "realtime_alert", data: { itemId: item.id, filter: result },
      });
    } else if (result.severity === 1) {
      await digestQueue.insert({
        tenantId: tenant.id, itemId: item.id, scheduledFor: nextDigestSlot(tenant),
      });
    }
  },
);

export const analyzeAndPush = inngest.createFunction(
  { id: "analyze-and-push" },
  { event: "realtime_alert" },
  async ({ event, step }) => {
    const analysis = await step.run("analyze", () => sonnetAnalyze(event.data));
    await Promise.all([
      step.run("telegram_push", () => telegram.send(analysis)),
      step.run("email_push",    () => resend.send(analysis)),
      step.run("sse_publish",   () => redis.publish(`tenant:${analysis.tenantId}`, analysis)),
    ]);
    await storePredictions(analysis.predictions);
  },
);

export const sendDigests = inngest.createFunction(
  { id: "send-digests" },
  { cron: "TZ=Asia/Kolkata 0 9,12,16,21 * * *" },
  async ({ step }) => {
    for (const tenant of await tenantsWithDigestDue()) {
      const items = await digestQueue.drain(tenant.id);
      if (!items.length) continue;
      const body = await step.run("render", () => renderDigest(items));
      await step.run("send", () => resend.send(body));
    }
  },
);
```

OSS edition swaps Inngest for BullMQ behind the same `Job` interface — handler bodies are unchanged.

### 6.4 Data model (key tables)

```
tenants           (id, plan, billing_provider, region, edition, created_at)
users             (id, tenant_id, email, role)
sources           (id, kind, name, url, headers_json, poll_interval_s, enabled)
tenant_sources    (tenant_id, source_id, enabled)             -- per-tenant overrides
tenant_config     (tenant_id, watchlist_json, themes_json, custom_instruction,
                   digest_times_ist, push_min_severity, llm_config_json)
raw_items         (id, source_id, source_url, title, body, published_at, fetched_at,
                   payload_jsonb, hash UNIQUE)
filter_results    (id, item_id, tenant_id, sentiment, severity, tickers[],
                   indices[], themes[], rationale, model, tokens_in, tokens_out)
analyses          (id, item_id, tenant_id, summary, citations_jsonb, model,
                   tokens_in, tokens_out, created_at)
predictions       (id, analysis_id, tenant_id, instrument, horizon, direction,
                   range_low_pct, range_high_pct, probability, created_at)
prediction_outcomes (prediction_id PK, evaluated_at, actual_pct, hit BOOL,
                     direction_correct BOOL, brier_component)
digest_queue      (id, tenant_id, item_id, scheduled_for, sent_at)
notifications     (id, tenant_id, channel, payload_jsonb, sent_at, status)
rag_documents     (id, tenant_id, filename, mime, uploaded_at, status)
rag_chunks        (id, document_id, tenant_id, chunk_index, text, embedding vector(3072))
api_keys          (id, tenant_id, provider, encrypted_key, label, created_at)
billing_subscriptions (id, tenant_id, provider, external_id, plan, status, period_end)
webhook_events    (provider, event_id PK, received_at, processed_at, payload_jsonb)
```

RLS policies on every tenant-scoped table: `USING (tenant_id = current_setting('app.tenant_id')::uuid)`.

### 6.5 API surface (high-level)

```
ALL   /api/v1/auth/*                      (BetterAuth handler — sign-in, OAuth, MFA, orgs)
POST  /api/v1/webhooks/telegram           (Telegram bot updates, HMAC-verified)
GET   /api/v1/feed?since=...&severity_min=...
GET   /api/v1/items/{id}                  full item + filter + analysis
GET   /api/v1/predictions?instrument=...
GET   /api/v1/calibration?instrument=...
PUT   /api/v1/config                      tenant_config
POST  /api/v1/rag/documents               multipart upload
POST  /api/v1/api-keys                    BYO-keys
GET   /api/v1/sources/health
POST  /api/v1/billing/checkout            returns Razorpay or Stripe URL
POST  /api/v1/billing/webhook/razorpay
POST  /api/v1/billing/webhook/stripe
GET   /api/v1/realtime/stream             Server-Sent Events, tenant-scoped via auth cookie
```

## 7. Cloud SaaS specifics

### 7.1 Pricing (initial proposal)

| Tier | INR (Razorpay) | USD (Stripe) | Limits |
|---|---|---|---|
| Free | ₹0 | $0 | 1 watchlist, 1 digest/day, 7-day history, no realtime, no RAG, BYO-keys mandatory |
| Pro | ₹999/mo | $19/mo | 5 watchlists, 4 digests/day, realtime alerts, 50 RAG docs, managed keys (capped) or BYO |
| Team | ₹3,999/mo | $79/mo | 5 seats, shared workspace, API access, priority models (Opus) |
| Enterprise | custom | custom | SSO, audit log, on-prem assistance, custom SLAs |

### 7.2 Billing routing

- At first paid checkout, detect region: Cloudflare / Vercel `request.geo.country` + currency selector on pricing page.
- Persist `billing_provider` enum on `tenants` (`razorpay | stripe`). Never migrate between providers — locked at first checkout.
- **Razorpay path:** Subscriptions API (`plan_id` + `subscription_id`), UPI AutoPay primary (₹15k limit OK for ≤ Team tier), eMandate fallback. RBI 24h pre-debit auto-handled by Razorpay; we react to `subscription.charged` webhook to extend access.
- **Stripe path:** Stripe Billing + Stripe Tax + Customer Portal for self-serve up/downgrade.
- **Webhook idempotency:** `webhook_events` table with unique `(provider, event_id)`; handler upserts then no-ops on duplicate.
- **Reconciliation:** nightly job hits `GET /subscriptions?status=active` (Razorpay) and `GET /subscriptions` (Stripe), diffs against DB, flags drift to admin.

### 7.3 GST compliance

- Razorpay Invoices API for all INR customers. Pass `customer.gstin`, line item with HSN/SAC `998314` (software services), 18% IGST/CGST+SGST split based on customer state vs business state.
- Stripe Tax does not handle Indian GST correctly — never used for INR invoicing.
- B2C INR users without GSTIN: 18% IGST, no input credit.

### 7.4 Auth & multi-tenancy

- **BetterAuth** (both editions) provides email/password, OAuth (Google), MFA, organizations, and seats. Drizzle adapter writes to the same Postgres. SAML/OIDC via `/packages/sso` on cloud Enterprise tier.
- BetterAuth org = `tenants` row 1:1. Org admin can invite seats up to plan limit.
- Hono middleware derives `tenant_id` from the BetterAuth session, then executes `SET LOCAL app.tenant_id = $1` inside the request transaction to activate RLS for that connection.
- BYO-key storage: AES-256-GCM envelope encryption. KEK from Railway env var `MASTER_KEY` (default) or AWS KMS (Enterprise); per-tenant DEK stored encrypted in `tenant_keys`. See tech-stack §5.

## 8. OSS / self-host specifics

### 8.1 Deployment

```bash
git clone https://github.com/<org>/insnews
cd insnews
cp .env.example .env
# edit .env: ANTHROPIC_API_KEY, optional OPENAI_API_KEY, X_API_BEARER, etc.
docker compose up -d
# open http://localhost:3000
```

`.env.example` (key vars):
```
EDITION=community
ANTHROPIC_API_KEY=
OPENAI_API_KEY=                 # optional, fallback
X_API_BEARER=                   # optional, enables X handles
RESEND_API_KEY=                 # optional, enables email digest
DATABASE_URL=postgres://...
REDIS_URL=redis://...
TIMEZONE=Asia/Kolkata
DIGEST_TIMES=09:00,16:00
```

### 8.2 Docs (`/docs`)

- `getting-started.md` — install + first-run.
- `configuration.md` — full env reference.
- `byo-keys.md` — Anthropic / OpenAI / Gemini / OpenRouter / Ollama setup.
- `sources.md` — adding/removing news sources, source schema.
- `custom-agents.md` — overriding filter/analyzer prompts.
- `rag.md` — uploading custom docs.
- `migrations.md` — DB upgrade path.
- `troubleshooting.md` — NSE cookie issues, X rate limits, Resend setup.

### 8.3 Edition parity

| Feature | Community | Cloud |
|---|---|---|
| All sources, filter, analyzer, RAG, backtest | ✅ | ✅ |
| BYO-keys | ✅ | ✅ |
| Single-user auth | ✅ | — |
| Multi-tenant orgs, seats | — | ✅ |
| Razorpay/Stripe billing | — | ✅ |
| SSO (SAML / OIDC) | — | ✅ |
| Managed updates, India-region hosting | — | ✅ |

## 9. Compliance & Legal (CRITICAL)

### 9.1 SEBI exposure

- **SEBI (Research Analysts) Regulations, 2014** (last amended 10 Feb 2025): any research report / recommendation / target / view distributed publicly requires RA registration.
- **SEBI (Investment Advisers) Regulations, 2013** (last amended 16 Dec 2024): personalised advice requires IA registration.
- An InsNews output of "NIFTY likely up 0.4% tomorrow with 62% probability" *is* functionally a research view. SEBI's 2024 finfluencer crackdown shows enforcement is real.

### 9.2 Mitigation strategy

1. **Frame outputs as educational / informational, not investment advice.** Every analysis renders the disclaimer block:

   > InsNews is not a SEBI-registered Investment Adviser or Research Analyst. The information above is automatically generated by AI for educational purposes only and does not constitute investment advice, a recommendation, or a solicitation to buy or sell any security. Predictions are probabilistic and historically inaccurate. Past performance is not indicative of future results. Consult a SEBI-registered adviser before making investment decisions.

2. **No individual stock buy/sell calls in v1.** Index direction commentary is closer to permitted "market commentary." Stock-level sentiment surfaced *as-is from the news source*, not as our recommendation.

3. **Conflict of interest disclosure**: founder + team holdings registered annually, surfaced in `/legal/conflicts`.

4. **Self-host carve-out is partial**: shipping the OSS code is fine. Running a hosted instance that distributes signals is the regulated act — applies to the cloud edition only. Self-hosters take their own legal responsibility (called out in `LICENSE` and onboarding).

5. **Pre-launch legal review** by an Indian securities lawyer before the cloud edition opens to paid users. Budget item: ₹1.5–3L.

### 9.3 Data redistribution

- NSE/BSE Data Sharing & Usage Policy prohibits commercial redistribution of market data without a Data Vendor licence.
- v1 mitigation: **never ship raw exchange announcements to users**. Always render summaries + link back to the source. We are quoting/excerpting under fair-use-style norms, not redistributing the dataset.
- For price context (yfinance / jugaad-data), label as "delayed, indicative" and never as authoritative quote.
- Cloud roadmap: evaluate paid NSE Data licence in v2 once revenue justifies it.

### 9.4 Newswire ToS

- Approved publishers (post-verification May 2026): **Economic Times** (TIL), **LiveMint** (HT Media), **Hindu BusinessLine** + **The Hindu Business** (The Hindu Group), **Google News India** aggregator.
- TIL (ET) and HT Media (Mint) terms forbid scraping; **only consume their public RSS feeds**, store summaries + links, never republish full articles. AI-summarize the linked article body under fair-dealing for indexing; surface our summary + link, never the source body.
- Hindu Group RSS is the friendliest IP posture of the four — full RSS in robots.txt allow-list.
- Polite poll cadence (≥ 5 min/feed), respect 304s, sane User-Agent.
- **Excluded publishers (v1):** Moneycontrol (robots.txt bans `GPTBot`/`CCBot`/`Google-Extended` — AI ingestion = ToS violation; Network18/Reliance enforcement risk); Business Standard (Akamai bot-wall returns 403 incl. on robots.txt — clear "no" signal).

### 9.5 X / Twitter

- **Deferred to Phase 2.** Direct paid X API ($100+/mo Basic, 2M cap on pay-per-use) is held back until cloud revenue justifies.
- Phase 2 plan: self-host **RSSHub** Docker container with `TWITTER_AUTH_TOKEN` (user-supplied auth cookie) on a small VPS. Covers verified handles via RSS bridge, no API spend. Nitter alternatives are effectively dead post-2024.
- If Phase 2 user demand justifies it, re-evaluate paid X tier for SLA and higher throughput.

## 10. License

- `/packages/core` + `/apps/*`: **Apache 2.0** (permissive, encourages contribution).
- `/packages/billing` + `/packages/sso`: **Elastic License v2** (PostHog/Sentry pattern — prevents AWS-style strip-mining of SaaS-specific modules).
- Top-level `LICENSE` document explains the split.

## 11. Roadmap & Phasing

### Phase 0 — Foundation (Weeks 1–2)
- Turborepo + Bun workspaces scaffold, CI, Postgres + Redis docker compose, Hono hello-world, Next.js dashboard scaffold, BetterAuth + Drizzle wiring, LiteLLM proxy container, Inngest setup.

### Phase 1 — OSS MVP (Weeks 3–6)
- Source ingestion: NSE 22 official RSS feeds (cookie-free) + BSE `announcements.xml`/`notices.xml` + BSE JSON enrichment + SEBI RSS + RBI HTML scrape + ET markets RSS + LiveMint (3 feeds) + Hindu BusinessLine (4 feeds) + The Hindu Business (2 feeds) + Google News India RSS firehose.
- Filter agent (Haiku) with prompt-cached system prompt, structured output via tool-use.
- Analyzer agent (Sonnet) with NIFTY/BankNifty/Sensex/sectoral support.
- BullMQ worker pulls `raw_item` events → filter → severity routing.
- Web feed UI, filters, basic config form, SSE in-app toast.
- Email digest via Resend + **Telegram bot push** (primary instant channel).
- `docker compose up` flow (4 containers), README, getting-started doc.
- **Ship as v0.1 OSS release.**

### Phase 2 — Cloud SaaS MVP (Weeks 7–10)
- Multi-tenant hardening (RLS, tenant-scoped routes via Hono middleware).
- BetterAuth orgs + seats + MFA + Google OAuth.
- Razorpay subscriptions + Stripe billing + GST invoicing.
- Inngest worker swap-in via shared `Job` interface.
- BYO-keys storage (envelope-encrypted).
- Pricing page, checkout flow, billing portal.
- Railway services + env wiring + first cloud deploy.
- **Soft launch cloud beta to waitlist.**

### Phase 3 — RAG + Backtest (Weeks 11–13)
- Upload UI, embedding pipeline, pgvector retrieval into analyzer.
- Predictions table, daily evaluation job, calibration dashboard.
- X / Twitter ingestion via **self-hosted RSSHub** Docker (user-supplied `TWITTER_AUTH_TOKEN`); paid X API deferred to v2.
- Source health admin dashboard.

### Phase 4 — Polish & GA (Weeks 14–16)
- Legal review, finalised disclaimer rendering, conflicts registry.
- SAML / OIDC (`/packages/sso`) for Enterprise tier.
- Onboarding tour, sample watchlists, marketing site, public calibration page.
- Public launch + Product Hunt + r/IndiaInvestments / r/IndianStreetBets posts.

### v2 candidates
- WhatsApp Business API.
- Mobile native apps.
- Custom agents marketplace (community-shared filter/analyzer prompts).
- Paid NSE Data licence.
- Backtest replay UI ("show me what you would have said on 2023-03-22").
- Paid X / Twitter API (Basic tier) if RSSHub bridge proves insufficient.
- Paid news APIs cross-check / fallback: **Marketaux** (ticker-tagged sentiment), **GNews**, **NewsData.io** — free tiers evaluated for resilience.
- Reconsider **Business Standard** if licensed feed becomes available.

## 12. Success Metrics

| Metric | v1 target |
|---|---|
| Source ingestion uptime | ≥ 99.5% per feed |
| Filter agent precision (manual sample audit) | ≥ 90% |
| Filter agent recall on severity ≥ 2 events | ≥ 95% |
| End-to-end latency (publish → user notify) for severity ≥ 2 | ≤ 60s p50, ≤ 120s p95 |
| Analyzer direction accuracy (next_open horizon) | calibration error ≤ 0.1 (Brier) |
| OSS GitHub stars at GA | 500 |
| Cloud paid conversions in first 90 days post-GA | 100 |
| OSS deployments (telemetry-opt-in install pings) | 1,000 |

## 13. Risks & Mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| SEBI enforcement against unregistered advisory | **High** | Disclaimer + framing + no stock calls + legal review pre-launch. |
| NSE/BSE data redistribution claim | High | Summary-only, link-back, never bulk-redistribute. |
| LLM cost runaway (Sonnet on every news item) | High | Haiku gate + severity threshold + prompt caching + per-tenant budget. |
| X API pricing change blocks ingestion | Medium | RSS-first; X is supplemental. Build for graceful degradation. |
| Source HTML / API breaks (NSE redesign) | Medium | Health dashboard + alerts to ops + fallback to alternate source where redundant. |
| Akamai bot-walls expand to currently-allowed publishers (e.g., LiveMint, ET) | Medium | Already lost Moneycontrol + Business Standard to bot walls. Mitigate via Google News India RSS firehose (50+ publishers), Hindu Group as IP-friendly anchor, lenient User-Agent rotation, evaluate paid news APIs (Marketaux/GNews) as v2 fallback. |
| Publisher robots.txt adds AI-bot ban mid-flight (Moneycontrol precedent) | Medium | Audit robots.txt quarterly per source; drop publishers that ban `GPTBot`/`CCBot`/`Google-Extended` to avoid ToS escalation. |
| Razorpay webhook drops | Medium | Nightly reconciliation job. |
| Self-hosters misuse for stock tipping at scale | Medium | OSS LICENSE has anti-abuse clause + clear docs + no stock-call feature in v1. |
| Prediction accuracy worse than coin flip → reputation hit | Medium | Surface calibration honestly; underclaim probability; backtest publicly. |

## 14. Open Questions

1. Should self-hosters get any default model out of the box (e.g., Ollama llama3.1:8b) so they can demo without keys, or hard-require BYO-keys at first run?
2. Do we charge for the OSS-edition on managed hosting (i.e., a "managed self-host" tier between Free Cloud and Pro Cloud)?
3. Backtest evaluation source — yfinance is free but lagging; jugaad-data is more current but ToS-grey. Pick one or fall through.
4. Do we need a "research mode" that skips disclaimers for internal/admin users? (Probably no — keep one rendering path.)
5. Conflict-of-interest registry — manual disclosure doc, or programmatic broker-account integration in v2?

---

**Appendix A — Sources cited (research):**

- BSE Announcements, https://www.bseindia.com/corporates/ann.html
- NSE RSS hub, https://www.nseindia.com/static/rss-feed
- NSE Data Sharing & Usage Policy (PDF), https://nsearchives.nseindia.com/web/sites/default/files/inline-files/NSE_Data_Sharing&Usage_Policy.pdf
- SEBI RSS, https://www.sebi.gov.in/sebirss.xml
- SEBI Research Analysts Regulations (Feb 2025), https://www.sebi.gov.in/legal/regulations/feb-2025/securities-and-exchange-board-of-india-research-analysts-regulations-2014-last-amended-on-february-10-2025-_92320.html
- SEBI Investment Advisers Regulations (Dec 2024), https://www.sebi.gov.in/legal/regulations/dec-2024/securities-and-exchange-board-of-india-investment-advisers-regulations-2013-last-amended-on-december-16-2024-_90151.html
- Razorpay Invoices API, https://razorpay.com/docs/api/payments/invoices/
- LiteLLM multi-tenant docs, https://docs.litellm.ai/docs/proxy/multi_tenant_architecture
- jugaad-data, https://github.com/jugaad-py/jugaad-data
- Inngest vs Temporal 2026, https://devversus.com/compare/inngest-vs-temporal
- PostHog license model, https://devtoolpicks.com/blog/posthog-vs-plausible-vs-fathom-vs-mixpanel-2026
