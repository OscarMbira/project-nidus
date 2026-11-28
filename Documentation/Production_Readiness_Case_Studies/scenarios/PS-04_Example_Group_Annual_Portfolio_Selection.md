# PS-04 — Example Group: annual portfolio selection and programme oversight (PMO / portfolio / programme)

**Gate:** v1360 production-readiness gate · **Apps:** Platform, Simulator (◇) · **Browsers:** Chromium, Firefox ·
**Spec:** `e2e/scenarios/PS-04-group-portfolio-selection.spec.js`

## 1. Story

Example Group's PMO chooses next year's projects. Six candidate projects are scored against weighted criteria, a
selection scenario is run within budget and capacity with dependency rules, approved and applied. A programme groups
the selected projects, and cross-project resource levelling proposes moves that each project manager accepts or
rejects. This case study proves portfolio, programme and PMO work together and that roll-ups agree with projects.

## 2. Personas

| Persona | Role | Test user |
|---|---|---|
| PMO | PMO Admin | `e2e.pmo@company.example` |
| PfM | Portfolio Manager | `e2e.portfolio@company.example` |
| PM | Project Manager (two of the projects) | `e2e.pm@company.example` |
| Exec | Executive (approver) | `e2e.sponsor@company.example` |

## 3. Starting point

Reset test organisation; the run's setup step creates six candidate projects through the UI (PS-04 step 01) so the
case study stands on its own.

## 4. Steps

Screenshots `PS04-<nn>-<name>`; PS-01 form checks a–f on every form.

| # | Persona | Action | Data | Checks |
|---|---|---|---|---|
| 01 | PMO | Create 6 candidate projects | *Warehouse Robotics*, *Customer App*, *Data Platform*, *Branch Refit*, *ERP Upgrade*, *Green Fleet*; costs 0.4m–3m | Bulk project upload preview flags a bad row; valid rows created |
| 02 | PfM | Portfolio › New portfolio | *2027 Investment Portfolio*, add the 6 projects | Form checks |
| 03 | PfM | Portfolio › Scoring criteria | Strategic fit 40 %, Value 35 %, Risk 25 % | Weights must total 100 % (90 % refused) |
| 04 | PfM | Score each project 1–5 | — | Scores outside 1–5 refused; ranked list sorts and exports |
| 05 | PfM | Scenarios › New | Budget 5m, capacity 2,000 h per quarter, *Data Platform* mandatory, *Customer App* requires *Data Platform*, *Branch Refit* and *Green Fleet* exclusive | Run shows in / out with a reason per left-out project; requires rule honoured |
| 06 | PfM | Copy the scenario; change budget to 4m; compare the two | — | Compare shows both side by side (up to four) |
| 07 | PfM | Submit scenario 1 for approval | — | Asks first; read-only while waiting |
| 08 | Exec | Approve with justification | Blank, then *Fits the 2027 budget* | Blank refused |
| 09 | PfM | Apply | — | Asks first, states what changes; project statuses and priority order updated |
| 10 | PMO | Programme › New programme | *Digital Foundations* with the selected projects | Form checks; programme dashboard cards consistent with project figures |
| 11 | PMO | Programme › Financial / Risk analysis roll-up | — | Figures equal the sum of the projects; stale analysis flagged |
| 12 | PMO | Resources › Level across projects | Two projects sharing one person | Proposal by project; send to PMs |
| 13 | PM | Levelling proposals (project inbox) | Accept one move, reject one with a reason | Reject needs a reason; schedule updates |
| 14 | PMO | PMO dashboard | — | Every count card opens its filtered list; averages and ratios are not clickable |
| 15 ◇ | Learner | Simulator: practice portfolio scoring and scenario | Same shape | Same rules and messages |

## 5. Pass criteria

All steps pass in both browsers; scenario selection matches the hand-worked expectation in the spec; roll-ups equal
project sums; no console / page errors; D7 limits.

## 6. Features covered

Bulk project upload, portfolios, scoring criteria and scores, optimisation scenarios with rules, compare, approval,
apply, programmes, financial and risk roll-ups, cross-project levelling and the PM inbox, PMO dashboard cards,
Simulator parity.
