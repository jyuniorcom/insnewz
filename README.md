# InsNews

AI agent for Indian stock market news. OSS self-host (Apache 2.0) + paid cloud SaaS.

See:
- [`insnews_prd.md`](./insnews_prd.md) — product requirements
- [`tech-stack.md`](./tech-stack.md) — stack decisions
- [`PHASE_1_PLAN.md`](./PHASE_1_PLAN.md) — Phase 1 execution plan (Weeks 3–6)

## Status

Phase 0 scaffold (Weeks 1–2 per PRD §11). API + Web + Worker + DB + Auth wired. No ingestion or agents yet — Phase 1.

## Quickstart (OSS, dev)

```bash
bun install
cp .env.example .env
# fill MASTER_KEY (openssl rand -base64 32), BETTER_AUTH_SECRET, ANTHROPIC_API_KEY
# start Postgres + Redis locally (Homebrew or docker compose)
bun run db:migrate
bun run dev
curl http://localhost:8080/health
```

## Layout

```
apps/web         Next.js 15 dashboard
apps/api         Hono + Bun API
apps/worker      Job runner (BullMQ OSS / Inngest cloud)
packages/core    Job interface + ingestion adapters + agents
packages/db      Drizzle schema + migrations
packages/auth    BetterAuth config
packages/crypto  envelope encryption
packages/llm     Anthropic SDK wrapper + LiteLLM client
packages/billing Razorpay + Stripe (Elastic License v2)
packages/sso     SAML / OIDC (Elastic License v2)
deploy/compose   docker-compose.yml + env example
deploy/railway   Railway service configs
```

## Edition

`EDITION=community` (default) — BYO API keys mandatory, single-tenant friendly.
`EDITION=cloud` — managed keys via LiteLLM proxy, multi-tenant, billing modules enabled.
