# v1373 — Simulator for training buyers: implementation plan

PRD: `projectprd/v1373_simulator_training_buyers_PRD.md` (T1–T15, T6a, T9a agreed 2027-01-01) · Programme: v1363 module 8 · Module code `sim_training_buyers` (Simulator only)

Status: **Draft for owner approval 2027-01-01.**

---

## 1. Approach

- **One permission path.** New tables have RLS on and no client grants; every read and write goes through `sim.tb_*` SECURITY DEFINER functions that check `sim.module_available('sim_training_buyers')`, the caller's role on the team (owner / instructor / learner) and return `pe_fail`-style answers rather than raising (same as modules 6–7).
- **Builds on team seats (T1).** `sim.team_subscriptions` / `sim.team_subscription_seats` stay the seat model; this module adds instructors, cohorts, assignments, certificates rules and payment on top. Corporate licence tables (v74/v77) are only locked (T12).
- **Visibility window (T4, T14).** A learner's work is visible to the team only between the seat's `claimed_at` and `revoked_at` / team end. One function `sim.tb_visible_window(team, user)` returns that window; every learner-data function filters by it.
- **Competence (T6, T6a).** One function `sim.tb_competence(user, role, from, to)` returns a level per competency from AI Assessor levels of mapped criteria over the best recent run-end assessments (run score fallback), and "competent overall". Used by the instructor view, the learner view, certificates and verification, so the rule lives in one place.
- **Certificates by the server (T7).** Run completion, run-end assessment and learning-path progress enqueue a background job (`sim_training.certificate_check`, dedupe per user); the job applies the rule and issues, or creates a "waiting for instructor" request when the learner's cohort requires it. Learners lose insert rights on `sim.certificates`.
- **Payments (T9, T9a).** Reuse the Planner pattern: the browser calls `paynow-initiate` with `metadata.product = 'sim_team'`; `paynow-webhook` gets a `sim_team` branch that calls one SQL function `public.sim_team_apply_payment(reference, amount, paynow_reference)` (service role only), which re-checks the catalogue price and creates / renews / adds seats idempotently. Business rules stay in SQL where they are tested.
- **Background jobs (rule 80):** `sim_training.certificate_check` (queued), `sim_training.remind` (daily, assignments due / overdue + renewal reminders + grace end), `sim_training.digest` (weekly instructor digest), `sim_training.invite` (queued invite emails). Emails go through the existing `portal.email` handler (to / subject / body / path). No new Edge Function; one webhook branch added to `paynow-webhook`.
- **Simulator only.** No Platform page, no Platform tables. Admin: Training Teams page + rubric competency field.

## 2. Data model (sim schema unless noted)

| Table | Purpose / key columns |
|---|---|
| `sim.training_settings` | System defaults row (`team_id IS NULL`): `min_seats` 5, `remind_days_before` 3, `renewal_remind_days` {14,3}, `grace_days` 14, `history_months` 12, `level_thresholds` {developing 2, competent 3, advanced 4}, `score_fallback_pct` 70. Admin-only writes. |
| `sim.team_subscription_seats` (+cols) | `revoked_at`, `invited_name`, `invite_sent_at`. |
| `sim.team_subscriptions` (+cols) | `starts_at`, `team_name`, `status` adds `grace` / `ended`, `history_until`. |
| `sim.training_instructors` | team, user (nullable until accepted), email, invited / active / removed, token. Owner is implicit (always instructor). |
| `sim.training_cohorts` | team, `cohort_reference` (display ID, Admin rule `SCOH`), name, start / end dates, `requires_confirmation`, audit columns, soft delete. |
| `sim.training_cohort_members` | cohort, seat (unique pair). |
| `sim.training_cohort_instructors` | cohort, instructor (unique pair). |
| `sim.training_assignments` | cohort, `assignment_reference` (display ID `SASG`), kind `path` / `scenario`, learning path id or scenario id + role, due date, pass mark, audit, soft delete. |
| `sim.training_assignment_reminders` | assignment, seat, kind (before / overdue), sent_at — "already sent" markers (idempotent jobs). |
| `sim.certificate_requests` | user, template, cohort, status waiting / approved / returned, decided_by, comment (mandatory on decide), certificate id when issued. |
| `sim.certificates` (+cols) | `status` valid / revoked, `revoked_at`, `revoked_by`, `revoke_reason`, `competency_levels` JSONB (snapshot at issue), `team_id`. Type check widened with `collaborative_session`. Learner insert policy dropped. |
| `sim.scenario_rubrics` (+col) | `competency_key` (nullable). |
| `sim.team_payments` | team, Paynow reference (unique), action buy / renew / add_seats, seats, cycle, amount, period start / end — the team's payment history (Admin list and owner page). |
| `public.subscription_plans` | `plan_type` check gains `sim_team`; two inactive rows (monthly / yearly per seat, price 0, `catalog_scope = 'simulator'`) — Admin sets prices before switching on. |

All new tables: RLS on, no client grants, `database_tables` rows, display-ID triggers where noted, Planner wall not needed (sim schema; `subscription_plans` already walled).

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: owner names an instructor, makes a cohort, sees learners (T1–T3, T13)
- [x] SQL foundation: settings, instructors, cohorts, members, cohort instructors, seat / team columns, RLS, registry rows, display-ID triggers.
- [x] Functions: `tb_my_teams`, `tb_team_get`, `tb_instructor_invite` / `accept` / `remove`, `tb_cohort_save` / `delete` / `get`, `tb_cohort_set_members`, `tb_learners(team, cohort)` (progress, last activity, best score, certificates — window-filtered).
- [x] Menu: `sim_training_team` "Training team" (`module_code`), catalogue + grants to the five sim roles + placement (rule 75); route `/simulator/practice-training-team` (unscoped practice path, PE-01 lesson).
- [x] Page `TrainingTeamPage` (tabs Cohorts · Learners · Assignments · Seats · Certificates to confirm; Table-List default, search, sort, row numbers, icon actions); routed `CohortPage` create / view / edit with Audit tab; instructor accept page.
- [x] Non-owners / non-instructors opening the page see "You do not run a training team" with **Buy team seats** (slice 6).

### Slice 2 — Learner detail and competence (T4, T6, T6a)
- [x] `scenario_rubrics.competency_key`; seed mapping for existing rubrics by name match (report of unmatched for Admin).
- [x] `tb_competence`, `tb_learner_detail(team, seat)` (runs, scores by competency, Assessor level / reason / evidence per criterion — window-filtered).
- [x] Routed `LearnerPage` (instructor view) with export; learner's own "My competence" card on the Simulator dashboard.
- [x] Notice on the seat claim page and learner dashboard: "Your team's instructors can see your results while you hold this seat."

### Slice 3 — Assignments and reminders (T5)
- [x] `training_assignments`, reminders markers; `tb_assignment_save` / `delete`, `tb_assignment_status` (done = path complete or finished run ≥ pass mark).
- [x] Routed `AssignmentPage` with Audit tab; Assignments tab; learner widget "Set by your instructor" on dashboard and Learning page.
- [x] Jobs `sim_training.remind` (daily: N days before due, once overdue; in-app + email) and `sim_training.digest` (weekly instructor digest); messages in `background_job_messages`.

### Slice 4 — Certificates by the server (T7, T12)
- [x] Widen type check; drop learner insert policy; add status / revoke / snapshot columns.
- [x] `sim.tb_certificate_check(user)` (rule: learning path 100% + competent overall, or template pass mark; collaborative template unchanged), job `sim_training.certificate_check`, enqueue triggers on run completed / run-end assessment / path progress.
- [x] `certificate_requests` + `tb_certificate_decide(request, approve, comment)` (comment mandatory, rule 53); "Certificates to confirm" tab; cohort setting "Instructor confirms".
- [x] `tb_certificate_revoke(cert, reason)`; replace `issueCertificateIfEligible` / `issueCollaborativeCertificateIfEligible` callers with the server path; delete the client insert code.
- [x] Repair `CertificateAdmin.jsx` to real columns if routed and reachable, else delete it (rule 78).

### Slice 5 — Verification and PDF (T8)
- [x] `sim.tb_verify_certificate(number)` SECURITY DEFINER, granted to `anon`, returns only title, learner name, issue date, status, competency levels.
- [x] Public route `/verify/:number` in the Simulator (no sign-in, theme-aware, PWA-friendly).
- [x] Certificate PDF through the shared export engine with verify link and QR code (adds the `qrcode` npm package, MIT — §5).

### Slice 6 — Buying, renewing and adding seats (T9, T9a, T14)
- [x] Catalogue: `sim_team` plan type + two inactive rows; `sim.team_payments`.
- [x] `public.sim_team_apply_payment` (service role): price check (seats × catalogue price; add seats = pro rata remaining months), create team (buyer = owner) / renew (extend from expiry) / add seats; idempotent on Paynow reference.
- [x] `paynow-webhook`: `sim_team` branch → RPC; `paynow-initiate` unchanged.
- [x] Routed `BuyTeamSeatsPage` (seats ≥ minimum, monthly / yearly, live price, amount shorthand rule 36) and Renew / Add seats on the Seats tab; payment history.
- [x] Expiry: daily job sets `grace` (read-only: no new invites, assignments or runs on team seats) and `ended` (seats end, `history_until` = +12 months); renewal reminders 14 / 3 days.
- [x] Seat revoke sets `revoked_at`; revoked seat reusable at once.

### Slice 7 — Invites, single and bulk (T15)
- [x] `tb_invite(team, email, name, cohorts)` replaces client-sent invites; job `sim_training.invite` sends through `portal.email`.
- [x] Bulk upload: template download in CSV / Excel / JSON with legend (rule 71); multi-step page upload → check (seats left, bad emails, duplicates, unknown cohorts) → confirm; `tb_invite_bulk(rows)`.

### Slice 8 — Admin (T11, T6a) — Admin repo
- [x] Permissions `system.training_teams.view` / `.edit`; `public.admin_training_defaults` / `set_defaults`, `admin_training_teams` (no learner names / results), `admin_training_team_adjust(team, extend_to, add_seats, reason)`; audited.
- [x] Extend `admin_sim_ai_upsert_criterion` to accept `competency_key`; competency picker in `AiAssessorScenarioPage`.
- [x] ID rules `sim.training_cohorts` (SCOH) and `sim.training_assignments` (SASG).
- [x] Training Teams page + nav entry + field help; CLAUDE.md narrow exception (both repos).

### Slice 9 — Exports, locks, help, tests, seed, gate, docs
- [x] Exports: cohort results list (rule 38 formats, `#` column), learner record export (rule 38.1 tables).
- [x] Lock v74/v77 tables: RLS on, no client grants (they hold no rows used by live code).
- [x] Field help for every new field (Simulator `sim.*` keys aliased where a Platform row exists; Admin `admin.*` keys).
- [x] SQL tests (one rolled-back block): owner / instructor / learner / outsider; window filter; competence levels; assignment done; certificate auto vs confirm; revoke; verify; payment buy / renew / add seats idempotent and price-checked; module off.
- [x] Unit tests: services (price, pro rata, competence labels, bulk parse) and pages.
- [x] Seed (rule 18.2): a sample team, two cohorts and an assignment on the first sim user found (skip if none); blank references.
- [x] Tenant probe list; checks (`check-tenant-rls`, `check-background-jobs`, `check-field-help`, `check-native-date-inputs`, `check-shared-drift`, unreachable, JSX names).
- [x] Gate `e2e/scenarios/TB-01-training-buyers.spec.js` (Chromium, Firefox, Edge; `E2E_PERF_MODE=warn`): team made by service key (payment path covered by SQL tests) → owner names instructor → cohort → assignment → learner sees it → run completion simulated → certificate issued → public verify page shows Valid → revoke shows Revoked.
- [x] Docs: guide `Documentation/Simulator_Training_Teams_Guide_v1373.md`, taxonomy (additive), placement doc, plan review, programme plan row.

## 4. Menus and placement (proposed)

| Menu code | Label | Route | Placement |
|---|---|---|---|
| `sim_training_team` | Training team | `/simulator/practice-training-team` | Simulator sidebar, section beside Learning / Certificates (exact section from `menu_slots` at build), all five sim roles, `module_code = sim_training_buyers` |

Public `/verify/:number` and `/simulator/practice-training-team/buy` have no menu item.

## 5. Owner decisions on the plan (2027-01-01)

1. **Menu visibility (T13) — agreed: all Simulator users.** Sidebar items are granted by role, and "team owner / instructor" is not a role. Proposal: grant "Training team" to all Simulator roles (module-gated); people without a team see a short page with **Buy team seats**. This also gives buyers an entry point. *(Alternative: a new data-driven menu condition — larger change.)*
2. **New dependency — agreed:** `qrcode` (MIT, small) in `packages/shared` for the certificate QR code.
3. **Prices (owner action):** the two catalogue rows are seeded inactive at 0; you set per-seat prices in Admin's plan catalogue before switching the module on.

## 6. Run order (numbers fixed at build: monorepo next free after v1740, Admin after v290)

| # | Repo | File | What it does |
|---|---|---|---|
| 1 | monorepo | `v1741_sim_training_foundation.sql` | Tables, columns, RLS, registry, triggers, catalogue rows, type check, certificate policy change, v74/v77 locks |
| 2 | monorepo | `v1742_sim_training_functions.sql` | `tb_*` functions, competence, certificates, verify, payment apply |
| 3 | monorepo | `v1743_sim_training_jobs.sql` | Job registration, messages, enqueue triggers |
| 4 | monorepo | `v1744_sim_training_menus.sql` | Menu, grants, placement |
| 5 | monorepo | `v1746_sim_training_field_help.sql` | Field help |
| 6 | Admin | `v291_training_teams_admin.sql` | Permissions, defaults + team RPCs, rubric competency, ID rules, nav, field help |
| 7 | monorepo | `v1745_sim_training_rubric_mapping.sql` | Seeds criterion → competency mapping by name |
| 8 | monorepo | `v1747_sim_training_seed.sql` | Sample team / cohorts / assignment |
| 9 | monorepo | `v1748_sim_training_tests.sql` | Rolled-back SQL tests |
| 9a | monorepo | `v1749_sim_training_service_role_grants.sql` | Added during the gate: service-role access to the team, certificate and training tables (v1741 locked them from anon / authenticated but never granted service_role, as v1724 does). Needed by TB-01 setup; users are unchanged |
| 10 | — | Secret `SIMULATOR_SITE_URL`; deploy `paynow-webhook` (sim_team branch) and `background-job-worker` (`sim_training.email` handler) | Edge Functions |
| 10a | — | Admin plan catalogue: per-seat prices on the two `sim_team` rows, make them active; then switch `module.sim_training_buyers` on | Owner |
| 11 | — | Tenant probe; v1452 menu audit | |
| 12 | — | TB-01 in Chromium, Firefox and Edge | |

## 7. Review

Built 2027-01-01, all slices. The owner runs the SQL (§6). Numbers: monorepo v1741–v1748, Admin v291. The rubric mapping was written first and took v1745, so the help file is v1746. Run them in the §6 order.

**What was built**
- SQL: 10 new sim tables plus team / seat / certificate columns, RLS on with explicit REVOKEs (so check-tenant-rls can see them), registry rows, SCOH / SASG display-ID triggers, the `sim_team` catalogue rows (inactive, price 0), a wider certificate type check, the learner insert policy dropped, and the v74/v77 tables locked.
- `sim.tb_*` functions (v1742): teams, instructors, invites (single, bulk, resend, revoke), cohorts, learners and learner detail (filtered to the seat window), assignments, My training, competence, certificate check / decide / revoke, my certificate, public verify (`anon`), price quote, `public.sim_team_apply_payment` (service role, price-checked, idempotent on the Paynow reference), and expiry.
- Jobs (v1743): `sim_training.certificate_check`, `.remind` (with expiry and renewal reminders), `.digest`, and `.email` (handler `handlers/sim_training.email.js`). `paynow-webhook` has a `sim_team` branch.
- Menu (v1744): `sim_training_team` in Home for pm, team and the Donor Reports placement keys. The Certificate Administration row is hidden, and the old `invite_team_seat` RPC is revoked from clients.
- Shared pages in `packages/ui/src/simTraining/`: Training team, cohort, assignment, learner, buy, bulk invite, instructor accept, My training, certificate, verify, plus the "Set by your instructor" card on the Simulator dashboard and Learning page. The service is `packages/shared/src/simTraining/trainingService.js`. Routes are in `PmisGapRoutes.jsx`.
- Removed (rule 78): `TeamSeatsDashboard.jsx` and `admin/CertificateAdmin.jsx` (their routes redirect), the client certificate insert code in `certificateEligibilityService.js`, and the unused functions in `simTeamSeatService.js`.
- Admin v291: Training Teams page (Teams · Defaults · Audit), services and tests, nav entry, a competency picker on the AI Assessor scenario page, ID rules and field help. The CLAUDE.md narrow exception is added in both repos.
- Docs: guide `Documentation/Simulator_Training_Teams_Guide_v1373.md`, taxonomy §36 (additive), and a row in the placement doc's §3. The tenant probe lists the 11 new sim tables. The gate `e2e/scenarios/TB-01-training-buyers.spec.js` is added to the three scenario projects.

**Checks run**
- SQL harness (local Postgres with stubs): v1741, v1742, v1743, v1745, v1747 and v1748 apply. T1–T12 pass with and without the seed.
- Unit tests: UI pages 10/10, shared service, worker handler, Simulator seat service, and the team-seat / collaborative flows (11 tests). Admin service 6/6.
- Builds: Simulator `vite build`; Admin `@nidus-admin/system` and `@nidus-admin/ai`.
- Scripts: check-native-date-inputs, check-background-jobs, check-shared-drift --enforce, check-field-help (no gaps in this module) and find-unreachable (no new files). Admin field-help and date checks also pass.

**Deviations and notes**
- TB-01 inserts the certificate with the service key, standing in for the certificate job, because meeting the real award rule needs a whole learning path. SQL tests T6–T8 cover the award rules.
- TB-01 needs the module flag switched on in Admin first, because the gate cannot write `admin.feature_flags`.
- Findings in other sessions' code, not this module: `v1696_help_centre_foundation.sql` trips check-tenant-rls; `packages/ui/src/migration/*` has raw labels (check-field-help); `apps/simulator/src/services/helpService.js` is unreachable; Admin ScopePackDetailPage and ApiUsagePage have raw labels.
- Pre-existing lint errors remain in `simulator-app/Dashboard.jsx` (a function used before it is declared) and `LearningPathDashboard.jsx` (a `window.location` assignment). They were left as found (rule 32).

**Gate result (2027-01-01):** all SQL run (v1741–v1749, Admin v291), secret set, functions redeployed, prices set, module on, tenant probe clean, v1452 audit run. TB-01 passed in Chromium, Firefox and Edge (dev servers, `E2E_SERVE=dev`, perf mode warn). Found and fixed during the gate:
- v1749: the service role had no access to the training tables (see §6 row 9a).
- Shared `SelectField` did not pass `id` to the searchable picker, so a `<label htmlFor>` named nothing (screen readers too) whenever the list is searchable. `SelectField` now passes `id` to `SearchableSelect`, which puts it on the trigger button. Select tests 17/17.
- TB-01 picked `getByRole('option').first()`, which matched a hidden native `<option>`; it now looks inside the open listbox.

**Committed and pushed 2027-01-01:** monorepo d7af7e69, Admin 09ff728. Module 8 complete.
