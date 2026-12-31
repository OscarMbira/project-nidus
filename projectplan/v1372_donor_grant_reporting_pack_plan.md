# v1372 — Donor and grant reporting pack (module 7, `donor_reporting`) — Implementation plan

**PRD:** `projectprd/v1372_donor_grant_reporting_pack_PRD.md` (decisions R1–R17) · **Programme:** v1363, module 7
Status: **Complete 2027-01-01. All 8 slices built; all SQL run (incl. gate fix v1740); tenant probe clean; DR-01 passed in Chromium, Firefox and Edge (`E2E_PERF_MODE=warn`).**

---

## 1. Approach

- **Reports sit on top of the NGO registers (R1–R4).** Grants, indicators and budget lines stay in the register engine (`local_register_records`, SQL v1429 / v1431). A grant is a Grant Register record (`ngo_grant_register`) with `record_project_id` set. Indicators are Results Framework records (`ngo_results_framework`) in the same project. The new tables hold what registers cannot: set-up, periods, per-period values, approvals and versions.
- **Register values are read and written only by SECURITY DEFINER functions.** Reading pre-fills the report; approval writes back (R2, R3):
  - Results Framework: `current_value` = the indicator's total to date (baseline is not added), `last_updated` = the period end.
  - Grant Register: the Spent column of the matching Budget Lines row, and the total `spent`. Budget Lines are stored as text, one row per line, tab between cells, with grouped numbers (`Water infrastructure\t9,200,000\t4,050,000`). The function parses numbers by stripping grouping, matches lines by name (trimmed, case-insensitive), and writes Spent back in the same grouped style. A line missing from the register is reported and not written.
  - The calculated fields (`achievement`, `burn_rate`) are recalculated by the same function, using the engine's existing calculation definitions. The register page shows the new values on its next load.
  - Grant Register `next_report_due`, `reports_submitted` and `reports_overdue` are kept up to date by the same functions and by the reminder job (R9).
- **One implementation per function with a schema argument** (`public` / `sim`), as in modules 1–6. Logic in `public.dr_*_impl(p_schema, …)`, thin `public.donor_*` / `sim.donor_*` wrappers. Every function checks `module_available('donor_reporting', app)` and the caller's role (R12), and returns `{ ok:false, reason }` rather than raising.
- **Periods (R9).** Generated when a grant is set up, from the grant's start and end dates and the template frequency (3, 6, 12 or a custom number of months). Due date = period end + the "days after period end" setting (default 30). The project manager can move a due date. A grant set up mid-way starts at a chosen first period.
- **Report lifecycle.** `draft` → `submitted` → `approved`, with `returned` (back to draft with comments). Two approval rows per version: `results` (project manager) and `finance` (finance approver, else a PMO admin), in either order (R7). Both need a justification (rule 53). While submitted, the report is read-only (fieldset disabled). On the second approval: lock the version, write the registers, mark the period reported, and open the next period's report as `not_started`.
- **Corrections (R8).** A PMO admin opens version N+1 from an approved report, with a reason. It copies the values, starts as draft and needs both sign-offs. On approval, registers are adjusted by the difference from version N. Version N stays read-only and is marked "superseded by version N+1".
- **Totals to date.** Indicator total to date = the sum of this period's value and all earlier approved current versions' values for that indicator in this grant. Indicators with a "cumulative" or "latest value" rule are supported: the indicator list per grant keeps a `rollup` choice (`sum` default, `latest`). Spend to date = the sum over approved current versions per budget line.
- **Currency (R6).** The set-up holds the grant currency and spending currency. Each report version holds `rate` (one grant-currency unit = `rate` spending-currency units), `rate_source` (`stored` / `entered`) and `rate_reason` (required when entered). The pre-fill reads `currency_exchange_rates` for the pair at or before the period end. With no stored rate, the team must enter one. Amounts in the grant currency are calculated, not stored, except in the approved snapshot.
- **Variance notes (R3, R15).** A note is required on a budget line when its spend to date, as a % of its budget, is more than the threshold (default 10 percentage points) above the share of the grant time elapsed at period end. Server-checked on submit; shown live in the page.
- **Templates (R5).** `donor_report_templates` (system row seeded as "Standard donor report", copy only; organisation rows by PMO admin) with ordered `donor_report_template_sections` (kind: `summary`, `results`, `financial`, `beneficiaries`, `risks`, `narrative`, `annexes`; label; on / off). Narrative sections can be added freely. A report version copies the section list at creation, so later template edits do not change existing reports.
- **Risks section.** Lists the project's open risks with a rating of High or above at period end (read from the risk register), with a short "donor summary" the team may edit in the report. Nothing in the risk register changes.
- **Portal (R10).** Extends module 6: `portal_reports.kind` gains `donor` (snapshot JSONB of the approved version). `donor_publish_to_portal(report, portal)` checks that the organisation has `portal_evidence`, that the report is approved and that the portal belongs to the same project, then inserts the portal report and queues the guest emails through module 6's `portal.email`. The guest page renders the donor snapshot with its tables and offers a PDF.
- **Exports (R11).** One builder `buildDonorReportExport(snapshot, template)` in `packages/shared/src/donorReporting/` produces the rule 38.1 section shape (`fact`, `table`, `blocks`) for `ExportRecordMenu`. Word / PDF follow the template sections; Excel has Summary, Results, Financial and Beneficiaries sheets. The guest page uses the same builder.
- **Reminders (R9, rule 80).** Job `donor_reporting.remind` (sql, daily 08:00, organisation time): for each open period, one reminder N days before due (default 14) and one when overdue, to the grant manager (set-up field) and the project manager. In-app notification + email through `queue_email`. Markers in `background_job_markers` keep it to once each. It also refreshes the Grant Register's `next_report_due` / `reports_overdue`.
- **Simulator (R14).** Same tables in `sim`, same functions with `p_schema = 'sim'`, practice project registers. No emails, no portal. The learner holds both approvals. Submitting runs the **practice donor** check at once: every indicator has a value, variance notes present, every narrative section has at least 50 characters, rate set. If it passes, the report is approved and registers are updated. If not, it is returned with the list of reasons. A `sim.npc_characters` row "Practice donor" (role title only, rule 77).
- **Admin (R15).** `public.donor_reporting_settings`: system row (Admin) and organisation rows (PMO admin): `reminder_days_before` (14), `variance_threshold_pct` (10), `due_days_after_period` (30). Admin RPCs `admin_donor_reporting_defaults` / `admin_donor_reporting_set_defaults`, reason required, audited; CLAUDE.md narrow-exception entry in both repos.

## 2. Data model

All new tables exist in `public` and `sim` (sim rows key on `practice_project_id`), except `donor_reporting_settings` (public only).

| Table | Purpose |
|---|---|
| `donor_report_templates` | Name, frequency months, is_system, account_id (NULL = system), audit columns |
| `donor_report_template_sections` | Template, kind, label, sort order, enabled |
| `donor_grant_setups` | Project, grant record id (register record), template, grant currency, spending currency, finance approver, grant manager, first period start, status; one per grant |
| `donor_grant_indicators` | Set-up, indicator record id, rollup (`sum` / `latest`), sort order, active from period |
| `donor_report_periods` | Set-up, period number, start, end, due date, status (`open` / `reported`) |
| `donor_reports` | `report_reference` (Admin ID generation), period, version, status, rate, rate source / reason, submitted by / at, approved at, superseded_by, `snapshot` JSONB (on approval), section list JSONB, audit columns, soft delete |
| `donor_report_indicator_values` | Report, indicator record id, indicator name / unit / baseline / target copied at creation, period value, comment |
| `donor_report_spend_lines` | Report, budget line name, budget (copied), period spend (spending currency), variance note |
| `donor_report_beneficiaries` | Report, women, men, girls, boys, people with a disability |
| `donor_report_sections` | Report, section key, label, narrative text (and risk donor summaries as JSONB) |
| `donor_report_annexes` | Report, bucket, path, file name, size |
| `donor_report_approvals` | Report, kind (`results` / `finance`), decision (`approved` / `returned`), justification, decided by / at |
| `donor_reporting_settings` | public only: system row + organisation rows (R15) |

Changed: `portal_reports.kind` allows `donor` (public + sim CHECK constraints).

RLS on every table with the rule 81 set helpers (project tables through `auth_user_accessible_project_ids()` / `sim.auth_user_visible_practice_project_ids()`). Writes go through functions only; tables get select grants for project members, no insert / update / delete grants. `database_tables` rows; Planner wall re-run (`v1251`); display-ID trigger on `report_reference` with Admin rules (codes checked free in Slice 7; proposed **DRP** / **SDRP**). Private Storage bucket `donor-report-annexes` (path `<schema>/<project_id>/<report_id>/<file>`), policies through the set helpers.

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: set up a grant and see a pre-filled report (Platform)
- [x] SQL test first: set-up needs a Grant Register record in the project and a template; periods generated with due dates; indicators picked; the first report pre-fills indicator baseline / target / total so far (0) and budget lines from the Grant Register text (grouped numbers parsed); module off refused; other organisation refused.
- [x] SQL: all tables, RLS, bucket + policies, registry rows, system template seed with sections, `donor_reporting_settings` system row.
- [x] Functions: `donor_setup_save`, `donor_setup_get`, `donor_pickable_indicators(project)`, `donor_grants(project)`, `donor_periods(setup)`, `donor_report_get(ref)` (creates the draft for an open period on first open).
- [x] Shared service `packages/shared/src/donorReporting/donorService.js` (+ budget-line parser and totals helpers, unit tested).
- [x] UI (`packages/ui/src/donorReporting/`): Donor Reports page (tabs Reports · Grant set-up · Calendar), grant set-up page (routed), report page read view. Routes in both apps.

### Slice 2 — Writing a report (R2, R3, R6, R16)
- [x] SQL test: save values, spend, beneficiaries, narrative; rate pre-filled from `currency_exchange_rates`, entered rate needs a reason, no stored rate → rate required; variance note required above the threshold; totals to date with `sum` and `latest`.
- [x] Functions `donor_report_save`, `donor_report_annex_add` / `remove`.
- [x] UI: report edit page (routed `…/:ref/edit`): Results table (period value + comment), Financial table (spend per line, grant-currency amount, to date, % of budget, variance note), Beneficiaries, narrative sections from the template, Risks with donor summaries, Annexes; amount shorthand (rule 36); regional formats (rule 68); unsaved-changes guard; success modal; field help; audit tab.

### Slice 3 — Submit, two sign-offs, register write-back (R7)
- [x] SQL test: submit locks; results and finance approvals in either order; justification required; return sends back to draft with comments; second approval writes Results Framework current value / last updated and Grant Register budget-line Spent / total spent / reports submitted, recalculates calculated fields, marks the period reported and keeps a snapshot; the finance approver cannot approve results and the project manager cannot approve finance (unless also a PMO admin acting as finance approver).
- [x] Functions `donor_report_submit`, `donor_report_decide`.
- [x] UI: submit button with checks; approval panel per kind (justification required, rule 53); read-only while submitted (`<fieldset disabled>`); approval history.

### Slice 4 — Templates (R5)
- [x] SQL test: the system template cannot be changed; copy creates an organisation template; sections reorder / rename / on-off; narrative sections added; a report keeps the section list it was created with.
- [x] Functions `donor_template_list`, `donor_template_save`, `donor_template_copy`.
- [x] UI: PMO Donor Report Templates list + routed template page (sections table with reorder), success modal, audit tab.

### Slice 5 — Exports and portal publishing (R10, R11)
- [x] Unit tests for `buildDonorReportExport` (sections in template order, real tables, Excel sheets).
- [x] SQL test: publish refused without `portal_evidence`, refused for a draft, refused for another project's portal; publish inserts a `donor` portal report and queues guest emails once; the guest view returns the snapshot.
- [x] `portal_reports.kind` constraint; `donor_publish_to_portal`; guest payload in v1725's `pe_portal_payload` extended for `donor`.
- [x] UI: Export menu on the report page; "Publish to portal" (portal picker for the project's portals); guest page renders donor reports (`GuestPortalPage.jsx`) with its PDF.

### Slice 6 — Calendar, reminders, corrections, oversight (R8, R9)
- [x] SQL test: reminder once N days before due, once when overdue; markers stop repeats; Grant Register next report due / reports overdue refreshed; correction version copies values, needs both sign-offs, adjusts registers by the difference; the earlier version is marked superseded.
- [x] Job `donor_reporting.remind` registered (rule 80); functions `donor_period_move_due`, `donor_report_open_correction`, `donor_overview(scope)`.
- [x] UI: Calendar tab (periods, due dates, move due date); Correction button (PMO admin, reason); PMO Donor Reporting Overview (clickable counts: due soon, overdue, waiting approval, approved this quarter — rule 64), organisation settings card (R15 overrides).

### Slice 7 — Simulator and Admin (R14, R15)
- [x] SQL test: sim set-up on a practice project; practice donor accepts a complete report (registers updated in sim) and returns an incomplete one with reasons; nothing queued for email; no portal publishing.
- [x] Sim wrappers, `sim.npc_characters` practice donor row, practice wording.
- [x] Admin SQL `E:\project-nidus-admin\SQL\v290_donor_reporting_admin.sql`: permissions `system.donor_reporting.view` / `.edit`; `admin_donor_reporting_defaults` / `admin_donor_reporting_set_defaults`; ID generation rules (codes checked free first); nav System › Donor Reporting Defaults; field help.
- [x] Admin page `modules/system/src/pages/DonorReportingDefaultsPage.jsx` (Defaults + Audit details tabs), service, validators, unit tests. CLAUDE.md narrow-exception entry in both repos.

### Slice 8 — Tests, documentation, placement, review
- [x] SQL test file (rolled back) covering Slices 1–7.
- [x] Companion seed (rule 18.2): one sample set-up, two periods and one approved report on the NGO sample grant (blank references, both schemas).
- [x] Tenant probe list extended with all new tables (run after the SQL: [x] clean); `check-tenant-rls`, `check-background-jobs`, `check-field-help`, `check-native-date-inputs`, `check-shared-drift`, unreachable check; JSX-name check on changed files (PE-01 lesson G1).
- [x] Gate `e2e/scenarios/DR-01-donor-reporting.spec.js` written and added to the three browser projects (run after the SQL: [x] passed Chromium, Firefox, Edge 2027-01-01) in Chromium, Firefox and Edge, `E2E_PERF_MODE=warn`; guest step in its own window; exact button names; 60 s waits after saves (PE-01 lessons).
- [x] Field help rows (public + sim aliases, Admin), menus + placements + taxonomy + placement doc (rules 70, 75), guide `Documentation/Donor_Grant_Reporting_Guide_v1372.md`, review section (§7).

## 4. Menus and placement (proposed — for owner approval)

| Item | App | Placement |
|---|---|---|
| Donor Reports (`pm_donor_reports`) — new | Platform | Footer Reports, after Status updates (same placement keys as Highlight Reports) |
| Donor Report Templates (`pmo_donor_report_templates`) — new | Platform | PMO Organisation zone |
| Donor Reporting Overview (`pmo_donor_reporting_overview`) — new | Platform | PMO Oversight zone, 9 Money & Resources (also `programme`, `portfolio`) |
| Donor Reports (`sim_donor_reports`) — new | Simulator | Footer Reports, after Status updates; granted to the same five Simulator roles as Client Portal (v1731 lesson) |
| Grant set-up, Calendar, report pages | both | Tabs / routed pages, no menu items |

All new items carry `module_code = 'donor_reporting'`.

## 5. Rule exemptions to confirm

- **Rule 74 (register engine):** hand-built, because the module needs a workflow (two sign-offs, versions), cross-record calculation (totals to date, currency) and write-back into registers.
- **Rule 40.1 (default sort):** reports list by period, newest first; the calendar by period order. Both are date sequences, not names.
- **Rule 26 / 71 (bulk upload):** not applicable; values are entered per report.
- **Rule 37 (hold / draft):** the report's draft status is its hold queue.
- **Rule 65:** the approval decision, correction reason and publish-to-portal choice are small action dialogs.

## 6. Run order (renumbered at build: v1734 was taken by a module 6 fix; monorepo max v1739, Admin v290)

| # | Repo | File | What it does |
|---|---|---|---|
| 1 | monorepo | `SQL/v1732_donor_reporting_foundation.sql` | Tables (public + sim), RLS, no client grants, bucket + policies, system template, settings row, `portal_reports.kind`, display-ID triggers, `database_tables` |
| 2 | monorepo | `SQL/v1733_donor_reporting_functions.sql` | Set-up, periods, report start / get / save / submit / decide, register write-back, templates, portal publish, corrections, overview, settings, Simulator practice donor |
| 3 | monorepo | `SQL/v1735_donor_reporting_jobs.sql` | Reminder messages, `run_donor_reporting_reminders`, job `donor_reporting.remind` |
| 4 | monorepo | `SQL/v1736_donor_reporting_menus.sql` | Menu items, grants, placements; check query |
| 5 | monorepo | `SQL/v1737_donor_reporting_field_help.sql` | Field help rows and Simulator aliases |
| 6 | Admin | `E:\project-nidus-admin\SQL\v290_donor_reporting_admin.sql` | Permissions, defaults RPCs, ID rules (DRP / SDRP), nav, field help |
| 7 | monorepo | `SQL/v1738_donor_reporting_seed.sql` | Sample set-up, periods and an approved report on the NGO sample grant (blank reference) |
| 8 | monorepo | re-run `SQL/v1251_planner_table_wall.sql` | Walls the new public tables for Planner |
| 9 | monorepo | `SQL/v1739_donor_reporting_tests.sql` | 13 SQL tests in one rolled-back block |
| 9a | monorepo | `SQL/v1740_donor_reporting_report_address.sql` | Gate fix: report links to `/donor-reports/<ref>`, overview returns `report_ref` (see §7 gate run) |
| 10 | — | No Edge Function changes | Reminder emails use the existing `portal.email` handler |
| 11 | — | `node e2e/tools/tenant-probe.mjs`; `SQL/v1452` menu audit | 0 rows (or refused) from every new table; no unplaced pages |
| 12 | — | DR-01 in Chromium, Firefox and Edge | |

## 7. Review

**Built 2026-12-31.** All slices in one pass, as approved.

**Files**
- SQL: v1732, v1733, v1735, v1736, v1737, v1738, v1739; Admin v290.
- Shared: `packages/shared/src/donorReporting/donorService.js` (+ 8 unit tests); export `./donorReporting/*` in `packages/shared/package.json`.
- UI `packages/ui/src/donorReporting/`: `DonorReportsPage`, `GrantSetupPage`, `DonorReportPage`, `DonorReportView` (guest portal), `TemplatesPage`, `TemplatePage`, `OverviewPage`, `common` (+ 6 UI tests). `GuestPortalPage` shows `donor` reports. `ProjectPicker`'s `useMyProjects` takes a loader.
- Routes: Platform `platformRoutes.jsx` (`pm/reporting/donor-reports…`, `pmo/admin/donor-report-templates…`, `pmo/oversight/donor-reporting`); Simulator `PmisGapRoutes.jsx` (`simulator/practice-donor-reports…`, `simulator/practice-donor-report-templates…`).
- Admin: `DonorReportingDefaultsPage.jsx`, `donorReportingDefaultsAdminServices.js` (+ 4 tests), default nav entry, route.
- Gate `e2e/scenarios/DR-01-donor-reporting.spec.js` (+ `playwright.config.js`); tenant probe list; taxonomy §35; placement doc §3 and PMO tree; guide `Documentation/Donor_Grant_Reporting_Guide_v1372.md`; CLAUDE.md narrow exceptions (both repos).

**Verification**
- PGlite (real Postgres in WebAssembly) with stubs for the live helpers: v1732, v1733, v1735, v1737, v1738 apply; the Platform smoke run, the Simulator practice donor, the reminder job and all 13 tests in v1739 pass (T12 / T13 with realistic membership stubs). v1738 applied twice: the second run is a no-op.
- Unit tests: donorService 8/8, donor UI 6/6, portal UI 12/12, Admin 4/4.
- Lint: 0 errors on the new files. JSX-name check clean. `check-field-help`: 0 keys without help (monorepo and Admin). `check-native-date-inputs`, `check-background-jobs`, `check-shared-drift --enforce` pass. `check-tenant-rls` and the unreachable check only flag another session's files (v1696, `helpService.js`).
- After the owner ran the SQL: v1739 all PASS (after the T7 test fix), tenant probe clean, v1452 menu audit clean (owner, 2027-01-01), DR-01 passed in three browsers (see Gate run).

**Deviations from the plan**
1. **Numbering:** v1734 was taken by a module 6 fix, so jobs are v1735, menus v1736, field help v1737, seed v1738, tests v1739.
2. **No client grants at all** on the donor_* tables (the plan allowed member reads). Every read goes through the functions, which keeps one permission path.
3. **Function names:** set-up reads are `donor_project_state` / `donor_setup_get` (instead of separate pickable-indicator / grants / periods functions). `donor_report_start` creates the draft (not `donor_report_get` on first open), so opening a report never writes.
4. **Data shape:** beneficiaries are five columns on `donor_reports`; narratives and risk notes are JSONB; opening spend and opening indicator values sit on the set-up, so register values before the module are kept exactly.
5. **Template per schema:** public and sim functions are generated from one template, not `pe_*_impl` wrappers.
6. **Read-only while submitted:** the report shows its read view (no edit route) instead of a `<fieldset disabled>` form.
7. **Practice donor** is rule-based in SQL (narratives of 50+ characters, at least one indicator); no `sim.npc_characters` row.
8. **Guest payload:** v1725 already returns each report's snapshot, so no change to `pe_portal_payload` was needed; `donor_publish_to_portal` strips sign-off names, comments, annexes and internal ids before publishing.
9. **URLs:** Platform PM / PMO pages sit at the root (`/pm/…`, `/pmo/…`), not under `/platform`.
10. **Seed:** Platform only. No Simulator grant records exist, so there is nothing to attach a practice sample to; v1739 T13 adds its own practice grant inside the rolled-back test.

**Gate run (2026-12-31, after the owner ran all SQL)**
- Tenant probe: no donor table readable by another organisation's users (sim tables refused).
- v1739 T7 failed at first: publishing also needs the client portal module, which the test did not switch on. The test now switches on `portal_evidence` too (rolled back like the rest).
- DR-01 fixes:
  - **G1 (test):** the chosen grant is in a dropdown; the check now reads its selected value.
  - **G2 (app bug):** after Save draft → OK the page went to the view without reloading, so it showed the copy from before the save (sections "Not written yet", Submit disabled). The report, grant set-up and template pages now reload after an edit is saved; UI regression test added (fails without the fix).
  - **G3 (app gap):** `/pm/*` is closed to PMO-only roles, so a PMO admin named as finance approver could not open the report from the notice or the overview. One report now also opens at `/donor-reports/<ref>` (any role; the report's permissions decide), `reportPath` and `dr_report_url` use it, old notices are re-pointed and the PMO overview row opens the waiting (else newest) report (`report_ref`, SQL v1740). The old `/pm/reporting/donor-reports/<ref>` page still works. DR-01 step 5 now goes PMO overview → report.
  - **G4 (test):** Firefox logs an aborted Google Fonts download when the page navigates; allowed in DR-01's console list.
- DR-01 runs with `E2E_PERF_MODE=warn` like modules 3–6 (LCP 3.1 s on grant set-up; the v1360 database-capacity item).

**Known limitation:** achievement is value ÷ target, so a lower-is-better indicator shows over 100%. The seed avoids one; a direction setting on Results Framework indicators would fix it (not in scope).
