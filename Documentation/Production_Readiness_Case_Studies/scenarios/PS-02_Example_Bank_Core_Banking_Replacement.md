# PS-02 — Example Bank: core banking replacement (FIN + ICT composite)

**Gate:** v1360 production-readiness gate · **Apps:** Platform · **Browsers:** Chromium, Firefox ·
**Spec:** `e2e/scenarios/PS-02-bank-core-banking.spec.js`

## 1. Story

Example Bank (Cairo and Dubai branches) replaces its core banking platform. The project is tagged with two industries —
Banking & Financial Services and Information Technology — so this case study proves the consolidated sidebar merges
industry pages into the core sections without duplicates, and that the governance, testing and cutover registers work.

## 2. Personas

| Persona | Role | Test user |
|---|---|---|
| PM | Project Manager | `e2e.pm@company.example` |
| PMO | PMO Admin | `e2e.pmo@company.example` |
| Board | Steering board member (approver) | `e2e.sponsor@company.example` |
| Tester | Team Member | `e2e.member@company.example` |

## 3. Starting point

Reset test organisation with Banking and IT industries enabled; no projects.

## 4. Steps

Screenshots `PS02-<nn>-<name>`; the PS-01 **form checks** (a–f) apply to every create / edit form.

| # | Persona | Action | Data | Checks |
|---|---|---|---|---|
| 01 | PM | New project | *Core Banking Replacement*, industries Banking + IT, 1 Feb 2027 – 31 Mar 2028, budget `12.5m` | Form checks; `12.5m` → 12,500,000 |
| 02 | PM | Inspect the sidebar | — | Banking pages sit inside the core sections (no separate industry block); one Testing entry and one Environments entry (composite rule); no section over the page limit |
| 03 | PM | Project Setup › Governance | Board *Transformation Steering Board*, 3 members by role title | Form checks; members table has # and sort |
| 04 | PM | Governance › Stage gates › Gate 1 *Design approved* | Criteria (3) | Submit for decision |
| 05 | Board | Decide the gate | Blank notes, then *Design signed off* | Decision needs notes; record read-only while waiting |
| 06 | PM | Scope & Requirements › Requirements | 5 requirements incl. *Real-time payments* | Form checks; priority dropdown; bulk upload template has a legend |
| 07 | Tester | Deliver & Test › Testing › Test cases | 4 cases linked to requirements | Form checks; traceability shows links |
| 08 | Tester | Testing › Test runs | Run 4 cases: 3 pass, 1 fail | Failed case raises a defect from the run |
| 09 | Tester | Testing › Defects | Severity High, steps to reproduce | Form checks; defect dashboard card count opens the filtered list (rule 64) |
| 10 | PM | Testing › Environments | *SIT*, *UAT*, availability windows | Date range validation; register form uses the register engine (fields, tabs, Audit) |
| 11 | PM | Readiness › Operational readiness registers | 2 records (branch readiness, business readiness) | Register list Table default with #; export Excel / Word |
| 12 | PM | Cutover › Cutover runbook | 6 steps with owners and planned times | Step order; runbook summary; read-only after sign-off |
| 13 | PM | Go-live › Go / no-go | Decision with criteria | Sign-off needs justification |
| 14 | PM | Hypercare › Incident log | 3 incidents over 2 weeks | Form checks; dates in order |
| 15 | PMO | PMO › Oversight dashboard | — | Project appears with Banking + IT tags; cards clickable |
| 16 | PM | Project settings › switch off one Banking page | — | Page disappears from this project's sidebar only; switching back restores it |

## 5. Pass criteria

All steps pass in both browsers; composite sidebar rules hold; approvals cannot be silent; no console / page errors;
performance within the D7 limits.

## 6. Features covered

Composite industry projects, consolidated sidebar placement, governance boards, stage gates, requirements, testing
(cases, runs, defects, environments), register engine (readiness, cutover, go-live, hypercare), PMO oversight,
per-project menu switch-off.
