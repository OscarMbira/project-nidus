# v1363 — Differentiator modules programme (plan)

**PRD:** `projectprd/v1363_differentiator_modules_programme_PRD.md` · **Status:** Awaiting owner approval · **Date:** 2026-12-30

Owner decisions D1–D8 are in the PRD §d. This plan is the programme checklist. Each module below starts with its own short PRD + plan (next free version at that time); the build of a module starts only after the owner approves that module's plan.

---

## Rules every module follows (checklist per module)

- [ ] Module PRD + plan written and approved (decision interview, one question at a time)
- [ ] Feature flag `module.<code>` seeded **off** (Admin SQL) and plan settings seeded "included in all paid plans" (D7)
- [ ] Access check on every menu, page, button, dashboard card and server function (step 0 foundation)
- [ ] Platform + Simulator in the same change (D4); Simulator practice version for outside connections; Planner only where D4 says
- [ ] New tables: RLS with tenant helpers (rule 81), `database_tables` row, Admin ID generation rule + display-ID trigger where a reference column exists (16.2), Planner table wall re-run (`v1251`), companion seed SQL with blank references (18.2)
- [ ] UI: theme-aware, routed pages not modals, audit tab, field help, regional dates, searchable long lists, table/list with sort, row numbers, Card/Table toggle (Table default), exports, back button, success modal, unsaved-changes guard (rules 16, 28.1, 38, 40–44, 52, 63.1, 65, 69, 73, 76, 79)
- [ ] Menu catalogue + placement + taxonomy + placement doc in the same change (rules 70, 75)
- [ ] Background work registered in the job catalogue (rule 80)
- [ ] Tests first; unit + RLS tests pass; module e2e test added and run alone with the flag on (D5)
- [ ] Owner runs the SQL; module guide in `Documentation/`; review section added to the module plan
- [ ] Commit and push when the owner asks

---

## Step 0 — Module access foundation (`module_access`)

Built first; every module depends on it.

- [x] SQL (monorepo, next free version): `public.module_access_settings` — per plan × module: `included`, `monthly_allowance` (nullable); `public.module_access_overrides` — per organisation × module early-access switch (Admin-only writes); Simulator equivalents on the Simulator plan tables
- [x] SQL: `public.module_available(p_module_code text) RETURNS boolean` and `sim.module_available(…)` — SECURITY DEFINER, read-only on `admin.feature_flags` (CLAUDE.md 34.5 read exception), combines flag + caller's organisation plan + override; fail-closed
- [x] SQL: `public.module_access_for_me() RETURNS jsonb` — all module codes → true/false in one call (one round trip per page load, rule 66)
- [x] Admin SQL (`E:\project-nidus-admin\SQL\`, next free version): seed the twelve `module.<code>` flags **off**; Admin RPCs to set plan settings and per-organisation overrides (reason required, audited); CLAUDE.md 34.5 narrow-exception entry for these writes
- [x] Admin UI: Modules page (flag on/off, plan grid, organisation overrides) — Admin's own components
- [x] `packages/shared`: `useModuleAccess(code)` hook + session cache (rule 66 pattern `nidus:*` sessionStorage), cleared on sign-out
- [x] Menu filter: hide menu items whose `menu_items` row names a module code the caller cannot use (one new nullable column `module_code`)
- [x] Tests: SQL tests (flag/plan/override/Simulator paths), hook unit tests, menu filter test
- [x] Guide: `Documentation/Module_Access_Foundation_Guide.md`

**Step 0 as built (2026-12-30):**
- SQL `v1684_module_access_foundation.sql`. The plan table is named `module_access_plan_settings`; added `module_access_modules` (catalogue of twelve, apps per D4) and `module_access_plan_keys` (Platform / Planner / Simulator plans). Simulator plans are keys in the same table (`simulator:*`), not separate tables. `module_available(code, app)` takes the app. Seeded per D7: included in paid plans only.
- Tests: `v1685_module_access_foundation_tests.sql` (M1–M8, rolls back). The first owner run found that lifetime subscriptions produced an unknown key (`platform:lifetime_enterprise`). Fixed in v1684: keys are limited to the catalogue. The setup check now guards this.
- Admin `v280_module_access_admin.sql`, plus System › Modules (`/system/modules`, routed `/system/modules/:code` with Plans / Early access / Audit details tabs).
- Cache: per app and signed-in user, 5-minute lifetime, instead of clearing on sign-out. Another user gets their own key; `clearModuleAccessCache()` is available.
- Menu filter: `useMenu.js` (both apps), consolidated extra rows, Planner `getMenu`.
- Unit tests: monorepo `moduleAccessService.test.js` (9), `useModuleAccess.test.jsx` (2); Admin `moduleAccessServices.test.js`. Existing menu tests pass, except 2 `useMenuMethodology` failures that also fail without this change (both apps).
- Owner run order: v1684 (re-run after the fix) → v1251 planner wall → v1685 tests → Admin v280.
- **SQL run (2026-12-30):** the owner ran v1684 (with the lifetime plan-key fix), v1251, v1685 (all M1–M8 checks passed) and Admin v280 successfully. Step 0 complete; module 1 (early warning) is next, starting with its own PRD and plan.

## Modules (in build order, D3)

| # | Module | Apps (D4) | Outside accounts / owner actions | Module PRD + plan | Built | SQL run | e2e | Committed |
|---|---|---|---|---|---|---|---|---|
| 1 | Early-warning project health | Platform, Simulator, Planner (schedule only) | — | PRD v1365 agreed 2026-12-30; plan approved and all 10 slices built 2026-12-30 (SQL v1689–v1694, Admin v282–v283); all SQL run successfully 2026-12-30 (v1693 checks passed); tenant probe passed; gate EW-01 found an invited-member access fault (fixed by SQL v1695, run); **EW-01 passed in Chromium, Firefox and Edge**; pushed 2026-12-30 (0ace66e5, Admin 99c2e80) | [x] | [x] | [x] | [x] |
| 2 | Lessons that seed the next risk register | Platform, Simulator | — | PRD v1367 agreed 2026-12-30 (L1–L11); plan approved and all 9 slices built 2026-12-30 (SQL v1699–v1704, Admin v284, Edge Function ai-risk-wording); all SQL run 2026-12-30; tenant probe clean; LR-01 passed Chromium/Firefox/Edge; pushed 74771a95 (Admin b8f6847) | [x] | [x] | [x] | [x] |
| 3 | Benefits that survive closure | Platform, Simulator | — | PRD v1368 agreed 2026-12-30 (B1–B11); plan approved and all 8 slices built 2026-12-30 (SQL v1705–v1710, Admin v285–v286, Edge Function ai-benefits-summary); all SQL run 2026-12-30 (plus fix v1711); tenant probe clean; BA-01 passed Chromium/Firefox/Edge (perf as warnings); pushed 9ae31935 (Admin 855655e) | [x] | [x] | [x] | [x] |
| 4 | Offline site and field capture | Platform, Simulator, Planner (tasks) | — | PRD v1369 agreed 2026-12-30 (F1–F11); plan approved and all 9 slices built 2026-12-30 (SQL v1712–v1716, Admin v287); all SQL run 2026-12-31; tenant probe clean; FC-01 passed Chromium/Firefox/Edge (perf as warnings) after gate fixes G1–G4; pushed 26665cd9 (Admin 5111354) | [x] | [x] | [x] | [x] |
| 5 | Approvals and updates on the move | Platform, Simulator (in-app phone preview for messages) | WhatsApp Business / SMS provider account, message templates approved | PRD v1370 agreed 2026-12-31 (M1–M16); plan approved and all 9 slices built 2026-12-31 (SQL v1717–v1723, Admin v288, Edge Function messaging-status + 3 worker handlers); SQL run 2026-12-31 (fixes in v1719 / v1722); tenant probe clean; MA-01 passed Chromium, Firefox and Edge; committed 96a00e5d, Admin a369a98 | [x] | [x] | [x] | [x] |
| 6 | Client and donor portal with evidence | Platform, Simulator | — | PRD v1371 agreed 2026-12-31 (P1–P15); plan approved and all 9 slices built 2026-12-31 (SQL v1724–v1730, Admin v289, Edge Function portal-file + worker handler portal.email); SQL run, deployed, tenant probe clean, PE-01 passed Chromium / Firefox / Edge 2026-12-31; v1734 run; gate fixes committed with module 7 | [x] | [x] | [x] | [x] |
| 7 | Donor and grant reporting pack | Platform, Simulator | — | PRD v1372 agreed 2026-12-31 (R1–R6 owner, R7–R17 owner-delegated); plan `v1372_donor_grant_reporting_pack_plan.md` approved 2026-12-31; all 8 slices built 2026-12-31; all SQL run (v1732, v1733, v1735–v1740, Admin v290); tenant probe clean; DR-01 found a stale view after save and a PMO finance approver locked out of /pm/* (fixed, report page now also at /donor-reports/<ref>, SQL v1740); **DR-01 passed in Chromium, Firefox and Edge** 2027-01-01; pushed with this commit (Admin efd4609) | [x] | [x] | [x] | [x] |
| 8 | Simulator for training buyers | Simulator (no Platform view, T10) | Paynow (team seat purchase) | PRD v1373 agreed 2027-01-01 (T1–T15, T6a, T9a); plan `v1373_simulator_training_buyers_plan.md` approved 2027-01-01 (menu for all Simulator users, qrcode added); all 9 slices built 2027-01-01 (SQL v1741–v1748, Admin v291; TB-01 gate written); all SQL run 2027-01-01 (fixes in v1741 plan_type rule, v1743 message keys); tenant probe clean; v1749 service-role grants added during the gate and run; TB-01 passed Chromium, Firefox and Edge 2027-01-01 (shared SelectField now passes id to the searchable picker); committed and pushed 2027-01-01 (d7af7e69, Admin 09ff728) | [x] | [x] | [x] | [x] |
| 9 | Accounting export | Platform, Simulator (practice ledger + file, A10) | Xero and Sage developer apps + test organisations | PRD v1374 written 2027-01-01 (A1–A15, A6a, A6b agreed); plan `v1374_accounting_export_plan.md` approved 2027-01-01 (one token key, all Simulator roles, Sage Business Cloud Accounting); all 9 slices built 2027-01-01 (SQL v1750–v1756, Admin v292, Edge Function ledger-connect + 4 worker handlers; AE-01 gate written); all SQL run 2027-01-01 plus gate fixes v1757–v1759 (Simulator practice projects could not be created; code generator repeated codes); tenant probe clean; module on with early-access overrides for the two gate organisations; **AE-01 passed Chromium / Firefox / Edge**; pushed 193792c4 (Admin 5ed0a0f) | [x] | [x] | [x] | [x] |
| 10 | Government pack | Platform, Simulator | — | Skipped by owner decision 2027-01-01 (GOV modules, gaps and functions not built; the 23 GOV registers stay empty shells) | — | — | — | — |
| 11 | Tracker sync (Jira / Azure DevOps) | Platform, Simulator (simulated tracker), Planner (tasks) | Jira Cloud and Azure DevOps test projects | PRD v1375 agreed 2027-01-01 (T1–T11); plan `v1375_tracker_sync_plan.md` approved 2027-01-01 (3 owner decisions); all slices built 2027-01-02 (SQL v1760–v1767, Admin v293, Edge Functions tracker-connect / tracker-hook, six tracker.* jobs); all SQL run 2027-01-02; module on with early-access overrides; tenant probe clean; **TS-01 passed Chromium / Firefox / Edge** (dev servers, perf as warnings); pushed with this commit | [x] | [x] | [x] | [x] |
| 12 | Forensic delay and claims | Platform, Simulator | — | [ ] | [ ] | [ ] | [ ] | [ ] |

### Questions each module PRD must settle (starting points, not decisions)

1. **Early warning:** which signals (float erosion, critical-path slippage trend, overdue milestones, open high risks, cost variance trend) and the look-ahead window; rule-based score vs AI narrative on top; default thresholds (Admin) vs organisation overrides.
2. **Lessons → risks:** how a lesson matches a new project (industry, project type, tags, meaning search); suggestions at project creation and on the risk register; a person confirms each candidate risk.
3. **Benefits after closure:** benefit owner after the project closes; measurement cadence and reminders (background job); who sees post-closure benefits (PMO, portfolio).
4. **Field capture:** which records (site diary, inspection, monitoring visit), photos and location, conflict handling when two people edit offline, storage limits on phones.
5. **On the move:** which approvals (record lifecycle, stage gates, change requests); mandatory justification on phone and in messages (rule 53); message provider choice; opt-in and privacy notice for sending project data to a messaging provider; allowance handling when used up.
6. **Portal evidence:** what external parties see (status, evidence files, invoices, donor reports); sign-off by the external party; guest access limits.
7. **Donor reporting:** report formats (results framework, grant financial report); multi-currency grants; publish through the portal (module 6).
8. **Training buyers:** instructor role and cohort model; what counts as competence; certificate rules; whether PMOs see Simulator results in Platform.
9. **Accounting export:** export vs two-way; which records (invoices, credit notes, actuals); account / tax code mapping; local ledgers via file format.
10. **Government pack:** which registers on top of the GOV catalogue; approval limits by value; procurement method rules; audit pack export. **Skipped (owner, 2027-01-01).**
11. **Tracker sync:** direction (one-way first?), which fields, conflict rules, how often (webhook vs background job).
12. **Delay and claims:** which analysis methods (as-planned vs as-built, time-impact analysis, windows); evidence links; claim document export.

## After module 12 — fix phase (D6)

- [ ] Fix `send-email` (caller and recipient checks)
- [ ] Fix the gate blockers recorded in `Documentation/Production_Readiness_Runs/2026-12-02_option_b_e2e_qa_report.md` §11.14–§11.16 (create-project time, double-click save, session-end save, Firefox PWA reload, crawl page problems)
- [ ] Decide production database size
- [ ] Switch all module flags on in the test environment; full gate in parts (`e2e/run-parts.mjs`)
- [ ] Owner decides which module flags go on at launch

## Review

_To be added when the programme completes._
