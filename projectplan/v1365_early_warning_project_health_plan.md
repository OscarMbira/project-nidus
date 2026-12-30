# v1365 — Early-warning project health (module 1, `early_warning`) — Implementation plan

Status: **Approved 2026-12-30; all ten slices built; gate EW-01 passed in all three browsers.** All SQL run successfully by the owner 2026-12-30 (§6 order, v1693 checks passed; gate fix v1695 run). §4 placement and §5 exemptions approved as proposed.
PRD: `projectprd/v1365_early_warning_project_health_PRD.md` (E1–E12) · Programme: `projectplan/v1363_differentiator_modules_programme_plan.md` · Step 0: `Documentation/Module_Access_Foundation_Guide.md`

## 1. Approach

- **Vertical slices (rule 17.2).** Each slice runs end to end through SQL, RPC, service, page and tests. Slice 1 is the tracer bullet: one signal, one project, on screen, in all three apps.
- **Tests first (D5).** Each slice starts with failing tests: pure rule tests, rolled-back SQL tests, then UI tests.
- **Parity in every slice (rule 34.1).** Platform (`public`) and Simulator (`sim`, practice projects) ship together. Planner (`public` through `platformDb`, schedule + activity signals only) is in the same slice whenever the slice touches the schedule.
- **Switched off (D6).** Every RPC starts with `module_available('early_warning', <app>)` (Simulator: `sim.module_available`). Every menu row has `module_code = 'early_warning'`. Pages use `useModuleAccess('early_warning')`. Testing uses an early-access organisation (Admin › System › Modules).
- **One engine.** The signal rules live in SQL (`public.early_warning_*` functions, mirrored or wrapped for `sim`), so the nightly job, "Check now" and the tests use the same code. The client only renders results. Pure JS helpers handle labels, levels and the badge, with unit tests.
- **SQL numbering (rule 18.0).** Each file takes the next free number, checked with `ls SQL` immediately before it is created. Admin files take Admin's next free number.

## 2. Data model (Slice 1 creates it; later slices only add rows / columns)

Platform `public`, mirrored in `sim` (practice project ids). RLS on, tenant-scoped set helpers (rule 81). Clients get **no direct table grants**; everything goes through SECURITY DEFINER RPCs that check project access and the module.

| Table | Purpose |
|---|---|
| `early_warning_signals` (public only, system catalogue) | `signal_code` PK, group (schedule / risk / cost / activity), label, apps, `needs` (baseline / EVM / risks / milestones), default watch and at-risk values (E12), reason and next-step text templates, Simulator learning tip (E9), sort order. Read through RPCs. |
| `early_warning_thresholds` (public + sim) | Override layers (E4): `scope` organisation / project, `account_id`, `project_id`, `signal_code`, `is_enabled`, `watch_value`, `at_risk_value`, `updated_by`, timestamps. System defaults stay on the catalogue (Admin edits them). The most specific layer wins. |
| `early_warning_measurements` (public + sim) | One row per project × signal × day: `measured_on`, `value`, `detail` jsonb, `result` (on_track / watch / at_risk / not_measured). UNIQUE (project, signal, day) makes runs idempotent (rule 80). |
| `early_warning_warnings` (public + sim) | Open and closed warnings: `display_id` (Admin ID generation, rules 16.1 / 16.2, e.g. `EW-0001`), project, signal, level, reason, next step, `opened_on`, `closed_on`, `notified_at`, `acknowledged_at`, `acknowledged_by`, `acknowledgement_note`. |
| `early_warning_project_status` (public + sim) | One row per project: current level, `level_changed_at`, `last_checked_at`, "Check now" count for the day (limit 5, E12). Feeds the badge, the project list and the PMO page cheaply (rule 66). |

Also needed: `database_tables` rows, an Admin `id_generation_rules` seed for both warnings tables, the display-ID trigger, a re-run of `SQL/v1251_planner_table_wall.sql` with the Planner allow-list regenerated, and `retention_targets` rows for measurements and closed warnings (2 years, E11).

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: "Overdue milestones" end to end (Platform + Simulator + Planner)

- [x] Tests first:
  - SQL tests (rolled back):
    - no milestone → not measured;
    - 1 overdue → Watch;
    - 2 overdue → At risk;
    - running twice on the same day adds no second measurement or warning;
    - a recovered signal closes the warning;
    - module off → RPC refuses;
    - another organisation's user reads nothing.
  - Unit tests for the JS level and label helpers.
- [x] SQL (monorepo): the five tables (public + sim) with RLS and registry, the signal catalogue with all twelve rows (only this signal is active until its slice), `early_warning_check_project(p_project_id)` ("Check now", limit 5 per day), `early_warning_project_summary(p_project_id)`. Simulator wrappers on `sim` tables.
- [x] Admin SQL: ID generation rules for `public.early_warning_warnings` and `sim.early_warning_warnings`.
- [x] Shared service `packages/shared/src/services/earlyWarningService.js` (app-aware via `useAppConfig`) and its tests.
- [x] Project page "Early Warning" (routed page, rule 65): level, warnings table (rules 40 / 41 / 44, default Table-List), "Check now", "Not measured" hints, back button (rule 73), light / dark (rule 28.1), regional dates (rules 68 / 79).
- [x] Menu catalogue rows `plat_` / `sim_` / `pln_` with `module_code = 'early_warning'`, grants, placements (rule 75: PM placement; proposed section in §4 below), Planner allow-list row.
- [x] Taxonomy and placement documents updated (rules 70 / 75).

### Slice 2 — Remaining schedule signals and trends

- [x] Tests first for each rule and its trend case.
- [x] Signals:
  - critical-path float (≤ 10 / ≤ 3 working days, or a fall of ≥ 5 days in 14 days);
  - slippage against baseline (5 % / 15 %, or the project finish past its baseline);
  - milestones due with work not started (14 / 7 days);
  - "No baseline" Watch hint (E10).
- [x] Trend charts per signal on the project page (last 8 weeks of measurements), theme-aware.
- [x] Planner: all schedule signals live.

### Slice 3 — Risk signals (Platform + Simulator)

- [x] Confirm the column names on `public.risks` / `sim.practice_risks` (review / response date, score, high rating).
- [x] Tests first; signals:
  - high risks past their review or response date (1 / 3);
  - rising exposure (+20 % / +50 % in 30 days);
  - new high risks (3 / 5 in 14 days).

### Slice 4 — Cost signals (Platform + Simulator)

- [x] Tests first; signals from `project_evm_snapshots` (public + sim):
  - CPI and SPI (< 0.95 / < 0.85, or falling over 3 periods);
  - forecast cost at completion EAC = BAC ÷ CPI against budget (+5 % / +10 %).
- [x] Projects without EVM data show "Not measured" only.

### Slice 5 — Activity signal (Platform + Simulator + Planner)

- [x] Confirm the activity sources (task updates, status reports, issues; Planner: tasks only).
- [x] Tests first; "project gone quiet" (14 / 28 days).

### Slice 6 — Thresholds in three layers (E4)

- [x] Tests first: the most specific layer wins; a signal switched off is skipped; only the right roles can change each layer.
- [x] Project Thresholds tab (PM): edit watch / at-risk values and switch signals on or off. Unsaved-changes guard (rule 52), field help on every input (rule 76), success modal (rule 16).
- [x] Organisation thresholds page for PMO admin / account owner (Platform + Simulator), with menu catalogue and placement.
- [x] Admin: System › Early Warning Defaults. Admin SQL RPCs edit the catalogue defaults (reason required, audited), Admin field help (Admin rule 23), and a narrow-exception entry in both CLAUDE.md files.

### Slice 7 — Nightly run and notifications (E5, E8)

- [x] Tests first:
  - the job checks only active projects of organisations with the module, in organisation time;
  - closed / on-hold / archived projects are skipped;
  - one notification per worsening level or new At-risk warning, never repeated;
  - an acknowledged warning does not notify.
- [x] Register the job `early_warning.nightly` (rule 80, `sql`, time basis `organisation`), with idempotent period keys.
- [x] PM in-app notification through the existing `notifications` table. Email follows notification preferences.
- [x] PMO / programme / portfolio digest. The existing digest jobs are reused if they fit (checked in this slice); otherwise a registered `early_warning.pmo_digest` job.
- [x] `node scripts/check-background-jobs.mjs` passes.

### Slice 8 — PMO overview and badge (E6)

- [x] Tests first: the overview lists only the reader's organisation's projects; counts filter the list (rule 64); the badge shows each level.
- [x] PMO / portfolio / programme "Early Warning" overview page:
  - clickable count cards (`DashboardStatCard`, rule 64);
  - table / card views with row numbers (rules 40–44);
  - exports in all formats (rule 38);
  - menu catalogue and placement for the PMO, programme and portfolio placements.
- [x] Level badge on the project dashboard and the projects list (Platform + Simulator), read from `early_warning_project_status` in one query (rule 66). Platform: Projects list (grid + table) and the Project Manager dashboard header. Simulator: Practice Projects list (grid + table). **Gap:** the Simulator PM dashboard (`SimulatorPMDashboard`) has no current-project context, so it shows no badge; noted, not forced (rule 34.1 / 64 pattern).

### Slice 9 — Acknowledge, Audit, Explain, learning tips (E3, E7, E9)

- [x] Tests first: acknowledging requires a note; an acknowledged warning still counts toward the level; the Audit tab shows identity, classification and history.
- [x] Warning detail page (routed, display ID in the URL, rule 16.1) with an Audit details tab (rule 63.1), acknowledgement with a required note, and a record export (rule 38.1).
- [x] "Explain" button: AI summary through the existing AI path (v1272), using the organisation's AI credits. Hidden when AI is off or the credits are used up.
- [x] Simulator: a "What a PM would do" tip on each warning, from the catalogue.

### Slice 10 — Housekeeping, end-to-end test, documentation, review

- [x] Retention targets: measurements and closed warnings, 2 years, Admin-adjustable (E11).
- [x] Tenant probe: add the new tables to the `e2e/tools/tenant-probe.mjs` list. `node scripts/check-tenant-rls.mjs` passes.
- [x] New gate test `e2e/scenarios/EW-01-early-warning.spec.js` (D5) — in the three `scenarios-*` browser projects; **passed in Chromium, Firefox and Edge on production builds 2026-12-30** (after the fixes in §7). It checks:
  - an early-access organisation turns on the module;
  - a slipped baselined task leads to "Check now";
  - the project shows At risk;
  - the PM acknowledges the warning;
  - the PMO page lists the project.
- [x] `node scripts/check-field-help.mjs`, `check-native-date-inputs`, `find-unreachable-app-files` (rule 78), `check-shared-drift --enforce`, and lint on changed files.
- [x] Guide `Documentation/Early_Warning_Guide_v1365.md`. Update the v1363 programme tracking row.
- [x] Review against `REVIEW.md`. Add the review section below.

## 4. Menus and placement (proposed — for owner approval)

| Item | App(s) | Proposed placement (rule 75) |
|---|---|---|
| Early Warning (project) | Platform, Simulator, Planner | §6 Risks, Changes & Governance, for `pm`, `team` and the governance profiles. Planner: its own `pln_` menu. |
| Early Warning overview | Platform, Simulator | Oversight §6 for `pmo_oversight`, plus the `programme` and `portfolio` placements |
| Early Warning thresholds (organisation) | Platform, Simulator | Organisation zone, next to the other organisation settings (PMO admin / account owner) |
| Badge | — | Project dashboard and projects list (no menu item) |

## 5. Rule exemptions to confirm

- **Rule 37 (hold / draft):** the thresholds form saves small numeric settings straight away. A draft queue adds nothing here; proposed: not applicable.
- **Rule 26 (bulk upload):** warnings and measurements are produced by the system, not imported; proposed: not applicable.

## 6. Run order

All slices share one set of files (the engine is one SQL module for both schemas). Run in this order:

| # | Repo | File | What it does |
|---|---|---|---|
| 1 | Monorepo | `SQL/v1689_early_warning_foundation.sql` | `module_available_for` / `module_plan_keys_for` (server side), signal catalogue (12 rows), public + sim thresholds / measurements / warnings / project status tables with RLS and no client grants, display-ID triggers, retention targets (2 years), registry rows |
| 2 | Monorepo | `SQL/v1690_early_warning_engine.sql` | Signal rules, `ew_evaluate`, PM notifications, PMO digest, `run_early_warning_nightly`, job `early_warning.nightly` (02:00 organisation time) |
| 3 | Monorepo | `SQL/v1691_early_warning_client_functions.sql` | The nine `early_warning_*` client functions in `public` and `sim` |
| 4 | Monorepo | `SQL/v1692_early_warning_menus.sql` | Menus (Platform, Simulator, Planner), grants, placements, Planner allow-list row |
| 5 | Monorepo | `SQL/v1694_early_warning_field_help.sql` | Field help + Simulator aliases |
| 6 | Monorepo | `SQL/v1251_planner_table_wall.sql` | Re-run (rule: new public tables). Early Warning adds no Planner-readable table; the allow-list content is unchanged |
| 7 | Admin | `SQL/v282_early_warning_id_generation_seed.sql` | ID rules EW (public) / SEW (sim) |
| 8 | Admin | `SQL/v283_early_warning_defaults_admin.sql` | Permissions `system.early_warning.view` / `.edit`, the two Admin RPCs, nav node, Admin field help |
| 9 | Monorepo | `SQL/v1693_early_warning_tests.sql` | Checks W1–W19; rolls back |

Then: Admin › System › Modules › Early Warning → include it in a plan or give the test organisation early access, and run the gate test EW-01 in all three browsers.

## 7. Review (2026-12-30, before the SQL run)

**Built**
- SQL: v1689–v1694 (monorepo), v282–v283 (Admin). One dynamic-SQL engine serves `public` and `sim`; "Check now" and the nightly job call the same `ew_evaluate`.
- Shared: `packages/shared/src/services/earlyWarningService.js` (pure helpers + calls), `hooks/useEarlyWarningLevels.js` (one call per list), `packages/ui/src/EarlyWarningBadge.jsx`.
- Screens (`packages/planning/src/screens/hub/earlyWarning/`): project page (Warnings · Signals & trends · Thresholds, Check now, Explain), warning detail (display ID URL, Details | Audit details, acknowledge, record export), PMO overview (clickable count cards, `?level=`), organisation thresholds. Routes: `PlanningHubRoutes` (Platform PM + PMO, Planner) and explicit Simulator routes.
- Badge: Platform Projects list + PM dashboard; Simulator Practice Projects list.
- Admin: System › Early Warning Defaults (list + routed edit page with Audit tab, reason required), services + tests, nav entry; narrow-exception entries in both CLAUDE.md files.
- Docs: taxonomy §29, placement proposal (§3 row, §6.1 PM menu, §6.8 PMO menu), `Documentation/Early_Warning_Guide_v1365.md`.

**Checks run**
- Unit tests: earlyWarningService 17/17; EarlyWarningOverviewPage 3/3; EarlyWarningBadge 3/3; Simulator PracticeProjects 2/2 (badge hook mocked); Admin earlyWarningAdminServices 7/7.
- `check-tenant-rls` OK (after making the RLS statements explicit in v1689), `check-background-jobs` OK, `check-native-date-inputs` OK, `check-shared-drift --enforce` OK, `find-unreachable-app-files` OK for Platform / Simulator / Planner, `check-field-help` 0 keys without help (the remaining raw-label warnings are in the migration centre, not this module), Admin field-help check 0 keys without help.
- Lint: no errors in the new files. Projects.jsx / PracticeProjects.jsx keep their earlier `set-state-in-effect` errors (lines not touched by this change).

**SQL run and gate (2026-12-30)**
- Owner ran all SQL in §6 successfully (v1693 checks passed), after fixing `DO $` → `DO $$` in v1689 (an edit script had dropped a `$`).
- Tenant probe: **passed** — no table readable by the outsider; the eight new tables refuse every signed-in role (no client grants, by design).
- Gate EW-01 (Chromium, against the running dev servers) found three faults, all fixed:
  1. **Simulator would not load at all**: `routeCommon.jsx` did not pass the four lazy early-warning pages through, so `simulatorRoutes.jsx`'s import failed and the app stayed blank. Fixed (added to both lists in `routeCommon.jsx`). The unit tests and file checks did not catch this; a Simulator build or page load does.
  2. The spec's two database-only steps ran the page checks on a blank page; they now skip the page scan and screenshot.
  3. **Invited members saw every add-on module as off**: `auth_user_current_account_id()` (v1247) returned nothing for a member who neither owns the organisation nor has switched organisation, so `module_access_for_me` / `module_available` (Step 0) and the PMO overview found no organisation. Fix: **`SQL/v1695_current_account_member_fallback.sql`** adds a third fallback, the earliest organisation they belong to (same as v1654 uses). Owners and switched users get the same answer as before. **Owner ran v1695 2026-12-30.**
- Further test-only fixes while getting Firefox and Edge to pass (no app change):
  4. The test milestone was 10 days overdue, which is Watch by the agreed rule (E12: At risk = 2+ milestones or 1 more than 14 days overdue); it is now 20 days overdue.
  5. Re-runs: earlier runs' warnings and the 5-a-day "Check now" count stayed on the baseline project. The spec now clears that project's early-warning rows before and after each run and opens the "Overdue milestones" warning by name.
  6. Edge kept the PM signed in when the test switched to the PMO user (the sign-in page sent the PM straight back). The spec now signs the PM out (clears the session) first.
  7. Firefox logged `[accountResolution] getAccessibleWorkspaces` errors. Debugged with a probe: the test left the PM dashboard with a full page load 0.2 s after sign-in while 9 requests (incl. `rpc/get_user_accounts` and Google Fonts) were still running; Firefox cancels them (`NS_BINDING_ABORTED`) and still runs the app's error handling, so the cancelled lookups were logged. A person moves on inside the app, so the spec now waits until no request has run for 1.5 s before each page change (and the earlier font-error allowance was removed).
  8. One Firefox run got `NS_ERROR_CORRUPTED_CONTENT` for a build file through the gate's 127.0.0.1 relay; 5 repeat probes were clean and the file is in the build — treated as a one-off transport fault.
- **Gate EW-01 passed in all three browsers on production builds** (2026-12-30, the final spec, speed limits as warnings — `E2E_PERF_MODE=warn`): Edge 12:02, Chromium 12:04, Firefox 12:11 (UTC). Reports in `test-results/prod-gate/2026-12-30T12-02-39-218Z`, `…T12-04-56-304Z`, `…T12-11-34-068Z`. Speed: page loads 3–11 s against the 2.5 s limit (shared test database), the same pattern as the v1360 gate.
- The Planner build currently fails on another session's unfinished edit (`apps/planner/src/pages/app/HomePage.jsx` line 39, two elements without a wrapper); EW-01 does not use Planner, so Platform and Simulator were built on their own.

**Not yet done (owner)**
- Re-run `v1693` after v1695 (checks only, rolled back) if not already done.
- Commit and push (only this module's files).

**Risks / notes**
- The engine's column choices (milestone date `COALESCE(planned_end_date, due_date)`, "complete" = 100 % or actual end or a final status, EVM from `project_evm_snapshots`) are checked by v1693 on the live schema; a column that differs shows as "Not measured", never as a false warning.
- The Planner allow-list check reports "stale" only because another session's edit changed the files' line endings; the table list is identical.
- Simulator PM dashboard has no badge (no project context); see Slice 8.
