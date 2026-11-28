# PS-03 — Example Roads Authority: motorway interchange construction (CON)

**Gate:** v1360 production-readiness gate · **Apps:** Platform · **Browsers:** Chromium, Firefox ·
**Spec:** `e2e/scenarios/PS-03-roads-interchange.spec.js`

## 1. Story

Example Roads Authority builds a motorway interchange outside New York with two contractors. The project manager runs
sites, requests for information, health and safety on the shared risk register, costs and earned value, supplier
invoices against contracts, and handover. This case study proves the construction pack and the money side of Core PM.

## 2. Personas

| Persona | Role | Test user |
|---|---|---|
| PM | Project Manager | `e2e.pm@company.example` |
| Engineer | Team Member | `e2e.member@company.example` |
| Finance | Finance / Billing role | `e2e.finance@company.example` |
| Sponsor | Sponsor (approver) | `e2e.sponsor@company.example` |

## 3. Starting point

Reset test organisation with Construction & Engineering enabled; currency USD for this project (project override);
no projects.

## 4. Steps

Screenshots `PS03-<nn>-<name>`; PS-01 form checks a–f on every form.

| # | Persona | Action | Data | Checks |
|---|---|---|---|---|
| 01 | PM | New project | *Interchange Phase 1*, industry Construction, 1 Mar 2027 – 30 Jun 2029, budget `38m` | Form checks |
| 02 | PM | Regional & Format Settings (project) | Currency USD override | Money on project pages shows US$; organisation pages keep £ |
| 03 | PM | Deliver & Test › Sites | *North ramp*, *South ramp* | Form checks; register list # / sort / export |
| 04 | Engineer | RFIs › New RFI | *Drainage gradient clarification*, due in 5 working days | Due date respects working days; form checks |
| 05 | PM | Answer the RFI; close it | — | Status flow; closed RFI read-only |
| 06 | Engineer | Risks › New risk (category Health & Safety) | *Lifting operations near live traffic* | H&S risk appears on the shared risk register, not a separate list |
| 07 | PM | Cost Management › Budget | 4 cost lines totalling 38m | Totals add up; negative amounts refused |
| 08 | PM | Procurement › Contracts | 2 contracts with milestones | Form checks; contract value shorthand |
| 09 | Finance | Supplier invoices | Invoice against contract milestone 1 | Cannot exceed remaining contract value; approval needs justification |
| 10 | PM | Cost › Actuals | 3 actuals in March–April 2027 | Dates within project; amounts formatted US$ |
| 11 | PM | Earned value | Progress % on 4 tasks | CPI / SPI shown; cards with counts open filtered lists; averages not clickable |
| 12 | PM | Schedule › Look-ahead (3 weeks) | — | Loads ≤ 4 s |
| 13 | PM | Handover & commissioning register | 2 handover records with sign-off | Sign-off needs justification; signed record read-only |
| 14 | PM | Reports › Cost report export | Excel and PDF | Export completes; file name includes project code |
| 15 | Sponsor | Dashboard › programme / portfolio money cards | — | Figures consistent with the project's actuals |

## 5. Pass criteria

All steps pass in both browsers; money in the project's regional format; no console / page errors; D7 limits.

## 6. Features covered

Construction pack (sites, RFIs, handover), shared risk register with H&S, project-level regional overrides, budget,
contracts, supplier invoices, actuals, earned value, look-ahead, cost exports, roll-up figures.
