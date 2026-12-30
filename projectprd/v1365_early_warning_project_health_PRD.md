# v1365 — Early-warning project health (module 1, `early_warning`) — PRD

Status: **Agreed with the owner 2026-12-30 (E1–E12). Next: implementation plan v1365.** (programme v1363, module 1, D2).
Programme: `projectprd/v1363_differentiator_modules_programme_PRD.md` · Step 0: `Documentation/Module_Access_Foundation_Guide.md`

## a) Problem statement

Project managers and PMOs usually learn that a project is in trouble when a milestone has already slipped or the budget is already spent. Status reports are written by hand and tend to stay green until the project turns red. Nidus already holds the data that shows drift weeks earlier: float being used up, tasks finishing later than their baseline, overdue milestones, high risks left open, and cost and schedule performance trending down. Nothing watches those trends for the user or tells anyone in time.

What exists today (facts from the codebase, 2026-12-30):

| Existing piece | What it does | Gap for early warning |
|---|---|---|
| Plan Health (`plan_health_scores`, `calculate_plan_health`, SQL v453; Simulator v461; screen `packages/planning/.../health/PlanHealthDashboard.jsx`) | 10-part plan **quality** score (logic, dependencies, milestones, baseline, risk, …), recalculated **by hand**, history of 10 | Measures how well the plan is built, not whether delivery is drifting; no trend, no automatic run, no warning to anyone |
| Confidence forecasts (`plan_confidence_forecasts`, v457) | Hand-entered optimistic / likely / pessimistic dates | Manual opinion, not a measured signal |
| Planning Intelligence findings / Recovery options (M1 / M8) | Rule findings on plan structure; recovery options | Structure checks, not delivery trend |
| Collision alerts (`plan_collision_alerts`, v459) | Cross-project resource and milestone clashes | Portfolio clashes, not single-project drift |
| EVM snapshots (`project_evm_snapshots`, v418; job `evm.period_snapshots`, v1563) | Monthly PV / EV / AC per project (Platform and Simulator) | Data exists; no CPI / SPI trend warning |
| Scheduled health reports (`scheduled_health_reports`, jobs `reports.health_due` / `reports.health_send`, v1563) | Emails a status report on a schedule | Reports state; does not detect drift |
| Task schedule fields (`tasks`: `baseline_start_date`, `baseline_end_date`, `slack_days`, `is_critical_path`, `is_milestone`, early/late dates; Simulator `sim.practice_tasks`) | Schedule calculation | Per-moment values; no history of float or slippage |
| Notifications (`notifications` table, daily digest jobs) | In-app and digest messages | Available as a delivery channel |
| Background jobs (rule 80) | One catalogue, one tick | Available for a scheduled scan |

## b) Solution (summary)

The module adds a nightly check, plus "Check now", that measures twelve signals per active project. Each measurement is stored daily. Rules with three layers of thresholds turn the measurements into warnings with reasons and next steps, and into one level per project. The PM is notified at once; the PMO gets a digest. The module adds a project page, a PMO page and a badge. It reuses existing tables (tasks, baselines, milestones, risks, EVM snapshots, notifications, background jobs, housekeeping) and runs the same in Platform and Simulator (with learning tips), and in Planner (schedule and activity only).

## c) User stories

1. As a project manager, I see my project's early-warning level (On track / Watch / At risk) on the project dashboard and in the project list.
2. As a project manager, I open the project's Early Warning page and see each open warning with a plain reason and a suggested next step.
3. As a project manager, I see a trend chart for each signal over the last weeks, so I can tell drift from a one-off.
4. As a project manager, I am notified in the app when my project's level worsens or a new At risk warning appears, and I am not notified again for the same warning.
5. As a project manager, I acknowledge a warning with a required note saying what is being done; it stops notifying but stays visible.
6. As a project manager, I press "Check now" after re-planning and see the warnings update (up to 5 times a day).
7. As a project manager, I tune the thresholds for my project, or switch a signal off, on the Thresholds tab.
8. As a PMO admin or account owner, I set my organisation's thresholds and switch signals on or off.
9. As a PMO admin or programme / portfolio manager, I see every project by level on the Early Warning overview and click a count to open those projects.
10. As a PMO admin or programme / portfolio manager, I receive a digest of projects whose level changed, by in-app notification and email, according to my notification preferences.
11. As a PMO admin, I see each project's acknowledgements and notes, and the Audit tab of each warning.
12. As a project manager, I see "Not measured" with a fix hint for signals that lack data, and a Watch warning if my project in delivery has no baseline.
13. As a project manager, I press "Explain" to get a short AI summary of the warnings, which uses my organisation's AI credits.
14. As a Project Planner user, I see the Early Warning page for my project with schedule and activity signals only.
15. As a Simulator learner, I see the same warnings on my practice project, each with a "What a PM would do" learning tip.
16. As an Admin user, I set the system default thresholds, with a reason that is audited.
17. As an organisation without the module (switched off, or not in my plan), I see no Early Warning menus, badges or pages, and its server functions refuse to run.
18. As an Admin user, I change how long the measurements are kept (default 2 years).

## d) Implementation decisions

Settled in the programme (v1363), apply here:

- Module code `early_warning`; apps Platform, Simulator and Project Planner (Planner: **schedule signals only**, D4).
- Ships switched off behind `module.early_warning`; plan-gated (paid plans to start); RPCs check `module_available` (D6, D7, Step 0).
- Tests first; one new end-to-end test added to the gate; field help, menu catalogue + placement, taxonomy (D5).

Decisions for this module (interview, one question at a time):

| # | Decision | Answer |
|---|---|---|
| E1 | Relationship to the existing Plan Health score | **Separate module that reuses data.** Early warning is its own forward-looking check: it runs on a schedule by itself, watches trends and raises warnings. It reads the same tables. Plan Health (plan quality, recalculated by hand) stays as it is; each links to the other. |
| E2 | Which signals are in the first version | **All four groups.** Schedule: float being used up on critical and near-critical work, slippage against baseline, milestones due soon with work not started, overdue milestones. Risk: high risks past their review or response date, rising risk scores, a surge of new high risks. Cost: CPI / SPI below a threshold or falling, forecast cost above budget (projects with EVM data only). Activity: a project going quiet (no task updates, status reports or issue activity for a set number of days). Planner gets the schedule and activity signals only (D4). |
| E3 | How results are expressed (warnings, score, AI summary) | **Rule-based warnings plus one overall level, AI optional.** Each signal past its threshold becomes a warning with a plain reason and a suggested next step. The project gets one level: On track / Watch / At risk. An optional "Explain" button writes a short AI summary that uses the organisation's AI credits. Levels and warnings never depend on AI. Each signal is measured daily and stored per project, so trends can be computed. |
| E4 | Who sets the thresholds | **Three layers: Admin, organisation, project.** Admin sets system defaults (reason required, audited). A PMO admin or account owner can change them for the organisation or switch a signal off. A project manager can tune them for their own project. The most specific setting wins. |
| E5 | Who is warned, and how | **The PM is told at once; the PMO gets a digest.** The project manager gets an in-app notification when the level worsens (On track → Watch → At risk) or a new "At risk" warning appears. PMO admins and programme / portfolio managers get a digest of projects whose level changed. Email follows each person's existing notification preferences. The same open warning is never sent twice. |
| E6 | Where it appears in the apps | **A project page, a PMO page and a badge.** (1) A project "Early Warning" page: the level, open warnings with reason and next step, a trend chart per signal, and a thresholds tab for the PM. (2) A PMO / portfolio "Early Warning" overview listing all projects by level, with clickable counts (rule 64). (3) A small level badge on the project dashboard and project list. Two new menu items, set up through the catalogue and placements (rule 75) with `module_code = 'early_warning'`. Planner gets the project page only. |
| E7 | What people can do with a warning | **Acknowledge with a note; warnings close on their own.** A warning closes by itself when its signal recovers. The PM can acknowledge it with a required note. An acknowledged warning stays visible and still counts toward the level, but sends no more notifications. Every acknowledgement is kept for the PMO and the Audit tab. |
| E8 | When the check runs | **Nightly, plus a "Check now" button.** One background job (rule 80, time basis `organisation`) checks every active project of organisations that have the module, once a night in the organisation's time zone, and stores that day's measurements. The project page has a "Check now" button, limited to a few runs a day per project, for use after a re-plan. Closed, on-hold and archived projects are skipped. |
| E9 | How it works in the Simulator | **The same engine, plus learning tips.** Practice projects (`sim` schema) get the same signals, levels, pages, nightly run and "Check now". Each warning also shows a short "What a PM would do" tip. No scenario-injected drift: that belongs to module 8 (training buyers). |
| E10 | What happens when data is missing (no baseline, no EVM, no risks) | **"Not measured", plus one "Watch" hint.** A signal without the data it needs shows "Not measured" and how to fix it (e.g. "Set a baseline to track slippage"). Missing data never makes a project At risk. A project in delivery with no baseline gets one Watch warning ("No baseline — slippage can't be tracked"). |
| E11 | How long daily measurements and closed warnings are kept | **Two years, adjustable in Admin.** The existing housekeeping job deletes older rows through a retention target (v1352 slice 3). Admin can change the period. |

### Starting thresholds (E12 — agreed as proposed)

All values are Admin defaults. An organisation and a project can override them (E4).

| Signal | Group | Watch when | At risk when | Needs |
|---|---|---|---|---|
| Critical-path float | Schedule | lowest float on critical / near-critical work ≤ 10 working days, or fell ≥ 5 days in 14 days | ≤ 3 days or negative | Schedule calculated |
| Slippage against baseline | Schedule | forecast finish of open baselined tasks ≥ 5 % of their duration late, or the trend is worse over 14 days | ≥ 15 % late, or the project finish is past its baseline | Baseline |
| Milestones due, work not started | Schedule | a milestone due within 14 days has a predecessor not started | within 7 days | Dated milestones |
| Overdue milestones | Schedule | 1 milestone past its date, not complete | 2 or more, or 1 overdue more than 14 days | Dated milestones |
| No baseline (E10) | Schedule | project in delivery with no baseline | — | — |
| High risks past review / response date | Risk | 1 or more | 3 or more | Risk register |
| Rising risk exposure | Risk | total score of open risks up ≥ 20 % in 30 days | up ≥ 50 % | Risk register |
| New high risks | Risk | 3 or more new high risks in 14 days | 5 or more | Risk register |
| Cost performance (CPI) | Cost | latest CPI < 0.95, or falling over 3 periods | < 0.85 | EVM snapshots |
| Schedule performance (SPI) | Cost | latest SPI < 0.95, or falling over 3 periods | < 0.85 | EVM snapshots |
| Forecast cost at completion | Cost | EAC (BAC ÷ CPI) > budget by ≥ 5 % | ≥ 10 % | EVM snapshots + budget |
| Project gone quiet | Activity | no task update, status report or issue activity for 14 days | 28 days | — |

**Level:** At risk if any signal is At risk. Watch if any signal is Watch. Otherwise On track. "Check now" is limited to **5 runs per project per day**.

## e) Testing decisions

- **Tests first (D5).** Each signal's rule is a pure function: measurement + thresholds → result, reason, next step. It has unit tests for On track / Watch / At risk / Not measured and for the trend cases.
- **SQL tests (rolled back):**
  - the nightly run and "Check now" store one measurement per project, signal and day (idempotent);
  - a warning opens, is not sent twice, closes when the signal recovers, and keeps its acknowledgement;
  - the most specific threshold wins (Admin → organisation → project);
  - the module switch, plan and early access are respected (`module_available`);
  - tenant isolation: a user of another organisation reads 0 rows (rule 81, tenant probe list);
  - the "Check now" limit holds;
  - Planner projects get schedule and activity signals only.
- **Simulator parity:** the same SQL tests run against the `sim` tables. Learning tips appear only in the Simulator.
- **UI tests:**
  - the project page, the PMO page and the badge render each level;
  - acknowledging requires a note;
  - PMO counts are clickable (rule 64);
  - light / dark mode;
  - field help on every threshold input (rule 76).
- **End-to-end test (D5):** one new gate test. An early-access organisation's project with a slipping baselined task shows Watch / At risk after "Check now", the PM acknowledges the warning, and the PMO page lists the project. It runs on its own when the module is finished.
- **Done when:** all of the above pass, the owner has run the SQL, field help, menu catalogue + placement and taxonomy are done, and the work is committed when asked.

## f) Out of scope

- Changing or replacing Plan Health, confidence forecasts, Planning Intelligence or collision alerts (E1).
- AI deciding levels or warnings. AI is only the optional "Explain" text (E3).
- Signals not listed in E2: resources / over-allocation, quality defects, benefits, stakeholder sentiment.
- Scenario-injected drift in the Simulator (module 8, E9).
- Cross-project or programme-level roll-up warnings beyond the PMO list of projects.
- Real-time checks on every change (E8).
- Sending warnings by WhatsApp / SMS (module 5 will add that channel).
- Prices (programme D7).

## g) Further notes

- Next document number taken: v1364 belongs to another session's landing-page work; this module is v1365 (PRD and plan share the number).
