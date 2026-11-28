# PRD v1357 — Production-readiness browser gate (Playwright)

**Status:** Taken over by v1360 (2026-11-28); SQL renumbered to v1612.  
**Date:** 2026-11-27  
**Case studies:** `Documentation/Production_Readiness_Case_Studies/` (Core CS-01…CS-05 + industry first wave)  
**Related:** Testing Centre foundation (`SQL/v493_*`, `test-runner/runner.mjs` stub), CLAUDE.md rules 16/34/52/53/65/73/75/76/78/79

---

## a) Problem statement

Project Nidus has no unattended browser gate that can confirm the Platform (and Simulator) are safe to deploy. Unit/component Vitest coverage and the planned Testing Centre schema exist, but:

- There is no working Playwright suite under `e2e/`.
- `test-runner/runner.mjs` is a stub; adapters were never wired.
- Release confidence today depends on manual clicking; that does not scale across Core PM plus industry packs (FIN, ICT, CON, …).
- Screenshots alone (or Cursor interactive browser sessions) cannot prove save/validation/approval/parity/performance.

We need a repeatable, zero-intervention **production-readiness gate** driven by documented case studies, with hard assertions plus a full evidence pack (step screenshots, traces, videos, console/network logs, evidence index).

---

## b) Solution

1. Add **Playwright Test** at the monorepo root (`e2e/`), with Platform and Simulator projects, auth `storageState`, shared fixtures for evidence and budgets.
2. Automate **Core** case studies CS-01…CS-05 and **first-wave industry** case studies CS-IND-FIN, CS-IND-ICT, CS-IND-CON, CS-IND-COMPOSITE-FIN-ICT.
3. Run **locally first** to prove the harness, then **CI staging** as the real deploy gate (owner D1).
4. Emit `test-results/prod-gate/<runId>/EVIDENCE_INDEX.md` plus HTML report artifacts.
5. **Before** case-study specs (D8): seed `tc_test_cases.playwright_spec_path` and extend `test-runner` with a real Playwright adapter so runs can be invoked/recorded via the Testing Centre path.

---

## c) User stories

1. As a release captain, I can run one command locally and get pass/fail for the Core gate without touching the mouse.
2. As a release captain, I can run the same suite in CI against staging with secrets and download an evidence pack.
3. As a PM-test persona, the suite logs in once and reuses session state for subsequent specs.
4. As a reviewer, every named case-study step has a full-page screenshot on a gate run.
5. As a reviewer, failed runs keep trace.zip and video so I can see DOM, network, and console without re-running.
6. As a reviewer, any uncaught `pageerror` fails the gate even if soft UI checks passed.
7. As a QA lead, empty required fields on create forms block save and never show the success modal.
8. As a QA lead, successful create/update shows the shared success confirmation modal with display id and operation.
9. As a QA lead, risk authorisation cannot approve with empty justification; unauthorised records are read-only.
10. As a QA lead, schedule tasks use routed pages (not modals) and RegionalDateInput (not native date inputs).
11. As a QA lead, dirty schedule forms trigger the unsaved-changes guard.
12. As a QA lead, change/risk lists default to Table-List with `#` row numbers and a Card toggle.
13. As a release captain, CS-05 fails the deploy if Platform↔Simulator parity slice fails or performance budgets are exceeded.
14. As a banking PM-test persona, a FIN-only project shows consolidated FIN placements without a separate industry sidebar block.
15. As an ICT PM-test persona, Requirements / Environments / Defects / Readiness paths work with validation and success modal.
16. As a construction PM-test persona, Sites / Packages / RFIs / HSE-on-shared-Risk / Handover paths are exercisable.
17. As a transformation PM-test persona, a FIN+ICT composite project has single Testing and Environments entries and safe industry switch-off.
18. As a developer, PR CI can run a lighter subset (auth + one validation) without the full evidence pack.
19. As PMO, industry packs beyond FIN/ICT/CON are out of the first wave but the framework accepts new `CS-IND-*` specs later.
20. As compliance, evidence never targets production Supabase; only staging/local test tenants.

---

## d) Implementation decisions

### Locked (owner)

| ID | Decision | Choice |
|----|----------|--------|
| D1 | Where the gate runs | **C** — local first, then CI staging as deploy gate |
| D2 | Industry first wave | **A** — FIN + ICT + CON + composite FIN–ICT |
| D3 | Process | **A** — PRD + plan → owner approve → implement |
| D4 | Delivery slices | **A** — Tracer bullets (order amended by D8): (0) harness+auth+evidence helpers → (1) Testing Centre adapter + `tc_test_cases` paths → (2) CS-01 → (3) CS-02 → (4) CS-03 → (5) CS-04 → (6) CS-05 → (7) industry FIN/ICT/CON → (8) composite → (9) CI workflow |
| D5 | Performance budgets | **A** — Auth≤5s, list≤4s, save≤6s, soft nav≤3s on staging; tunable in `e2e/fixtures/budgets.js` |
| D6 | Browsers | **B** — Chromium + Firefox for gate v1; WebKit later |
| D7 | Test users / data | **A** — Env secrets only (`E2E_PLATFORM_*`, `E2E_SIM_*`, `E2E_APPROVER_*`) against hand-prepared accounts; no seed SQL in v1 |
| D8 | Testing Centre wiring | **C** — Build Testing Centre Playwright adapter (and seed `playwright_spec_path`) **before** case-study specs |
| D9 | PR vs gate CI | **A** — PR: smoke (login + one validation). Nightly/`workflow_dispatch`: full Core + industry first wave with full evidence |
| D10 | Planner | **B** — Always include a Planner smoke in every full gate run |

---

## e) Testing decisions

| Seam | What “done” means |
|------|-------------------|
| Harness | `pnpm exec playwright test --list` shows Core + industry specs; auth setup writes storageState |
| CS-01…05 | Specs map 1:1 to markdown case studies; step screenshots named as documented |
| Industry | Four industry specs green against seeded FIN/ICT/CON/composite projects on staging |
| Evidence | Gate run produces `EVIDENCE_INDEX.md` + HTML report |
| CI | Workflow uploads artifacts; job fails on any hard assertion or budget miss |
| Planner smoke | Every full gate opens Planner shell + schedule/tasks entry + RegionalDateInput check (D10) |
| Non-goals in v1 | Pixel visual regression baselines; k6 load tests; Admin 2FA; all 11 industry packs; E2E seed SQL (D7) |

Prefer failing Playwright specs first (red), then helpers/pages (green), per App_Guide TDD / tracer bullets.

---

## f) Out of scope

- Admin app browser gate (separate repo).
- Remaining industry packs (HLT, GOV, TEL, ENR, MFG, EDU, NGO, RET) — framework-ready only.
- Replacing Vitest unit tests.
- Production database writes.
- Full binary validation of Excel/Word/PPT exports (menu presence only in CS-03).
- Deep QRA / resource levelling / payment engines.

---

## g) Further notes

- Case study markdown is the behavioural source of truth; specs must not silently drop steps without updating the markdown.
- Rule 78: Simulator paths must be live Practice/Sim routes — never unreachable Platform copies.
- Rule 77: all seed/example data fictional (`Example … Ltd`, `@company.example`).
- Align naming with Testing Centre `playwright_spec_path` in Slice 1 so `tc_test_cases` points at the same files the gate runs.

---

## Approval

- [x] Owner locked D1–D10 (2026-11-27).
- [x] Owner approved implementation (full plan completion request).
- [x] Implementation complete — operator applies `SQL/v1612_tc_prod_readiness_case_study_paths.sql`.
