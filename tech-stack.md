# InsNews — Tech Stack

**Status:** Draft v0.1
**Owner:** Aman Kumar (aman@jyunior.com)
**Last updated:** 2026-05-12
**Companion to:** `insnews_prd.md`

---

## 1. Decision Summary

| Constraint | Resolution |
|---|---|
| Security P0 | RLS + envelope encryption + Zod + HMAC webhooks + audit log |
| Performance P0 | Bun + Hono, prompt-cached LLM, batched filter, severity gate |
| OSS easy setup | Single TS monorepo, 4-container `docker compose`, BYO-key in `.env` |
| Paid cloud | Same codebase, edition flag toggles billing/SSO modules |
| Instant notification | Telegram + Email primary; SSE in-app secondary |
| AI agents SDK | `@anthropic-ai/sdk` direct + LiteLLM proxy sidecar |
| Cost optimized | Prompt cache + batch + severity gate + per-tenant budget |

---

## 2. Language Verdict — TS Monorepo Both Editions

Forking OSS (TS) vs Cloud (Python+TS) = two codebases drift. Maintenance pain compounds.

Workload is I/O-bound: poll → LLM HTTP → push. Language perf delta drowned by LLM latency.

| Bench | Throughput |
|---|---|
| Bun + Hono | ~150k req/s |
| FastAPI uvicorn | ~30–50k req/s |
| Poll workload need | <100 req/s |
| LLM call dominant | 200ms–2s per call |

**Verdict:** single TS monorepo, both editions. Python LLM ecosystem accessed via **LiteLLM proxy as sidecar container** — universal HTTP gateway, zero Python in app code.

Go/Rust ruled out — Anthropic Agent SDK is Python/TS only, bottleneck is LLM latency not CPU.

---

## 3. Stack Table

| Layer | Choice | Rationale |
|---|---|---|
| Runtime | **Bun 1.x** | Fastest TS runtime, native TS, built-in bundler/test |
| API framework | **Hono** | Edge-ready, smallest deps, native Bun, ~150k req/s |
| Web | **Next.js 15 App Router + shadcn/ui + Tailwind** | RSC for dashboard, edge for marketing |
| Workers (cloud) | **Inngest TS SDK** | Durable steps, fan-out, cron, retries |
| Workers (OSS) | **BullMQ + Redis** | TS-native, no Python dep, same `Job` interface |
| LLM gateway | **LiteLLM proxy** (Python sidecar container) | BYO-keys, virtual keys, per-key budgets, provider-agnostic |
| Anthropic direct | `@anthropic-ai/sdk` for agent calls | Prompt cache + tool-use bypass LiteLLM |
| DB | **Postgres 16 + pgvector + pgvectorscale** | RLS multi-tenant, single source of truth |
| ORM | **Drizzle** | Type-safe, fast cold-start, SQL-first, edge-compatible |
| Queue/cache | **Redis 7** | BullMQ broker, ETag cache, rate-limit token buckets |
| Auth | **BetterAuth** | Unified OSS + Cloud, orgs, seats, MFA, OAuth, Drizzle adapter |
| Realtime | **Redis pub/sub → SSE** | In-app feed only; async push channels primary |
| Email | **Resend** | Cheapest reliable transactional in India region |
| Push (instant) | **Telegram bot** + Email | Free, sub-second, browser-absent users |
| Push (v3) | WhatsApp Business API | ₹0.35/msg, business verification ~2 weeks |
| Object storage | **S3-compat** — Tigris / R2 (cloud), MinIO (OSS) | Cheaper than Supabase Storage at scale |
| Validation | **Zod** | Boundary-only, doubles as LLM tool schema via `zod-to-json-schema` |
| Hosting (cloud) | **Railway** + **Vercel** | See §6 |
| Hosting (OSS) | **docker compose**, 4 containers | postgres + redis + app + litellm |

---

## 4. Realtime / Notification Channels

Browser rarely open → async push primary. Drop Supabase Realtime entirely.

| Severity | Primary channel | Backup | Latency target |
|---|---|---|---|
| 3 breaking | Telegram + Email | SSE if tab open | ≤30s |
| 2 high | Email | Telegram + SSE | ≤60s |
| 1 routine | Email digest at user time | — | scheduled |
| 0 | drop (audit row) | — | — |

**Telegram is Phase 1** (original PRD draft put it at Phase 4 — moved earlier and PRD re-synced). Free, India-heavy usage, sub-second push, bot DMs trivial. Replaces WebSocket as primary instant channel.

WhatsApp Business API — Phase 3.

SSE over Redis pub/sub for in-app feed. No WebSocket server.

---

## 5. Secrets — Envelope Encryption

Same code path both editions, KEK source differs.

```
KEK (master)  →  wraps  →  DEK per tenant  →  wraps  →  user BYO API keys
```

| Edition | KEK source |
|---|---|
| Cloud (default) | Railway env var `MASTER_KEY` (32-byte base64) |
| Cloud (Enterprise) | AWS KMS managed master key |
| OSS | `.env` `MASTER_KEY=` (base64). One-line setup. Rotate via re-encrypt CLI. |

- Crypto: `@noble/ciphers` AES-256-GCM
- DEK stored encrypted in `tenant_keys` table
- Decrypt only in-memory at LLM call
- Vault rejected for OSS — extra container, extra docs. KEK-in-env wins simplicity.

---

## 6. Hosting — Railway + Vercel

### 6.1 Cloud topology

| Service | Host | Region | Notes |
|---|---|---|---|
| Web (Next.js) | **Vercel** | Global edge (Mumbai PoP) | Edge SSR, static cache |
| API (Hono + Bun) | **Railway** | Singapore (or Mumbai if available) | Dockerfile deploy, autoscale |
| Worker (Inngest fns) | **Railway** | Same region as API | Separate service, shared image |
| LiteLLM proxy | **Railway** | Same region | Sidecar service, internal-only networking |
| Postgres + pgvector | **Railway managed Postgres** | Same region | OR Neon Mumbai if latency wins |
| Redis | **Railway managed Redis** | Same region | BullMQ broker, ETag cache |
| Object storage | **Tigris** or **Cloudflare R2** | Global | S3-compat, sub-region cache |
| Email | **Resend** | — | API |
| Telegram | Telegram Bot API | — | Webhook to Railway API |

**Region note:** Railway as of 2026-05 supports `asia-southeast1` (Singapore, ~80–100ms IN) and rolling out `asia-south1` (Mumbai). Verify Mumbai availability at deploy; fall back to Singapore if not GA. Vercel edge serves Next.js from Mumbai PoP regardless.

**Why Railway over Fly.io:**
- Simpler deploy (Dockerfile + `railway up`, no `fly.toml` per service)
- Managed Postgres + Redis built-in (vs Fly + Supabase split)
- Internal networking by default for sidecars (LiteLLM)
- Predictable usage-based billing
- One-click env var sharing across services

**Why Vercel still for web:**
- Best Next.js 15 RSC support
- Edge functions for marketing pages
- ISR cache for `/calibration` public page
- Free tier generous for OSS demo

### 6.2 Railway service layout

```
project: insnews-prod
├─ web-api          (Hono, port 8080)         → public domain api.insnews.in
├─ worker           (Inngest fns)             → internal only
├─ litellm          (Python proxy, port 4000) → internal only
├─ postgres         (Railway managed)         → internal only
└─ redis            (Railway managed)         → internal only
```

All non-public services bind to Railway private network (`*.railway.internal`). Only `web-api` exposes public domain via Railway proxy with HTTPS auto-cert.

### 6.3 OSS topology — `docker compose`

```yaml
# deploy/compose/docker-compose.yml
services:
  postgres:    # postgres:16-alpine + pgvector
  redis:       # redis:7-alpine
  app:         # Bun runtime — runs api + worker + web (Next.js standalone)
  litellm:     # ghcr.io/berriai/litellm:latest
```

4 containers. `cp .env.example .env`, paste keys, `docker compose up -d`. Done.

---

## 7. Performance Budget

End-to-end p50 for severity ≥2:

```
Source publish → fetch        ~30s   (poll cadence dominates)
Dedupe + enqueue               10ms
Haiku filter (batch + cached)  300ms
Sonnet analyze                 1.5s
Telegram push                  200ms
Email send                     500ms
─────────────────────────────
~32.5s p50  (SLO ≤60s p50)
```

Bun + Hono not the bottleneck. Poll cadence is. Drop BSE/NSE poll to 30s for severity-3 events.

---

## 8. Cost Optimization

1. **Prompt cache** Haiku system prompt (tenant config + rubric) — ~90% read-cost cut
2. **Batch filter** ≤10 items per Haiku call when queue depth allows
3. **Severity gate** — Sonnet only on severity ≥2
4. **LiteLLM per-tenant hard budget** — cap monthly spend
5. **OSS BYO-keys default** — zero LLM cost for self-hosters
6. **Postgres scale-to-zero** in dev; Railway pay-per-use in prod
7. **Telegram free** vs WhatsApp ₹0.35/msg
8. **Tigris/R2 zero egress** — cheaper than S3 for global RAG fetches

---

## 9. Security P0 Checklist

- RLS on every tenant-scoped table — `USING (tenant_id = current_setting('app.tenant_id')::uuid)`
- Envelope encryption BYO-keys (§5)
- Hono rate-limit middleware (Redis token bucket per tenant + per IP)
- Zod validation every boundary — request, webhook, LLM tool output
- HTTPS-only, HSTS preload, CSP strict on Next.js
- Webhook HMAC verify (Razorpay signature, Stripe `Stripe-Signature`, Telegram secret token)
- Audit log table — config change, key access, billing event, admin action
- Dependency scan in CI (socket.dev / Snyk)
- Structured logger with redact list — secrets never logged
- No `eval`, no shell exec from user input
- BetterAuth MFA enforced for admin role
- DB connection per request sets `app.tenant_id` GUC inside transaction (RLS activation)
- Pre-launch pen-test before paid GA

---

## 10. Repo Layout

```
/apps/web          Next.js 15 (App Router, RSC)
/apps/api          Hono + Bun
/apps/worker       Inngest fns (cloud) | BullMQ tasks (OSS) — same code
/packages/core     ingestion adapters, agents, RAG  (Apache 2.0)
/packages/billing  Razorpay + Stripe                (Elastic v2)
/packages/sso      SAML/OIDC                        (Elastic v2)
/packages/db       Drizzle schema + migrations
/packages/auth     BetterAuth config
/packages/crypto   envelope encryption helpers
/packages/llm      LiteLLM client + Anthropic SDK wrapper
/deploy/compose    docker-compose.yml + .env.example
/deploy/railway    railway.json + service configs
/docs              user-facing setup docs
```

Edition gate: `EDITION=community|cloud` env. Community build skips `/packages/billing` + `/packages/sso` via tree-shake.

---

## 11. Decision Log

PRD §6.1 originally proposed a different stack; both docs have since been re-synced. Kept here for historical context.

| Original PRD draft | Final pick | Reason |
|---|---|---|
| FastAPI (Python) | Hono + Bun | Single language, faster cold start, lighter OSS |
| Celery + Redis (OSS) | BullMQ + Redis | TS-native, no Python in app code |
| Clerk (cloud) + Supabase Auth (OSS) | BetterAuth (both) | Unified codepath, self-hostable, no vendor lock |
| Supabase Realtime | Redis pub/sub + SSE | OSS parity, fewer deps, async channels primary anyway |
| Supabase DB | Railway Postgres / Neon Mumbai | Cheaper, branching, fits Railway primary host |
| Supabase Storage | Tigris / R2 / MinIO | Cheaper, decoupled, S3-compat |
| Fly.io `bom` | Railway | Simpler deploy, managed PG+Redis built-in |
| Telegram Phase 4 | Telegram Phase 1 | Primary async push channel |
| 5 OSS containers | 4 OSS containers | Next.js standalone inside `app` container |

---

## 12. Open Items

1. **`claude-agent-sdk-typescript` maturity** — Python variant more polished. If deep agent-loop / subagent / hooks needed, carve `/packages/core/agents` as Python sidecar before Phase 1. Re-evaluate at start of Phase 1.
2. **Railway Mumbai region GA** — verify at deploy time. Fall back to Singapore (~80–100ms IN) if not yet rolled out.
3. **Inngest dev server in OSS** — OSS-friendly but adds container. Keep BullMQ for OSS, Inngest for cloud (split worker impl behind `Job` interface).
4. **Postgres host: Railway-managed vs Neon Mumbai** — latency-test both from Railway Singapore/Mumbai. Pick whichever wins p99 for tenant queries.
5. **Vercel vs Railway for Next.js** — Railway can host Next.js too (one fewer vendor). Trade-off: lose Vercel edge cache. Decide at Phase 1.

---

## 13. Phase 1 Bootstrapping Order

1. Turborepo + Bun workspaces scaffold (`/apps`, `/packages`)
2. Drizzle schema + initial migration (tables from PRD §6.4)
3. BetterAuth wired with Drizzle adapter
4. Hono API hello-world + Zod validation middleware + RLS dep
5. `/packages/core/ingestion` — RSS adapter contract + 1 source (Moneycontrol)
6. `/packages/core/agents/filter` — Haiku via `@anthropic-ai/sdk` with prompt cache
7. BullMQ worker pulls `raw_item` events → filter → severity routing
8. Resend digest renderer + Telegram bot push
9. Next.js dashboard — feed view + config form
10. `docker-compose.yml` + `.env.example` + README quickstart
11. Railway services + env wiring + first cloud deploy
12. Ship v0.1 OSS release

---
