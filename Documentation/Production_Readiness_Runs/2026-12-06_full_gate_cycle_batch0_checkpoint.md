# Full gate cycle — Batch 0 checkpoint (2026-12-06)

| | |
|---|---|
| Revision | `491577ba` |
| Environment | Approved **test** Supabase; apps via `E2E_SERVE=dev` |
| Apps | Platform 5173 · Simulator 5174 · Admin 5175 · Planner 5176 (started for this cycle) |
| PostgREST | **200** (schema cache recovered) |
| Auth health | **200** |
| Admin env | `E2E_ADMIN_USER` + password + TOTP set |
| Perf mode | `E2E_PERF_MODE=warn` |
| Crawl limits | Cleared (`E2E_CRAWL_ROLES` / `LIMIT` / `SKIP_RESET` unset) |

## Results

| Check | Outcome |
|---|---|
| `pnpm test:e2e:unit` | **19/19 pass** |
| Playwright browsers | Chromium + Firefox installed |
| Smoke provision (first attempt) | **Failed** — reset stalled on immutable QRA rows (`qra_runs` / `qra_run_task_stats` / `projects`) |
| Harness fix | `resetOrganisation` continues on `stalled` (same as incomplete timeout path) |
| SQL prepared | `SQL/v1679_e2e_reset_may_delete_qra_runs.sql` — service_role / DB owner may DELETE saved analyses during reset (owner must apply) |

## Next

Full dual-browser gate: `node e2e/run.mjs gate --skip-build`
