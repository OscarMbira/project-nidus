# PS-01 — Example Freight Ltd: warehouse management system rollout (Core PM + ICT)

**Gate:** v1360 production-readiness gate · **Apps:** Platform (full), Simulator (parity steps marked ◇) ·
**Browsers:** Chromium, Firefox · **Spec:** `e2e/scenarios/PS-01-freight-warehouse-rollout.spec.js`

## 1. Story

Example Freight Ltd (London head office, Dubai and Singapore hubs) replaces its warehouse management system. A project
manager sets the project up, plans it, manages risks and a change, records time, bills the client's operations
division (an internal client) and closes the project with lessons learned. This case study follows one project
through its whole life and is the main proof that Core PM works end to end.

## 2. Personas (test users, E2E test organisation)

| Persona | Role | Test user |
|---|---|---|
| Owner | Account Owner | `e2e.owner@company.example` |
| PM | Project Manager | `e2e.pm@company.example` |
| Sponsor | Project Sponsor (approver) | `e2e.sponsor@company.example` |
| Analyst | Team Member | `e2e.member@company.example` |

## 3. Starting point

The run's reset has cleared the test organisation. It has: regional settings (GBP, D MMM YYYY, Europe/London), the
four users above with their roles, one tax code `VAT 20%`, and no projects.

## 4. Steps

Every step: full-page screenshot named `PS01-<nn>-<name>`, console / network errors collected, timings recorded.
**Form checks** on every create / edit form: (a) Save with nothing filled → required-field messages, no success
message, no record; (b) invalid values refused with a field message; (c) valid save → success message with the
record's reference and operation; (d) reload shows the saved values; (e) Audit details tab present; (f) leaving with
unsaved changes asks first.

| # | Persona | Action (via the sidebar) | Data | Checks |
|---|---|---|---|---|
| 01 | PM | Sign in | e2e.pm | Sign-in ≤ 5 s; Home dashboard shows; no console errors |
| 02 | PM | Projects › New project | Name *WMS Rollout*, code blank (auto), start 5 Jan 2027, end 30 Sep 2027, budget `850k` (→ 850,000), methodology Hybrid, industry ICT | Form checks a–f; end before start refused; `850k` converts on Enter (rule 36); dates in D MMM YYYY (rule 79) |
| 03 | PM | Project Setup › Project Details | Objectives (3 lines), success criteria (2 lines) | List fields use table view with # and inline edit (rule 67); update shows success message "updated" |
| 04 | PM | Project Setup › Business Case | Benefits, costs, options | Form checks; amount fields accept shorthand |
| 05 | PM | Project Setup › Project Charter | Scope, constraints, assumptions | Form checks; export menu offers Word / PDF / Excel |
| 06 | PM | Project Setup › Project Team | Add Analyst as Team Member, Sponsor as Sponsor | Picker searchable; help on Role does not list people (rule 76) |
| 07 | PM | Plan & Schedule › Schedule › Tasks | 12 tasks in 3 phases (Discovery, Build, Deploy), durations 2–15 days, 10 finish-to-start links, 1 milestone *Go-live* | New task opens a routed page (rule 65); dates via the regional date input; save each; dependency loop refused |
| 08 | PM | Schedule › Plan Sheet / Critical path | — | Critical path shows; network view loads ≤ 4 s |
| 09 | PM | Schedule › Baselines | Save baseline *Approved plan* | Success message; Variance view shows zero variance |
| 10 | PM | Assign Analyst to 4 overlapping tasks; Schedule › Level resources | — | Preview lists moves with reasons; Apply → success; Undo available |
| 11 | PM | Risks › Risk register › New risk | *Vendor data migration slips*, probability 40 %, cost range 20k / 35k / 60k, schedule 5 / 10 / 20 days, owner Analyst | Form checks; min ≤ most likely ≤ max enforced; EMV shown |
| 12 | PM | Risk analysis › Inputs → Run (1,000 iterations) → Results | Task ranges on 3 tasks; link risk to *Data migration* | Run completes ≤ 20 s; P50 / P80 shown; Adopt contingency → success message |
| 13 | PM | Submit the risk for approval | — | Risk becomes read-only while waiting (rule 53) |
| 14 | Sponsor | Sign in; My approvals › the risk | Approve with blank notes, then with notes | Approve disabled while notes empty; approve with notes → success; PM sees approved |
| 15 | PM | Change Control › Change requests › New | *Add RFID scanners*, cost `45k`, schedule +10 days | Form checks; submit for approval |
| 16 | Sponsor | Approve the change with justification | — | Success; change log updated |
| 17 | Analyst | Sign in; Timesheets › This week | 32 h across 3 tasks, billable on | Hours > 24 per day refused; submit; success |
| 18 | PM | Team timesheets › approve | — | Approve needs a reason when rejecting; approve → success |
| 19 | PM | Billing › Clients › New | *Example Freight Operations* (internal), currency defaults to GBP | Form checks; client upload template has a legend; upload preview lists row problems |
| 20 | PM | Billing › Rate cards | Organisation card, rates start 1 Jan 2027, role Team Member £95 / hour | Currency defaults to GBP; end before start refused |
| 21 | PM | Billing › Client invoices › Draft from approved work | Period Jan 2027 | Draft lines at £95 / hour; remove a line asks first; submit; approve; issue |
| 22 | PM | Revenue and margin | — | Money in £ format; Billed revenue opens this project's billed invoices |
| 23 | PM | Readiness, Benefits & Close › Lessons learned | 3 lessons | Form checks; list sorts, numbers, exports |
| 24 | PM | Closure › Close project | Closure summary | Confirmation asks first; project read-only afterwards |
| 25 ◇ | Learner | Simulator: practice project, tasks, risk, change | Same data shape | Same validation and success messages as Platform |

## 5. Pass criteria

All steps pass in both browsers; every form check holds; no uncaught page error, console error or unexpected failed
request; performance within the D7 limits (warnings only on the first baseline run); screenshots for every step.

## 6. Features covered

Projects, Project Setup forms, multi-line list fields, amount shorthand, regional dates, schedule (tasks, dependencies,
baselines, critical path), resource levelling, risks with quantified ranges, risk analysis and contingency, approvals,
change control, timesheets, billing (clients, rate cards, invoices, revenue), lessons, closure, Simulator parity.
