# v1368 — Benefits that survive closure (module 3, `benefits_after_closure`) — Implementation plan

Status: **Approved 2026-12-30 (incl. §4 placement and §5 exemptions); building all slices.**
PRD: `projectprd/v1368_benefits_after_closure_PRD.md` (agreed B1–B11) · Programme: `projectplan/v1363_differentiator_modules_programme_plan.md` · Patterns to follow: `projectplan/v1365_early_warning_project_health_plan.md`, `projectplan/v1367_lessons_to_risks_plan.md`

## 1. Approach

- **Keep `benefits` as it is; add an aftercare layer beside it.** A one-to-one `benefit_aftercare` row is created when a benefit is handed over at closure (B2). It holds the after-closure state: next measurement date, review-by date, tracking state and the end proposal. The existing benefits pages, measurements table and owner column are reused, not changed. The owner stays `benefits.benefit_owner_user_id`; handover sets it.
- **One engine, two schemas.** The same SQL functions serve `public` (Platform) and `sim` (Simulator), with the schema as an argument, as in modules 1 and 2.
- **Access through server functions only** (B3, rule 81). The new tables have row-level security on and no client grants. The functions decide who may see or change a benefit after closure: owner, PMO admins of the organisation, programme / portfolio managers of a linked programme or portfolio (view), former project members (view). Owners do not need project access.
- **Reminders through the existing engine** (B4, B8, rule 80). Two reminder record types per schema read a view over the aftercare rows:
  - `benefit_measurement_due`: the owner gets a reminder before the due date (lead days) and one on the due day;
  - `benefit_measurement_overdue`: the PMO is told after the escalation window.
  
  If the engine cannot express a rule (for example "on the due day" as distinct from "overdue"), the engine is extended in the same change, not bypassed. No new job and no `cron.schedule`.
- **Settings in one table** (B7): review-by months, lead days and escalation days. The defaults row is set in Admin, and the organisation row by a PMO admin. Saving lead days also writes the organisation's reminder lead-time row for the two record types, so the engine and this page never disagree.
- **Simulator** (B1, B11):
  - New practice benefits and practice measurements in `sim`, with an Admin ID rule for the practice benefit code.
  - The handover is on the Practice "Closing a project" page.
  - "Advance one period" moves that practice project's due and review-by dates earlier by one tracking period, so the next measurement falls due now. No clock table, and the reminders behave as they do on Platform.
  - The stray `public.benefits` read in the Simulator benefits service is removed.
- **Module gate.** Every function checks `module_available('benefits_after_closure', app)`. With the module off, nothing new shows and the closure flag stays hand-set (B10).
- **Lessons from modules 1 and 2:**
  - list the required columns of every table before writing a direct insert in test SQL or a gate spec;
  - load the Simulator after any route change (a missing `routeCommon.jsx` re-export once blanked it);
  - gate specs let the page go quiet before changing page, and sign one user out before signing in another;
  - UI tests use stable mocked `useAppConfig` objects.

## 2. Data model (Slice 1 creates it; later slices add rows / columns)

| Table / column | Schema | Purpose |
|---|---|---|
| `benefit_aftercare` | public | One row per handed-over benefit (`benefit_id` PK → `benefits`). Columns: `account_id`, `project_id`, `handed_over_at` / `_by`, `next_due_date`, `review_by_date`, `state` (`tracking` / `end_proposed` / `ended`), `proposed_status` (`realized` / `partially_realized` / `lost`), `closing_note`, `proposed_at` / `_by`, `decided_at` / `_by`, `decision_comment`, timestamps. RLS on; no client grants. |
| `benefit_aftercare_events` | public + sim | History: handover, measurement, extend (new date + reason), end proposed, confirmed, sent back (comment), owner reassigned. Feeds the Audit tab and the PMO list. RLS on; no client grants. |
| `benefits_after_closure_settings` | public | Defaults row (`account_id IS NULL`) plus one optional row per organisation: `review_by_months` (12), `lead_days` (7), `escalation_days` (14). No client grants. |
| `practice_benefits` | sim | Practice benefit per practice project: `benefit_code` (Admin ID rule, rule 16.2), name, description, category, type, unit, baseline / target / current / realised values, status, owner (`owner_user_id`, auth id), `tracking_frequency`, `expected_realization_date`, `last_measured_date`, `user_id`, soft delete. RLS: the learner's own practice projects (`sim.auth_user_visible_practice_project_ids()`). |
| `practice_benefit_measurements` | sim | Measurements of a practice benefit: date, value, data quality, note. Same RLS through the parent. |
| `benefit_aftercare` | sim | As public, keyed by `practice_benefit_id`, with `practice_project_id`. |
| views `benefit_aftercare_due` | public + sim | The reminder engine's source: due date, escalation date (`next_due_date + escalation_days`), owner, project, account, title; only rows in state `tracking` with a frequency other than `on_demand`. `security_invoker = true`. |
| `reminder_record_types` rows + `reminder_messages` | public | The `benefit_measurement_due` and `benefit_measurement_overdue` types for both schemas. |

Display IDs: `sim.practice_benefits.benefit_code` gets an Admin ID Generation rule (Admin SQL) and the `sim.trg_apply_admin_display_id` trigger. The other new tables have no human-readable reference.

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: Platform handover → My benefits → record a measurement
- [x] SQL foundation: `benefit_aftercare` (public), `benefit_aftercare_events` (public), `benefits_after_closure_settings` with the defaults row, RLS on, no client grants, `database_tables` rows, Planner wall re-run.
- [x] Engine (public): `bac_open_benefits(schema, project)`; `bac_next_due(frequency, from_date)`; `bac_can(schema, benefit, action)`, which returns `view` / `record` / `manage` for the reader per B3.
- [x] Client functions (public): `benefits_after_closure_handover_list(project_ref)`, `…_handover_save(project_ref, rows jsonb)`, `…_my_list(filter)`, `…_record(benefit_ref, date, value, quality, note)`. The handover owner must be an active organisation member. Saving derives `project_closures.benefits_transition_status` (B10).
- [x] Shared: `packages/shared/src/services/benefitsAfterClosureService.js` (both schemas through `useAppConfig().db`), with tested pure helpers `nextDueDate()` and `dueState()`.
- [x] UI: a `BenefitsHandoverStep` (`packages/ui/src/benefitsAfterClosure/`) in the Platform closure form (`ProjectClosureFormPage`). The routed page "My benefits" (Due / Overdue / All, `#`, sortable, search, Table-List default, export) and a record-measurement routed page (rule 65: own URL, unsaved-changes guard, success modal, Audit tab).
- [x] Tests: SQL T1–T6 (handover rules; derived flag; due maths per frequency; owner records without project access; another organisation's user refused; module off refuses). Unit tests for the helpers and the handover step.

### Slice 2 — Access for PMO, sponsors and former members (B3)
- [x] `bac_can` covers PMO admins of the organisation (manage), programme / portfolio managers of the linked programme or portfolio (view) and former project members (view).
- [x] `benefits_after_closure_list(filter)` for the PMO page, plus `…_reassign_owner(benefit_ref, user)` (PMO only, active member) and recording on the owner's behalf.
- [x] Tests T7–T9.

### Slice 3 — Reminders and escalation (B4, B8)
- [x] `benefit_aftercare_due` view; reminder record types and messages for `public`. Lead days and escalation window come from the settings; markers make each reminder fire once per due date.
- [x] Check the engine's semantics against B4: before (lead), on the day, and escalation to the PMO after the window. Extend `run_due_reminders` only where needed (for example a separate "on the day" kind, or the `role:pmo_admin` recipient rule).
- [x] Recording a measurement moves `next_due_date` on, so reminders for the new period start fresh.
- [x] Tests T10–T11: reminders once per period; escalation reaches PMO admins of the organisation only; `on_demand` gets nothing.

### Slice 4 — End or extend tracking (B5, rule 53)
- [x] `…_propose_end(benefit_ref, status, note)`, `…_decide_end(benefit_ref, confirm bool, comment)` (PMO; comment required either way), `…_extend(benefit_ref, new_date, reason)`. On confirm, the benefit's status, realised value and `actual_realization_date` are updated.
- [x] At the review-by date the owner gets a reminder to end or extend it (a third record type or the due type with a message variant, whichever the engine handles with less change).
- [x] UI: End tracking and Extend actions on the benefit page; Confirm / Send back on the PMO page (small action dialogs, allowed by rule 65), with the comment required (buttons disabled while empty).
- [x] Tests T12–T14.

### Slice 5 — PMO page, home card, AI summary (B6, B9, B9a)
- [x] The PMO "Benefits after closure" page (Platform `pmo/oversight/benefits-after-closure`) has clickable cards: Due, Overdue, Awaiting confirmation, Realised this year (rule 64, `?filter=`). It also lists closures whose transition is incomplete, and has list export (rule 38) and the Settings tab (Slice 6).
- [x] A "Benefits due" card on the PM home (`ProjectManagerHome.jsx`) and on the owner's home where one exists, opening My benefits filtered.
- [x] "Summarise with AI": a new edge function `ai-benefits-summary` through `startAiRun` (quick model, AI gate, credits, audit). It receives figures only (names, values, statuses, dates), never notes. Nothing is stored, and it can be copied. Hidden when AI is off. It is added to `supabase-functions.yml`.

### Slice 6 — Settings: Admin defaults and organisation override (B7)
- [x] Monorepo: `benefits_after_closure_settings_get` / `_set` (PMO admin, organisation row only; also syncs the organisation's reminder lead-time rows).
- [x] Settings tab on the PMO page: unsaved-changes guard, Audit tab, success modal, field help.
- [x] Admin repo: `SQL/v{N}_benefits_after_closure_defaults_admin.sql` adds `admin_benefits_after_closure_defaults` / `_set_defaults` (permissions `system.benefits_after_closure.view` / `.edit`, reason required, audited), the menu node and `admin.field_help`. A System › Benefits After Closure Defaults page (routed, Audit tab). A narrow-exception entry in both `CLAUDE.md` files.

### Slice 7 — Simulator (B1, B11)
- [x] SQL: `sim.practice_benefits`, `sim.practice_benefit_measurements`, `sim.benefit_aftercare`, `sim.benefit_aftercare_events` (RLS, `database_tables`). Admin SQL: the ID rule for `sim.practice_benefits`; display-ID trigger.
- [x] Practice benefits capture: the Simulator Benefits Register lists practice benefits per practice project, with routed create / view / edit pages (rule 65, Audit tab, unsaved-changes guard, field help, export). Review-plan pages are unchanged.
- [x] Replace the Simulator `benefitsService.js` reads of `public.benefits` with `sim.practice_benefits`. Remove pages that are no longer rendered (rule 78).
- [x] The engine and client functions get their `sim` branch. The handover step is on `PracticeClosingProject.jsx`. My benefits and the PMO practice page come through the shared components. "Advance one period" (`sim.benefits_after_closure_advance(practice_project_ref)`) moves due and review-by dates earlier by one period.
- [x] Reminder record types for `sim` (owner id kind `auth`). The AI summary uses the learner's plan credits.
- [x] Seed: a companion seed file with fictional practice benefits for the existing demo practice projects (rule 18.2, blank codes, rule 77).
- [x] Tests T15–T17 (practice handover; advance makes a measurement due and then overdue; another learner cannot see it).

### Slice 8 — Tests, documentation, placement, review
- [x] SQL test file (rolled back) covering T1–T17, with required columns listed before every insert.
- [x] Tenant probe: all new tables (public and sim); `check-tenant-rls` passes.
- [x] Gate `e2e/scenarios/BA-01-benefits-after-closure.spec.js` in the three `scenarios-*` projects (production builds, Chromium, Firefox and Edge): early access → gate project with a closure and an open benefit → handover in the closure form → owner records a measurement on My benefits → PMO sees it on Benefits after closure. Clean-up in `finally`.
- [x] Field help for every new field (rule 76) in Platform, Simulator and Admin.
- [x] Docs: taxonomy (rule 70, additive), placement tables (rule 75), `Documentation/Benefits_After_Closure_Guide_v1368.md`.
- [x] Repo checks: `check-field-help`, `check-shared-drift --enforce`, `find-unreachable-app-files --fail` (all three apps), `check-native-date-inputs`, `check-background-jobs`; builds of Platform, Simulator and the Admin system module. Loading the apps in a browser waits for the SQL (the pages call functions that only exist after v1705–v1707 run); BA-01 covers it.
- [x] Review section (§7).

## 4. Menus and placement (proposed — for owner approval)

| Item | App | Placement |
|---|---|---|
| Benefits handover | Platform, Simulator | Inside the closure form / Practice "Closing a project" page; no new menu item |
| My benefits | Platform | New menu item under Benefits (next to Benefits Register), granted to every role that can be a benefit owner (PM, team member, PMO admin, programme / portfolio manager) → §7 Benefits & Value. Also in the team / team-member placements |
| Benefits after closure (PMO page, with Settings tab) | Platform | New item, PMO oversight, next to Lesson Reuse → same section as Lesson Reuse in the PMO menu |
| My benefits, Benefits after closure | Simulator | Same sections in the Simulator menus |
| Benefits After Closure Defaults | Admin | System › next to Lessons to Risks Defaults |

Section names and numbers are checked against `Documentation/Consolidated_Role_Menus_Proposal.md` §2 during Slice 8. The rows above name the intent.

## 5. Rule exemptions to confirm

- **Rule 26 (bulk upload): not applicable.** Handover and measurements are per benefit. Bulk benefit import, if wanted, belongs to the Benefits Register, not to this module.
- **Rule 37 (hold / draft queue):** the measurement form and the practice benefit form are short. The plan uses the unsaved-changes guard (rule 52) without a draft queue. The handover step saves as you go (each row saves on its own), so nothing is lost.
- **Rule 36 (amount shorthand): applies** to measurement values and the practice benefit's baseline / target / realised values (`isAmount` where the unit is currency).

## 6. Run order

1. Monorepo `SQL/v1705_benefits_after_closure_foundation.sql` (tables, RLS, defaults row, `database_tables`).
2. `SQL/v1706_benefits_after_closure_engine.sql` (engine, client functions in `public` and `sim`, closure flag trigger, reminder record types).
3. `SQL/v1707_benefits_after_closure_menus.sql` (My benefits and Benefits After Closure menu items, grants, placements; ends with a check query).
4. `SQL/v1708_benefits_after_closure_field_help.sql` (field help and Simulator aliases).
5. Admin `E:\project-nidus-admin\SQL\v285_benefits_after_closure_defaults_admin.sql` (defaults RPCs, permissions, menu node, Admin field help).
6. Admin `E:\project-nidus-admin\SQL\v286_practice_benefits_id_rule.sql` (SBEN ID rule for `sim.practice_benefits`). Run before step 7 so the sample benefits get codes.
7. `SQL/v1709_benefits_after_closure_sim_seed.sql` (3 fictional practice benefits for up to 25 practice projects without any).
8. Re-run `SQL/v1251_planner_table_wall.sql` (new `public` tables).
8a. `SQL/v1711_benefits_after_closure_sim_account_fix.sql` (fix found by v1710 T15: the Simulator My benefits, PMO list and reminder view now check the module against the learner's organisation, so early-access overrides apply).
9. `SQL/v1710_benefits_after_closure_tests.sql` (T1–T17; rolls back; every test should print PASS).
10. Deploy the Edge Function: `supabase functions deploy ai-benefits-summary` (also in `.github/workflows/supabase-functions.yml`).
11. Tenant probe: `node e2e/tools/tenant-probe.mjs` (7 new tables listed).
12. Gate: `npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/BA-01`, then `scenarios-firefox` and `scenarios-edge`.

## 7. Review

**Built (2026-12-30).** All eight slices are code complete. None of the SQL has been run yet; the owner runs it in the order in §6.

**What changed**

- SQL (monorepo): v1705 foundation, v1706 engine (one implementation per function serving `public` and `sim`), v1707 menus, v1708 field help, v1709 Simulator seed, v1710 tests.
- SQL (Admin): v285 defaults RPCs + System menu node + field help; v286 ID rule for `sim.practice_benefits`.
- Shared: `packages/shared/src/services/benefitsAfterClosureService.js`; `packages/ui/src/benefitsAfterClosure/` (handover step, My benefits, benefit page, record-measurement page, PMO page with Settings tab, AI summary, home card).
- Platform: closure form shows the handover step and the derived transition status; routes for My benefits, the benefit, the record page and the PMO page; Benefits due card on the PM home; notification links.
- Simulator: the Benefits Register now lists practice benefits, with a new routed create / view / edit page (`PracticeBenefitFormPage.jsx`) and its own service (`practiceBenefitRecordsService.js`). The handover step is on Closing a project. "Advance one period" is on both the handover step and My benefits (B11). There are routes for My benefits, the benefit, the record page and the PMO page.
- Removed (rule 78): `PracticeBenefitsRedirectPage.jsx`, the Simulator `pages/benefits/BenefitMeasurementForm.jsx` and `services/benefitsService.js`. That service read `public.benefits` from the Simulator. Its old measurement create / edit URLs now redirect to My benefits.
- Admin: System › Benefits After Closure Defaults page, service and tests.
- Edge Function `ai-benefits-summary` (quick model, figures only, nothing stored).
- Docs: taxonomy §31, placement proposal tables and trees, `Documentation/Benefits_After_Closure_Guide_v1368.md`, narrow-exception entries in both `CLAUDE.md` files.

**Checks run**

- Unit tests: shared service 22/22; handover step 7/7; Admin defaults 6/6.
- Builds: Platform, Simulator, Admin system module all succeed.
- `check-field-help`: 0 keys used without help (both repos). `check-shared-drift --enforce`, `check-native-date-inputs` and `check-background-jobs` all pass. The Planner unreachable-file check is clean.
- Findings from other sessions' work, not changed here:
  - `check-tenant-rls` flags `v1696_help_centre_foundation.sql` (`help_search_misses_insert`).
  - `find-unreachable-app-files` flags `apps/{platform,simulator}/src/services/helpService.js`.
  - `check-field-help` flags 3 raw labels in `packages/ui/src/migration/`.
- Lint: the new files are clean. The remaining errors in `ProjectClosureForm.jsx`, both `Notifications.jsx` files and `PracticeClosingProject.jsx` were there before (`react-hooks/immutability` on existing loaders).

**Deviations from the plan**

- BA-01 hands the benefit over and proposes the end through the PM's own session (client functions, real RLS) instead of clicking through the closure form and the end dialog. The UI part covers My benefits, the benefit page, recording a measurement on the page, and the PMO page. The handover step's UI is covered by unit tests. This follows the approach LR-01 took for the risk wizard.
- The Simulator PMO page shows only the Benefits tab. Incomplete closures and Settings are Platform only, because the settings are organisation level and the Simulator has no organisation closures.

**Still to do (owner)**

- Run the SQL in the §6 order and deploy `ai-benefits-summary`.
- Run the tenant probe and BA-01 in Chromium, Firefox and Edge.

**Gate results (2026-12-30, after all SQL incl. v1711 ran)**

- Tenant probe: clean. No table readable by the outsider. The 5 functions-only tables refuse every persona; `sim.practice_benefits` / `sim.practice_benefit_measurements` return 0 rows.
- BA-01 (production builds, `E2E_PERF_MODE=warn` as for EW-01 / LR-01): **passed in Chromium, Firefox and Edge** (5/5 each, READY, 0 problems). Clean-up left no rows behind.
- Fixes on the way: v1710 T11 compared a UUID with a UUID[]; v1710 T15 found the Simulator module check ignoring the learner's organisation (fixed by SQL v1711); BA-01 asked `benefit_aftercare` for `id` (its key is `benefit_id`).
- Performance warnings for the deferred gate-fix pass:
  - LCP 3.2–3.9 s (limit 2.5 s) on My benefits and on the PMO Benefits After Closure page.
  - Edge INP 552 ms on Save measurement.
