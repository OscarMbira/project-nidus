# Production-readiness gate (v1360) — operator guide

## What it is

Playwright gate that provisions a flagged test organisation, crawls role sidebars, runs case studies (CS-*) and project scenarios (PS-01…PS-05), checks tenant isolation, and writes a readiness report under `Documentation/Production_Readiness_Runs/`.

## Prerequisites

1. Copy `e2e/.env.example` → `e2e/.env.local` (never commit). Need `E2E_SUPABASE_URL`, `E2E_SUPABASE_SERVICE_ROLE_KEY`, and optional Admin `E2E_ADMIN_*` + `E2E_ADMIN_TOTP_SECRET`.
2. SQL for the e2e test organisation (`SQL/v1613*`, `v1614*`) applied on the **test** project.
3. `pnpm exec playwright install chromium firefox`
4. Prefer production builds: `node e2e/serve-builds.mjs --skip-build` then `E2E_SERVE=dev` (Playwright’s built-in `webServer` may fail if ports are busy). Or let `pnpm test:e2e:gate` build and serve.

## Commands

```bash
pnpm test:e2e:unit
pnpm test:e2e:smoke
pnpm test:e2e:gate          # full gate
node e2e/run.mjs -- --skip-build --project=scenarios-chromium e2e/scenarios/
E2E_CRAWL_ROLES=pm,member E2E_CRAWL_LIMIT=20 node e2e/run.mjs -- --project=crawl-chromium
```

## Projects (see `e2e/playwright.config.js`)

| Project | Purpose |
|---|---|
| setup-provision | Flagged org, personas, reset |
| scenarios-chromium / firefox | PS-01…05 + Option B |
| crawl-* | Sidebar crawler (+ admin-crawl) |
| tenant-isolation | Cross-tenant API probe |
| platform-* | CS-01…04 + smoke |

## Reports

Full gate runs write `Documentation/Production_Readiness_Runs/<date>_<runId>.md`. Evidence packs live under `test-results/prod-gate/` (gitignored).

## Safety

- Only flagged `is_e2e_test` organisations are reset.
- Outbound email is suppressed for flagged orgs.
- Never commit `e2e/.env.local` or `e2e/.auth/*`.
