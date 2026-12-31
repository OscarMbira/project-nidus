# v1372 — Donor and grant reporting pack (PRD)

**Programme:** v1363 differentiator modules, module 7 · **Module code:** `donor_reporting` (already in the module catalogue, SQL v1684, apps Platform + Simulator) · **Status:** Decisions agreed 2026-12-31 (R1–R6 answered by the owner; R7–R17 the recommended options, by owner instruction "go with your recommendations for the remaining ones"); awaiting owner review of this PRD · **Date:** 2026-12-31

Apps (programme D4): Platform and Simulator. Planner is not in scope. Admin holds two system defaults (reason required, audited).

---

## Facts found in the codebase (not decisions)

- **NGO / Development registers already exist** (register engine, SQL v1429–v1432, sample records v1430 / v1432). They are system register definitions; the Simulator reads the same definitions.
  - Grant Register (`ngo_grant_register`, 26 fields): reference, donor, dates, amount requested / awarded, received from donor, spent, burn rate (calculated), Budget Lines table (Budget Line | Budget | Spent), next report due, reports submitted / overdue, audit fields.
  - Donor Register, Funding Agreements (reporting terms), Programme Overview (budget, reach, women %), Programme Milestones.
  - Logical Framework (`ngo_logical_framework`): result code, level (goal / outcome / output / activity group), contributes to, indicators table (indicator, baseline, target, means of verification), assumptions, risks, version.
  - Results Framework (`ngo_results_framework`): indicator code, result level, linked result, unit, disaggregation, baseline, end target, current value, achievement % (calculated), data source, method, frequency, data quality rating.
  - M&E Tracking, Partner Register (sub-grants), Impact Assessment, Programme Closeout.
- Values sit in `local_register_records.field_values` (JSONB). Indicator progress is one current value per indicator; there is no history by reporting period.
- `currency_exchange_rates` exists in `public` and `sim` (SQL v1581, billing).
- Module 6 (v1371) publishes portal reports of kind `highlight` (snapshot) or `file` (PDF) to guests, with guest emails (`portal.email`).
- Shared record export engine (rule 38.1) and the highlight report pages exist for Word / PDF / PowerPoint / Excel output.

## a) Problem statement

NGO and development teams report to each donor every quarter or half-year. Today they rebuild each report by hand: they copy indicator figures out of spreadsheets, add up spending per budget line, convert currencies, and paste it all into the donor's layout. Nidus already holds the grant, the logframe and the results framework as registers, but:

- indicators keep only one current value, so nobody can see what was achieved *in a period*;
- spending per budget line is typed once on the grant, not per period;
- nothing ties a report to a grant, a period, a donor's format or an approval;
- reports are not shared with donors through the portal built in module 6.

The result is slow, error-prone reporting, late submissions and no history a donor or auditor can trust.

## b) Solution

A **donor report** record per grant per reporting period (R1):

1. **Grant reporting set-up** (once per grant): donor template, grant currency and spending currency, the grant's indicators picked from the Results Framework, budget lines read from the Grant Register, finance approver, reporting dates (R4, R5, R6, R9).
2. **Report periods are generated** from the template's frequency and the grant's start / end dates. Reminders go out before a report is due and when it is overdue (R9).
3. **The report pre-fills** itself: the indicators with baseline, target and total reported so far; budget lines with budget and spent so far; the exchange rate for the period end. The team enters this period's indicator values, spending per budget line, beneficiaries reached and the narrative sections (R2, R3, R6, R16).
4. **Two sign-offs**: the project manager approves results and narrative; the finance approver approves the figures and rate (R7). Approval locks the report and updates the Results Framework and Grant Register (R2, R3).
5. **Output**: Word, PDF and Excel exports in the donor template's layout (R11), and, when the organisation has module 6, publishing to the grant's client portal (R10).
6. **Corrections** go through a new version opened by a PMO admin; the old version stays read-only (R8).

The Simulator has the same flow on practice projects, with a practice donor that checks the report (R14).

## c) User stories

**Set-up**
1. As a PMO admin, I can create a donor template with sections switched on or off, renamed and reordered, extra narrative headings, and a reporting frequency (quarterly, half-yearly, yearly, or custom months).
2. As a PMO admin, I start from a system "Standard donor report" template, which I can copy but not change.
3. As a project manager, I can set up reporting for a grant from the Grant Register: template, grant currency, spending currency, finance approver, first period start.
4. As a project manager, I pick the grant's indicators from the project's Results Framework, with search, and can change the list between periods.
5. As a project manager, I see the grant's budget lines read from the Grant Register; a line added there appears in the next report.
6. As a project manager, I see the generated reporting periods with due dates, and can move a due date if the donor agrees.

**Writing a report**
7. As a project member, I can open the report for the current period from the project's Donor Reports page, or from a reminder.
8. As a project member, I see each indicator with baseline, target, total reported so far and achievement %, and enter this period's value and a comment.
9. As a project member, I enter this period's spend per budget line in the spending currency, and see the amount in the grant currency, the total to date and the % of budget.
10. As a project member, I must write a note on any budget line whose spend to date is more than the variance threshold over its budget share (default 10%).
11. As a project member, I see the exchange rate pre-filled from stored rates at the period end, and can change it with a reason.
12. As a project member, I enter beneficiaries reached this period (women, men, girls, boys, and people with a disability).
13. As a project member, I write each narrative section the template asks for, and add annexes (files).
14. As a project member, I can save a draft and come back later (the report's draft status is its hold queue, rule 37).

**Approval**
15. As a project manager, I submit the report; it becomes read-only while it waits.
16. As the project manager, I approve or return the results and narrative, with a justification.
17. As the finance approver, I approve or return the figures and rate, with a justification.
18. As a project member, I see who approved or returned what, and why; a returned report goes back to draft with both comments.
19. When both have approved, the report locks, the Results Framework current values and the Grant Register spent (per line and total) are updated, and the next period becomes current.

**Output and sharing**
20. As a project manager, I can export the report to Word, PDF and Excel in the template's layout, with real tables for results and spending.
21. As a project manager, I can publish an approved report to the grant's client portal; guests are emailed and can read and download it.
22. As a guest donor, I see the report in the portal's Reports section with its results and financial tables.

**Corrections and oversight**
23. As a PMO admin, I can open a correction version of an approved report with a reason; it goes through both sign-offs again, and the registers are adjusted by the difference.
24. As a PMO admin, I see every grant's reports across projects: due, overdue, waiting for approval and approved, with the clickable counts (rule 64).
25. As a grant manager, I get a reminder before a report is due and when it is overdue; the project manager is told when it becomes overdue.
26. The Grant Register's Next Report Due, Reports Submitted and Reports Overdue are kept up to date automatically.

**Simulator**
27. As a learner, I can set up reporting for a practice grant and write, approve and export a report on a practice project.
28. As a learner, a practice donor checks my submitted report (every indicator has a value, variance notes are present, narrative sections are filled, the rate is set) and accepts it or returns it with reasons.

## d) Implementation decisions

| # | Decision | Agreed |
|---|---|---|
| R1 | **Stored report per grant per reporting period.** It pre-fills indicator progress and spend by budget line for that period; the team writes the narrative sections; it is approved, then exported (Word / PDF / Excel) and can be published to the portal (module 6). Indicator values are kept per period, so history builds up. | Owner 2026-12-31 |
| R2 | **Indicator values are entered in the report.** It lists the grant's indicators (Results Framework) with baseline, target and the total reported so far; the team enters this period's value and a comment. On approval the indicator's current value in the Results Framework is updated. | Owner 2026-12-31 |
| R3 | **Spending is entered in the report per budget line.** It lists the grant's budget lines (Grant Register) with budget and total spent in earlier approved reports; the team enters this period's spend per line, with a note for large differences. On approval, Spent on the Grant Register (per line and total) is updated. | Owner 2026-12-31 |
| R4 | **Indicators are picked per grant once.** When reporting is set up for a grant, the team picks its indicators from the project's Results Framework; budget lines come from the Grant Register. Later reports carry the list forward; it can change between periods, and each report keeps the list it used. | Owner 2026-12-31 |
| R5 | **Donor templates.** One standard layout made of sections (summary, results table, financial table, narrative headings such as achievements / challenges / lessons / next period, risks, beneficiaries reached, annexes). A PMO admin builds a template per donor: sections on / off, renamed, reordered, extra narrative headings, reporting frequency. Each grant uses its donor's template. A system "Standard donor report" template is seeded (copy only). | Owner 2026-12-31 |
| R6 | **Two currencies, rate per report.** Each grant has a grant currency (donor's) and a spending currency. Spend is entered in the spending currency and converted to the grant currency at a rate shown in the report, pre-filled from `currency_exchange_rates` at the period's end and changeable by the team with a reason. Both amounts appear; the rate used is kept with the report. | Owner 2026-12-31 |
| R7 | **Two sign-offs.** The project manager approves results and narrative; the finance approver (named on the grant set-up, else a PMO admin) approves figures and rate. Both need a justification (rule 53); the report is read-only while it waits. Either can return it to draft. Approved when both have signed. | Recommended, owner instruction |
| R8 | **Corrections are new versions.** An approved report is locked. A PMO admin can open a correction version with a reason; the earlier version stays read-only and visible. The correction needs both sign-offs; on approval the registers are adjusted by the difference. | Recommended, owner instruction |
| R9 | **Reporting calendar and reminders.** Periods and due dates are generated from the template frequency, the grant's start / end and a "days after period end" due rule (default 30). Background job `donor_reporting.remind` (rule 80, organisation time): the grant manager and project manager are reminded N days before due (Admin default 14, PMO override) and once when overdue. The Grant Register's Next Report Due / Reports Submitted / Reports Overdue are kept up to date. | Recommended, owner instruction |
| R10 | **Portal publishing.** An approved report can be published to the grant's client portal as a new portal report kind `donor` (a snapshot of the approved report, rendered with its tables, downloadable as PDF), using module 6's guest emails. Shown only when the organisation also has `portal_evidence`; otherwise exports only. | Recommended, owner instruction |
| R11 | **Exports** through the shared record export engine (rule 38.1): Word and PDF follow the template's sections with real tables for results and spending; Excel has Summary, Results, Financial and Beneficiaries sheets. Lists of reports also export (rule 38). | Recommended, owner instruction |
| R12 | **Who does what.** Any project member writes drafts (values, narrative, annexes). The project manager sets up reporting, submits and approves results. The finance approver approves figures. A PMO admin manages templates, opens corrections and sees the oversight page. | Recommended, owner instruction |
| R13 | **Where it lives.** Project page **Donor Reports** (footer Reports, after Status updates; tabs: Reports · Grant set-up · Calendar), routed report pages (`…/donor-reports/:ref`, `…/:ref/edit`). PMO: **Donor Report Templates** (Organisation zone) and **Donor Reporting Overview** (Oversight zone, also `programme`, `portfolio`). Not limited to the NGO industry: any project with a Grant Register record can use it (e.g. research grants). Menus carry `module_code = 'donor_reporting'`. | Recommended, owner instruction |
| R14 | **Simulator.** Same pages on practice projects (sim registers and tables). No emails or portal publishing. The learner is both approvers. A rule-based **practice donor** checks a submitted report (every indicator has a value, variance notes present, narrative sections filled, rate set) and accepts it or returns it with the reasons. | Recommended, owner instruction |
| R15 | **Admin defaults** (system row, PMO override per organisation): reminder days before due (14), variance threshold needing a note (10%), days after period end a report is due (30). Admin page System › Donor Reporting Defaults, reason required, audited; CLAUDE.md narrow-exception entry. | Recommended, owner instruction |
| R16 | **Beneficiaries reached** are entered in the report per period (women, men, girls, boys, people with a disability), with the total to date shown. On approval Programme Overview's Beneficiaries Reached is not changed (it may cover several grants); the report keeps its own figures. | Recommended, owner instruction |
| R17 | **Data model.** New tables per schema (public + sim): `donor_report_templates` (+ sections), `donor_grant_setups` (grant record link, template, currencies, finance approver, indicator list), `donor_reports` (grant, period, version, status, rate, display ID), `donor_report_indicator_values`, `donor_report_spend_lines`, `donor_report_beneficiaries`, `donor_report_sections` (narrative), `donor_report_approvals`, annexes in a private Storage bucket. Register values are read and written only by SECURITY DEFINER functions. RLS by project (rule 81). Display IDs via Admin ID Generation (16.2). | Recommended, owner instruction |

## e) Testing decisions

- **SQL tests** (rolled back): set-up validation; period generation; pre-fill (baseline, target, totals to date, budget, spent to date, rate); variance note required; submit locks; two sign-offs in either order; return to draft; approval updates Results Framework and Grant Register; correction version adjusts by difference; reminder job runs once per due date and once when overdue; other organisation refused; module off refused; Simulator practice donor accepts or returns.
- **Unit tests**: services, currency conversion and totals, template section ordering, export builders, pages (set-up, report edit validation, approvals, portal publish visibility).
- **Gate** `e2e/scenarios/DR-01-donor-reporting.spec.js` in Chromium, Firefox and Edge (programme D5), run alone with the flag on: set up a grant, write a report, two sign-offs, registers updated, export, publish to the portal and read it as a guest, Simulator practice donor.
- Tenant probe lists every new table; `check-tenant-rls`, `check-background-jobs`, `check-field-help`, `check-native-date-inputs`, unreachable-code check.

## f) Out of scope

- Grant accounting (line-by-line transactions, ledgers) — module 9 covers accounting export.
- Filling a donor's own Word file with placeholders.
- Indicator measurements logged between reports (a separate measurements list).
- Donor-specific submission systems or uploads to donor websites.
- Sub-grantee (partner) reporting into the grantee's report.
- Planner.

## g) Further notes

- Reports reuse the Results Framework and Grant Register; no register field is removed. Approval writes Current Value, Last Updated, budget-line Spent and total Spent only.
- The portal report kind `donor` extends module 6 (`portal_reports.kind`), so the v1371 guest page gains one more report type.
- Examples and seed data follow rule 77 (role titles, "Example … Trust", `.example` emails).
- Next free numbers when planning: check `ls SQL`, `projectprd/`, `projectplan/` and Admin `SQL/` at that time.
