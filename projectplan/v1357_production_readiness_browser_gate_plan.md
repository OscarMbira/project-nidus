# Plan v1357 — Production-readiness browser gate (Playwright)

**PRD:** `projectprd/v1357_production_readiness_browser_gate_PRD.md`  
**Case studies:** `Documentation/Production_Readiness_Case_Studies/`  
**Status:** Taken over by v1360 (2026-11-28). The audit in `projectplan/v1360_production_readiness_e2e_gate_plan.md` §1 found it was never run against a live app; v1360 hardens and completes it.  
**Date:** 2026-11-27  
**SQL to apply:** `SQL/v1612_tc_prod_readiness_case_study_paths.sql` (v1600 was already used by organisation data export)

---

## 1. Goal

Ship an unattended Playwright production-readiness gate for Platform + Simulator (+ Planner smoke), with Testing Centre adapter first, then Core CS-01…CS-05, then industry first wave (FIN, ICT, CON, composite FIN–ICT), then CI — matching locked decisions D1–D10.

---

## 2. Locked decisions (summary)

| ID | Choice |
|----|--------|
| D1 | Local first, then CI staging |
| D2 | Industry: FIN + ICT + CON + composite FIN–ICT |
| D3 | PRD + plan → approve → implement |
| D4/D8 | Slices: harness → **Testing Centre adapter** → CS-01…05 → industry → composite → CI |
| D5 | Budgets: auth≤5s, list≤4s, save≤6s, soft nav≤3s |
| D6 | Chromium + Firefox |
| D7 | Env secrets only; hand-prepared accounts; no seed SQL v1 |
| D9 | PR smoke; nightly/manual full gate |
| D10 | Planner smoke every full gate |

---

## 3. Target layout

```
e2e/
  playwright.config.js
  auth.setup.js
  fixtures/evidence.js
  fixtures/budgets.js
  helpers/forms.js
  helpers/theme.js
  helpers/evidenceIndex.js
  case-studies/
    CS-01-project-setup.spec.js
    CS-02-risk-lifecycle.spec.js
    CS-03-change-control.spec.js
    CS-04-schedule-task.spec.js
    CS-05-parity-performance-gate.spec.js
    industry/
      CS-IND-FIN.spec.js
      CS-IND-ICT.spec.js
      CS-IND-CON.spec.js
      CS-IND-COMPOSITE-FIN-ICT.spec.js
    smoke/
      pr-smoke.spec.js
      planner-smoke.spec.js
test-runner/
  runner.mjs                 # replace stub
  playwright-adapter.mjs
  result-parser.mjs
  evidence-uploader.mjs      # optional staging upload; local FS always
SQL/v1612_tc_prod_readiness_case_study_paths.sql   # tc_test_cases rows + paths
.github/workflows/prod-readiness-gate.yml
.github/workflows/e2e-pr-smoke.yml
```

Note: Prefer `e2e/` at repo root (matches approach doc). Testing Centre `playwright_spec_path` values use these paths. (v493 plan mentioned `tests/e2e/` — we standardise on `e2e/` and document the deviation.)

---

## 4. Todo slices (check off during implementation)

### Slice 0 — Harness
- [x] Add `@playwright/test` devDependency; root scripts `test:e2e`, `test:e2e:gate`, `test:e2e:smoke`
- [x] `e2e/playwright.config.js` — setup + platform chromium/firefox + gate + planner-chromium
- [x] Gate mode env `E2E_GATE_MODE=full|smoke` controlling screenshot/trace/video policy
- [x] Auth setup → `e2e/.auth/*.json` (gitignored)
- [x] Fixtures: `stepScreenshot`, console/`pageerror` collectors, budget helpers
- [x] `.gitignore` entries: `test-results/`, `playwright-report/`, `e2e/.auth/`
- [x] Runbook section in `Documentation/Production_Readiness_Case_Studies/00_Approach…` §9

### Slice 1 — Testing Centre adapter (D8)
- [x] Replace `test-runner/runner.mjs` stub with real orchestrator (path whitelist, timeout, secret masking)
- [x] `playwright-adapter.mjs` — spawn `pnpm exec playwright test <path>`, parse results
- [x] `result-parser.mjs` — map to a local JSON summary (+ vitest unit test)
- [x] `evidence-uploader.mjs` — copy artifacts to `test-results/prod-gate/<runId>/`
- [x] SQL `v1612_tc_prod_readiness_case_study_paths.sql` — upsert modules/cases/scripts/whitelist (public + sim)
- [x] Document: `node test-runner/runner.mjs --spec e2e/case-studies/CS-01-project-setup.spec.js`

### Slice 2 — CS-01 Project setup
- [x] Spec + helpers for login, validation, success modal, friendly URL, Audit, Back, theme
- [x] Spec ready for local/staging execution (credentials required)

### Slice 3 — CS-02 Risk lifecycle
- [x] Spec: validation, field help, create, audit; approver path when `E2E_APPROVER_*` set

### Slice 4 — CS-03 Change control
- [x] Spec: table/card, sort, export menu, CRUD validation/create

### Slice 5 — CS-04 Schedule task
- [x] Spec: routed form, RegionalDateInput (no native date), unsaved guard, save/Audit

### Slice 6 — CS-05 Parity + performance + evidence index
- [x] Platform + Simulator parity slice
- [x] Hard budgets (D5)
- [x] `EVIDENCE_INDEX.md` writer
- [x] Planner smoke via `planner-smoke.spec.js` (D10)

### Slice 7 — Industry FIN / ICT / CON
- [x] Three specs; skip with clear reason if `E2E_*_PROJECT_HOME` unset

### Slice 8 — Composite FIN–ICT
- [x] Spec: single Testing/Environments heuristic; theme

### Slice 9 — CI
- [x] `e2e-pr-smoke.yml` — Chromium smoke / list if secrets missing
- [x] `prod-readiness-gate.yml` — nightly + `workflow_dispatch`; Chromium+Firefox; artifacts
- [x] Base URLs from vars: `E2E_PLATFORM_URL`, `E2E_SIMULATOR_URL`, `E2E_PLANNER_URL`

---

## 5. Env vars (operators must provide)

| Variable | Use |
|----------|-----|
| `E2E_PLATFORM_URL` | Platform base URL |
| `E2E_SIMULATOR_URL` | Simulator base URL |
| `E2E_PLANNER_URL` | Planner base URL |
| `E2E_PLATFORM_USER` / `E2E_PLATFORM_PASSWORD` | PM (or Account Owner) |
| `E2E_SIM_USER` / `E2E_SIM_PASSWORD` | Simulator user |
| `E2E_APPROVER_USER` / `E2E_APPROVER_PASSWORD` | Approver for CS-02 |
| `E2E_PLANNER_USER` / `E2E_PLANNER_PASSWORD` | Planner smoke (may equal platform) |
| `E2E_GATE_MODE` | `full` \| `smoke` |
| Optional | Supabase service role for evidence bucket upload |

Hand-prepared accounts must already have access to projects covering Core + FIN/ICT/CON/composite tags as needed (D7).

---

## 6. Safety

- Never point default config at production.
- Fail fast if URL host looks like production (allowlist staging/localhost patterns — configure in plan review).
- Mask passwords in runner logs.
- Path whitelist: only `e2e/` specs executable via Testing Centre runner.

---

## 7. Validation / retest

| Check | Command / action |
|-------|------------------|
| List tests | `pnpm exec playwright test --list` |
| Local smoke | `E2E_GATE_MODE=smoke pnpm test:e2e:smoke` |
| Local CS-01 | `pnpm exec playwright test e2e/case-studies/CS-01-project-setup.spec.js` |
| Runner | `node test-runner/runner.mjs --spec e2e/case-studies/CS-01-project-setup.spec.js` |
| Full gate | `E2E_GATE_MODE=full pnpm test:e2e:gate` |
| SQL | Apply `v1612_tc_prod_readiness_case_study_paths.sql` on staging; confirm `tc_test_cases` paths |

---

## 8. Risks

| Risk | Mitigation |
|------|------------|
| Hand-prepared data drifts | Specs assert preconditions; skip+fail gate if critical project missing |
| Module Federation remotes down locally | Document required `dev:all` / module ports; fail with clear error |
| Testing Centre tables not applied on env | Slice 1 SQL is additive; runner still works filesystem-only if DB seed skipped |
| Flaky timing | Playwright auto-wait; budgets only in CS-05; retries=1 on CI |

---

## 9. Out of scope (this plan)

- Admin E2E; remaining industry packs; E2E seed SQL; WebKit; k6; pixel diffs; full Testing Centre UI rebuild beyond adapter + path seed.

---

## 10. Approval

- [x] Owner directed full implementation (2026-11-27).
- [x] Implementation completed for Slices 0–9.

---

## 11. Review / results

### Delivered
- `e2e/` harness (config, auth setups, fixtures, helpers, Core CS-01…05, industry four, PR + Planner smoke, `run.mjs`, `.env.example`)
- `test-runner/` real runner + playwright-adapter + result-parser + evidence-uploader + unit test
- `SQL/v1612_tc_prod_readiness_case_study_paths.sql` (owner to execute)
- `.github/workflows/e2e-pr-smoke.yml`, `prod-readiness-gate.yml`
- Root scripts: `test:e2e`, `test:e2e:smoke`, `test:e2e:gate`, `test:e2e:list`, `test:runner`
- Docs: approach §9 how-to-run

### Validation performed in this session
- Source tree and SQL authored end-to-end per plan.
- Live browser gate against staging/local **not** executed here (needs your apps + secrets). After SQL + env: `pnpm exec playwright install chromium firefox` then `pnpm test:e2e:list` / `pnpm test:e2e:smoke`.
- Parser unit test: `pnpm test:runner:unit` (pass)
- `pnpm test:e2e:list` — 25 tests across 15 files (pass)
- `node test-runner/runner.mjs --list` — 11 automation keys (pass)

### Remaining operator steps
1. Run `SQL/v1612_tc_prod_readiness_case_study_paths.sql`.
2. Configure E2E env / GitHub secrets & vars.
3. Install Playwright browsers once.
4. Run smoke then full gate; tune path overrides (`E2E_RISK_*`, industry homes) to match your menu routes.
