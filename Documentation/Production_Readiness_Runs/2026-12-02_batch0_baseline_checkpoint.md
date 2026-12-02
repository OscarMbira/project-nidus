# Batch 0 — Baseline checkpoint (2026-12-02)

**Verdict so far:** Baseline suites usable; smoke **PASSED** after harness fixes. Continue to PS-01.

| | |
|---|---|
| Revision | `3debe707` (master; **57** dirty paths preserved — owner WIP not reverted) |
| Environment | Approved test Supabase (`e2e/.env.local`); apps served as **production builds** via `e2e/serve-builds.mjs --skip-build` with `E2E_SERVE=dev` |
| Apps | Platform 5173 · Simulator 5174 · Planner 5176 · Admin 5175 (credentials present) |

## Commands and outcomes

| Check | Result | Notes |
|---|---|---|
| `pnpm test:e2e:unit` | **14/14 passed** | Harness helpers + report writer |
| `check-field-help.mjs` | Warn | 2 Migration Centre files exceed raw-label baseline (not enforced) |
| `check-native-date-inputs.mjs` | Pass | |
| `check-background-jobs.mjs` | Pass | |
| `check-tenant-rls.mjs` | Pass | |
| `check-bundle-secrets.mjs --source` | Pass | Also passed after build |
| unreachable platform/simulator/planner | Pass | Simulator 24 allow-listed only |
| `pnpm test:e2e:smoke` (first) | Fail | Playwright “No tests found” (Windows path / project filter) |
| smoke after fixes + browsers install | **3/3 passed** | provision + auth + PR smoke |

## Defects found / fixed in Batch 0

| ID | Sev | Issue | Disposition |
|---|---|---|---|
| B0-1 | P1 | `e2e/run.mjs` smoke selected `setup-platform` + smoke file → no tests for that project | Fixed: only `--project=platform-chromium` |
| B0-2 | P1 | Smoke file path used Windows `\`; Playwright treats args as regex (`\s` = whitespace) | Fixed: forward-slash path `e2e/smoke/pr-smoke.spec.js` |
| B0-3 | P2 | `testMatch` used `/` only; Windows paths need `[\/\\]` | Fixed in `playwright.config.js`; also added `scenarios-chromium` / `scenarios-firefox` projects for PS-01…05 |
| B0-4 | P2 | Playwright browsers missing in this agent environment | Installed chromium + firefox (build v1148 / v1466) |
| B0-5 | P2 | Playwright `webServer` did not bring up preview (connection refused on 5173) | Workaround: start `serve-builds.mjs --skip-build` and set `E2E_SERVE=dev` (still production `dist/`) |

## Provision

- Organisation **Example Consulting Ltd** flagged; reset OK; baseline project recreated.
- Learner workspace **Example Learning Ltd** flagged.
- Personas ready: owner, pmo, pm, sponsor, member, finance, portfolio, learner, planner.

## Coverage matrix (Batch 0)

| Prompt area | Status |
|---|---|
| §1 Discover / baseline | **Done** |
| §2–§9 | Pending subsequent batches |
