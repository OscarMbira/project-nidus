# CS-IND-FIN — Banking & Financial Services

**Suite:** Industry production-readiness (Phase 2, first wave)  
**Pack code:** `FIN`  
**Apps:** Platform (primary); Simulator practice banking project in parity note  
**Primary roles:** Project Manager on a FIN-tagged project  
**Priority:** P0 for any release that touches the Banking pack or FIN menu placements  
**Depends on:** Core CS-01 (project exists) — Core gate should already PASS  
**Automation key (planned):** `e2e-cs-ind-fin`  
**Spec path (planned):** `e2e/case-studies/industry/CS-IND-FIN.spec.js`

---

## 1. Business story

**Example Retail Bank Ltd** runs project **Core Ledger Cutover — Phase 1** (project industry: Banking & Financial Services only). The PM confirms the consolidated sidebar shows FIN slots inside Core sections (no separate “Industry” block), opens Banking Delivery / Transformation Overview, captures a Core Banking product configuration row, opens the merged Environments register (Banking fields), uses Testing with a UAT/SIT filter (not a second Testing menu), walks Data Migration Strategy smoke, and checks Operational Readiness / Go-Live entry points. Validation, success modal, Audit tab, and theme rules apply on every create/update touched.

Fictional only (rule 77): Example Retail Bank Ltd; places London / Dubai; emails `@company.example`.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | Org has FIN pack available; project tagged **only** `FIN` in `project_industries`. |
| P2 | PM role sees consolidated placements for FIN (SQL v1450+ / Admin placements). |
| P3 | Core Risk/Change/Schedule still reachable (industry must not hide Core). |
| P4 | Seeded or creatable local registers / pages for Product Configuration, Environments, Testing filters, Data Migration Strategy as implemented. |
| P5 | Staging or local Platform URL; E2E PM storageState. |

---

## 3. Data pack

| Field | Value |
|-------|--------|
| Organisation | Example Retail Bank Ltd |
| Project name | Core Ledger Cutover — Phase 1 |
| Industry | Banking & Financial Services (`FIN`) |
| Product (Deposits) | Example Savings — Standard |
| Environment title | SIT — East Region |
| Environment type | SIT (from merged Environment Type list) |
| UAT case title | UAT-FIN-001 Customer open account |
| Migration strategy note | Mock 1 scoped to customer and account masters only |

---

## 4. Steps, assertions, screenshots

| Step | Action | Assertions | 📷 name |
|------|--------|------------|---------|
| 1 | Open FIN project home | Project loads; friendly project code in URL | `FIN-01-home` |
| 2 | Inspect sidebar | FIN items sit in consolidated sections; **no** top-level “Banking” industry block; Testing/Environments appear once | `FIN-02-sidebar` |
| 3 | Open Banking Transformation / Delivery Overview (pack overview) | Page loads; Back if secondary; no module federation error | `FIN-03-overview` |
| 4 | Open Core Banking → Product Configuration (or Deposits tab/register) | List default Table-List; `#` column; search | `FIN-04-products-list` |
| 5 | Create product/config with empty required fields → Save | Validation blocks; no success modal | `FIN-05-product-validation` |
| 6 | Complete required fields → Save | Success modal `created` + display id; Audit tab available | `FIN-06-product-created` |
| 7 | Project Setup → Environments (merged register) | Single Environments entry; Banking-relevant fields/type options (SIT/UAT/Production/DR) available | `FIN-07-environments` |
| 8 | Create environment empty → validate; then save valid SIT row | Validation then success modal | `FIN-08-env-crud` |
| 9 | Open Testing (core Testing with FIN assurance filters) | Filters/tabs for SIT, UAT, Regression, Performance, Security, DR (as implemented) — **not** a duplicate FIN Testing menu | `FIN-09-testing-filters` |
| 10 | Create or open one UAT/SIT case/plan smoke → Save path | Validation + success modal if create supported | `FIN-10-uat-smoke` |
| 11 | Open Data Migration Strategy (or Migration Strategy page) | Page loads; field help on capture fields if present | `FIN-11-migration-strategy` |
| 12 | Open Operational Readiness or Go-Live / Hypercare entry | Page loads under consolidated §8-style placement | `FIN-12-readiness` |
| 13 | Regulatory & Compliance landing (Requirements or Sign-Off list) | Loads; export menu if list | `FIN-13-regulatory` |
| 14 | Toggle light/dark on overview | Readable grey surfaces; no `gray-950` full-page shell | `FIN-14-theme` |
| 15 | Console/network sweep | No `pageerror`; no 5xx on saves | (artifacts) |

---

## 5. Validation & UX rules under test

- Required fields on product/environment (and any create touched).  
- Rules 16, 41, 44, 61, 63.1, 65, 73, 75, 76 as applicable.  
- Taxonomy §16: Testing/Environments merged — fail if a parallel industry-only Testing **menu item** appears alongside core Testing for this project.

---

## 6. Performance probes (recorded; hard fail optional until CS-05 budgets applied)

| Probe | Measure |
|-------|---------|
| Overview ready | Nav → heading |
| Product save | Save → success modal |
| Environments list | Nav → table/empty |

---

## 7. Simulator parity note

If Simulator has a practice FIN project / Practice banking routes: repeat steps 1–2, 4–6, 9 on the **live** Sim route (rule 78). If no Sim FIN surface exists, record **SKIP-SIM** in the evidence index — do not invent unreachable pages.

---

## 8. Expected end state

- One product/config row and one SIT environment (or documented soft-skip if register engine page differs).  
- Evidence that consolidated FIN placement works without a separate industry sidebar block.  
- Core gate still required separately (CS-01…CS-05).

---

## 9. Out of scope

- Full mock migration runbook execution (v1337 deep path).  
- AML/KYC full evidence packs.  
- Payments clearing end-to-end.  
- Composite FIN+ICT (see `CS-IND-COMPOSITE-FIN-ICT`).  
- Admin pack entitlement UI.
