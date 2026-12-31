# Donor and grant reporting pack — Guide (v1372)

Add-on module `donor_reporting` (module 7 of v1363). PRD `projectprd/v1372_donor_grant_reporting_pack_PRD.md`, plan `projectplan/v1372_donor_grant_reporting_pack_plan.md`.

## What it does

- **Reports built from the registers.** Each grant in the NGO Grants register can be set up for donor reporting. A report takes the grant's budget lines and the chosen Results Framework indicators, so the team enters only this period's figures and the written sections.
- **Grant set-up.** Pick the report template, the grant and spending currencies, the finance approver, the grant manager, the grant dates and the indicators. For each indicator, choose whether the periods **add up** (counts such as people trained) or show the **latest value** (a rate or level). Reporting periods follow the template's frequency (6 months by default). One period's due date can be moved on the calendar.
- **Figures worked out for you.** To-date totals (opening value + earlier approved periods + this period), spending converted to the grant currency, percent spent and percent achieved. A budget line spent more than the variance threshold (10 points by default) ahead of the time gone by needs a short note.
- **Exchange rate.** When the two currencies differ, the report uses the stored rate for the period end, if there is one. A different rate needs a reason.
- **Written sections.** Summary, progress, lessons and plans (the template decides which), people reached by women, men, girls and boys (and how many have a disability), and a donor note for each open high risk.
- **Annexes.** Up to 20 files per report, each up to 25 MB.
- **Two sign-offs (rule 53).** After submission the report is read-only. The project manager signs off results and narrative. The finance approver, or a PMO admin, signs off the figures. Two different people must sign, each with a comment. Either can return the report to draft with a comment.
- **On approval** the copy the donor sees is kept, the period is marked reported, and the registers move on: the Grants register's spent, burn rate, budget-line spend and reports submitted, and each indicator's current value and achievement.
- **Corrections.** A PMO admin can open the next version of an approved report, with a reason. It needs both sign-offs again. On approval only the difference reaches the registers, and the old version is marked replaced.
- **Publish to the portal.** An approved report can be published once to each of the project's client / donor portals (v1371). Guests read it in the Reports section and can export it or download the donor workbook. Sign-off names and comments are not sent to guests.
- **Exports.** Word, PDF, PowerPoint, Excel, CSV, XML, JSON and Print with tables (rule 38.1), plus a **donor workbook** (Excel: summary, results, financial and people sheets).
- **Reminders.** The project manager and grant manager are reminded 14 days before a report is due (by default) and once when it is overdue. The Grants register shows Next Report Due and Reports Overdue.

## Who can do what

| Person | Can |
|---|---|
| Project manager | Set up grants, start, fill in and submit reports, sign off results |
| Finance approver (chosen on the set-up) | Sign off the figures |
| PMO admin | Sign off the figures, open corrections, templates, organisation settings, overview |
| Other project members | Read reports; fill in figures on a draft |
| Programme / portfolio managers, account owner, executives | Overview |
| Portal guests | Read published reports, export them |

## Where people find it

| Page | Who | Where |
|---|---|---|
| Donor Reports (tabs: Reports · Grant set-up · Calendar) | Project team | Footer Reports, after Status updates — `/pm/reporting/donor-reports` |
| Grant set-up | Project manager | Grant set-up tab — `/pm/reporting/donor-reports/grants/<grant>` |
| Report (sign-off, correction, publish, workbook, Audit details) | Project team, finance approver | Reports or Calendar tab, the sign-off notice, or a row on the PMO overview — `/donor-reports/<report reference>` (opens for every role, so a PMO admin finance approver can sign; the older `/pm/reporting/donor-reports/<report reference>` still works) |
| Donor Report Templates | PMO admin | PMO Administration, beside Client Portals — `/pmo/admin/donor-report-templates` |
| Donor Reporting Overview (+ organisation settings) | PMO admin, programme / portfolio managers | 9 Money & Resources — `/pmo/oversight/donor-reporting` |
| Donor Reporting Defaults | Admin super / system admin | Admin › System — `/system/donor-reporting-defaults` |

The menus show only when the organisation has the module (Admin › System › Modules).

## Templates

The system template **Standard donor report** (Summary, Results, Financial report, People reached, Progress and challenges, Risks, Lessons learned, Plans for the next period, Annexes; every 6 months) can only be copied. An organisation's copy can change its sections (add written sections freely; every other type appears at most once), their order, the frequency (1–12 months) and the days to submit (1–120, or the organisation's default). A report keeps the sections it was started with.

## Settings and who sets them

Admin sets the system defaults (Donor Reporting Defaults). A PMO admin can set their organisation's own values on the overview page, or go back to the system defaults.

| Setting | Default | Range |
|---|---|---|
| Remind before due | 14 days | 1–60 |
| Variance threshold | 10 points | 1–100 |
| Days to submit (when the template has none) | 30 days | 1–120 |

## Owner setup (one time)

1. Run SQL in order: `SQL/v1732_donor_reporting_foundation.sql` → `v1733_donor_reporting_functions.sql` → `v1735_donor_reporting_jobs.sql` → `v1736_donor_reporting_menus.sql` → `v1737_donor_reporting_field_help.sql`, then Admin `E:\project-nidus-admin\SQL\v290_donor_reporting_admin.sql`, then `SQL/v1738_donor_reporting_seed.sql` (sample), then re-run `SQL/v1251_planner_table_wall.sql`, then `SQL/v1739_donor_reporting_tests.sql` (runs inside BEGIN … ROLLBACK; every test should print PASS or a SKIP with its reason). `v1734` is a module 6 fix, not part of this module.
2. No Edge Function changes. Reminder emails use the existing `portal.email` handler.
3. Switch the module on for an organisation in Admin › System › Modules.

Background job (rule 80): `donor_reporting.remind` (daily 08:00, organisation time).

Annexes are stored in the private Storage bucket `donor-report-annexes`, under `<platform|simulator>/<project id>/<report id>/<file>`.

Sample data (v1738): the NGO sample grant "SWRL – Northern Development Fund" on project SEED334-PRJ-08 gets a set-up with four indicators, six-monthly periods from April 2026 and an approved report for April – September 2026. There is no Simulator sample: the NGO samples are Platform only.

## Simulator

- Pages: `/simulator/practice-donor-reports` and `/simulator/practice-donor-report-templates` (unscoped practice addresses, so a learner who also holds a PMO role is not blocked).
- A rule-based **practice donor** decides each submitted report straight away. It returns the report with reasons when a written section is under 50 characters or no indicator is reported; otherwise it accepts it and the practice registers move on. No emails are sent.

## Technical notes

- Logic lives in `public.*` / `sim.*` functions created from one template per schema (`donor_*` for the app, `dr_*` internal). Functions return `{ ok: false, reason }` rather than raising.
- The donor_* tables have row-level security and no client grants: every read and write goes through the SECURITY DEFINER functions, which check membership and the module (rule 81).
- Shared pages are in `packages/ui/src/donorReporting/`, and the service in `packages/shared/src/donorReporting/`. Both apps render them. The guest portal shows published donor reports with `DonorReportView`.
- Report references come from Admin ID generation (`DRP-…`, Simulator `SDRP-…`); report URLs use them (rule 16.1). Grant set-up URLs use the grant's display ID.
- Known limitation: achievement is value ÷ target, so a lower-is-better indicator (e.g. average distance to water) shows over 100%. Pick "latest value" and read the figure, or track such indicators outside the donor report for now.
