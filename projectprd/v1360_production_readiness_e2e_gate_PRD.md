# PRD v1360 — Production-readiness end-to-end gate (extends v1357)

**Status:** Draft for owner approval — decision interview complete (D1–D9, 2026-11-28).
**Builds on:** `projectprd/v1357_production_readiness_browser_gate_PRD.md` / `projectplan/v1357_…_plan.md` (another
session's uncommitted work, taken over under D1).
**Case studies:** `Documentation/Production_Readiness_Case_Studies/scenarios/PS-01` … `PS-05`.
**Plan:** `projectplan/v1360_production_readiness_e2e_gate_plan.md`.

---

## a) Problem statement

Project Nidus needs to know — without anyone clicking through it — whether the system is ready for production:
that save and update buttons work, field and form validation rules hold, user flows make sense end to end, pages are
fast enough, nothing crashes or logs errors, and every screen looks right in light and dark mode and on a phone.

v1357 started a Playwright suite but has never been run, and an audit (2026-11-28) found:
1. **Never executed** against a live app; its routes are guesses; no evidence exists.
2. **Soft assertions:** most steps run only "if the button exists", so missing buttons and failed approvals pass
   silently (e.g. the blank-justification check never asserts anything).
3. **Feature slices, not projects:** five single-feature checks; no study follows a project from initiation to
   closure, and nothing covers billing, levelling, risk analysis, the API / SSO, organisation data export / deletion
   or background jobs.
4. **Unrepeatable data:** relies on hand-prepared accounts and projects; no reset or clean-up.
5. **Thin non-functional checks:** stopwatch timings only — no page-load measures, no per-screen console / network
   error capture, no accessibility checks, no phone viewport.
6. **Coverage gaps:** no screen-by-screen crawl; Admin app excluded.
7. **Housekeeping:** its SQL file reuses number v1604; everything uncommitted.

## b) Solution

1. Take over v1357's harness (Playwright, saved sign-ins, evidence fixtures, runner, CI) and fix its gaps.
2. A **flagged E2E test organisation** with test users for every persona, created once by a provisioning script, and
   a **guarded reset** at the start of each run that clears only that organisation's data. Outbound email is
   suppressed for the test organisation.
3. **Five end-to-end project case studies** (PS-01…PS-05) written as documents and automated with strict assertions,
   moving through the app via the sidebar like a user.
4. A **screen crawler** that opens every sidebar page for five roles (and every Admin page), in light and dark mode on
   desktop plus a phone pass, recording a screenshot, console errors, failed requests, page-load measures and
   accessibility issues for each screen.
5. **Performance and accessibility measurement** on every screen and timed actions in every scenario.
6. An **evidence pack** per run and a committed **readiness report**.
7. A **fix loop:** I fix clear defects found by a run (with a regression test), re-run, and ask before decisions.

## c) User stories

1. As the owner, I run one command and the whole gate runs unattended, start to finish, and reports ready / not ready.
2. As the owner, every run starts from the same known data: the test organisation is reset first.
3. As the owner, the reset can never touch a real organisation (it refuses any organisation without the E2E flag).
4. As the owner, the test organisation sends no real emails.
5. As a reviewer, each scenario step has a named full-page screenshot, and each test has a video and a step-by-step
   trace (DOM, network, console).
6. As a reviewer, every sidebar page of every tested role has a screenshot in light and dark mode and at phone size.
7. As a reviewer, the readiness report lists every screen visited with its load time, errors and accessibility result.
8. As QA, every create / edit form in the scenarios is tried empty first: required-field messages show, nothing is
   saved and no success message appears.
9. As QA, invalid values (dates out of order, negative amounts, wrong formats, too-long text) are refused with a
   field message.
10. As QA, every successful save and update shows the success message with the record's reference and operation, and
    the record shows the change after reload.
11. As QA, every delete or destructive action asks for confirmation first, and Cancel changes nothing.
12. As QA, every record page has an Audit details tab; lists sort, number rows, search, switch Table / Card and export.
13. As QA, leaving a changed form asks before discarding.
14. As QA, approvals cannot be given without a justification, and records waiting for approval are read-only.
15. As QA, Platform and Simulator behave the same for the shared flows; Planner works for its subset.
16. As QA, any uncaught page error, console error, failed request (4xx / 5xx not expected by the step) or crash screen
    fails the step.
17. As QA, pages meet the performance limits (D7) and the accessibility rules (no serious or critical axe issue).
18. As QA, the gate runs in Chromium and Firefox (D6).
19. As the owner, the Admin app is crawled and its key flows (deletion approval / cancel, legal hold, background job
    Run now, data requests) are exercised (D5).
20. As the owner, failures found by a run are fixed and re-run until the gate passes, or reported with a reason when
    they need my decision (D9).
21. As the owner, each run leaves a dated readiness report in the repository.
22. As a developer, a short smoke subset runs on pull requests.

## d) Implementation decisions (owner, 2026-11-28)

| # | Decision |
|---|---|
| D1 | Take over v1357 (harness, evidence, runner, CI) and extend it; commit it with v1360. |
| D2 | Test data: a dedicated E2E-flagged test organisation and test users, created once; a guarded reset clears only that organisation's data at the start of every run; scenarios create their data through the UI. |
| D3 | Five end-to-end project case studies: PS-01 Example Freight Ltd warehouse system rollout (Core PM + ICT); PS-02 Example Bank core banking replacement (FIN + ICT composite); PS-03 Example Roads Authority interchange construction (CON); PS-04 Example Group annual portfolio selection (PMO / portfolio / programme); PS-05 organisation setup and integrations (Simulator and Planner included). |
| D4 | Screen crawler: every sidebar page for five roles — Account Owner / PMO Admin, Project Manager, Team Member, Simulator learner, Planner user — light and dark on desktop, plus a phone-size pass. Any console error, failed request, crash screen or serious accessibility issue fails. |
| D5 | Admin app included: crawler plus key flows; the test admin's two-factor code is generated from a secret held only in the test environment. |
| D6 | Chromium and Firefox for both scenarios and crawler. WebKit later. |
| D7 | Performance limits per screen: LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms; actions: sign-in ≤ 5 s, list ≤ 4 s, save ≤ 6 s, page change ≤ 3 s; no request over 5 s. First full run reports misses as warnings (baseline); after the owner confirms the limits, misses fail. **Confirmed by the owner 2026-12-06 as proposed; misses fail from then on (`E2E_PERF_MODE` defaults to `fail`).** |
| D8 | Environment: local production builds (built files served locally, not dev servers) against the current Supabase project, walled to the test organisation. CI against a staging project later. |
| D9 | Fixing: I fix test problems and clear product defects (crash, broken save / update, missing validation, console error, wrong route, theme / accessibility fault) with a regression test each, re-run and commit; I stop and ask before product decisions, SQL that changes data or security, or changes outside the failing feature. |
| D10 | Evidence: full pack in `test-results/prod-gate/<run>/` (not committed); a readiness report per run in `Documentation/Production_Readiness_Runs/` (committed). |

Technical decisions that follow:
- Playwright Test, `@axe-core/playwright` for accessibility, the browser's own performance APIs (largest contentful
  paint, layout shift, event timing) collected by a small script injected before each page loads — no extra service.
- Test users are created with the Supabase admin API by a provisioning script that needs the service-role key from the
  test environment (never committed). Their emails use the reserved `.example` domain (rule 77).
- The test organisation carries `accounts.is_e2e_test = TRUE`; reset and email suppression check that flag in the
  database (SECURITY DEFINER, service role only).
- The crawler reads each role's sidebar from the rendered app (the menu tables), so new pages are covered without
  editing tests.
- v1357's SQL is renumbered to the next free number; its feature-slice case studies are kept as a regression pack,
  marked superseded as the gate.

## e) Testing decisions

| Seam | Done when |
|---|---|
| Provisioning / reset | Script creates the organisation and users idempotently; reset refuses a non-flagged organisation (SQL test); reset + scenario run twice in a row give the same result. |
| Scenarios | PS-01…PS-05 pass in Chromium and Firefox with every documented step's screenshot present. |
| Crawler | Every sidebar page for the five roles + Admin visited in both themes and at phone size, zero errors. |
| Performance | Baseline recorded; after confirmation, no limit missed. |
| Accessibility | No serious or critical axe violation on any crawled page. |
| Evidence | Run folder has HTML report, videos, traces, screenshots, evidence index; readiness report committed. |
| Gate | One command (`pnpm test:e2e:gate`) runs everything unattended and exits 0 only when ready. |

## f) Out of scope

- Load / stress testing (many concurrent users) — separate later work.
- Pixel-by-pixel visual comparison against stored baselines.
- WebKit / Safari.
- Paynow live payments (test mode stays a manual owner check); real inbound email (email is suppressed).
- Industry packs other than FIN, ICT and CON in the scenarios (the crawler still visits their pages if granted).

## g) Further notes

- Running against the current Supabase project means the test organisation lives beside real data; every write path
  in the suite goes through the app as the test users (RLS applies), and only the reset / provisioning use the service
  role, both refusing anything not flagged.
- A full run is long (both browsers, five roles, two themes, phone pass): expect one to two hours locally.
- The gate proves readiness of the tested flows and screens; it does not replace the owner's business acceptance.
