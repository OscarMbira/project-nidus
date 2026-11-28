# CS-IND-CON — Construction & Engineering

**Suite:** Industry production-readiness (Phase 2, first wave)  
**Pack code:** `CON`  
**Apps:** Platform (primary); Simulator practice construction when available  
**Primary roles:** Project Manager on a CON-tagged project  
**Priority:** P0 for releases touching Construction pack, Sites, Contractors, HSE, Handover  
**Depends on:** Core CS-01; Core gate PASS recommended  
**Automation key (planned):** `e2e-cs-ind-con`  
**Spec path (planned):** `e2e/case-studies/industry/CS-IND-CON.spec.js`

---

## 1. Business story

**Example Roads Authority** delivers **East Corridor Bridge Package A** (industry: Construction & Engineering only). The PM confirms consolidated CON placements, opens Construction Overview, registers a Site and a Construction Package, creates a Contractor appointment smoke, raises an RFI with validation, logs an HSE risk assessment path that reuses the shared Risk engine with HSE classification (taxonomy reuse rule), opens Inspections or Quality NCR smoke, and reaches Handover & Commissioning.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | Project tagged **only** `CON`. |
| P2 | Construction Overview, Sites, Packages, Contractors, RFIs, HSE, Handover menus/registers placed and visible to PM. |
| P3 | Shared Risk register available; HSE classification/filter configurable or field present. |
| P4 | Active countries for any site country field. |
| P5 | E2E PM user; local then staging (D1). |

---

## 3. Data pack

| Field | Value |
|-------|--------|
| Organisation | Example Roads Authority |
| Project name | East Corridor Bridge Package A |
| Industry | Construction & Engineering (`CON`) |
| Site name | Pier 3 — East Bank |
| Site location | London |
| Package name | Substructure — Piers 1–4 |
| Contractor | Example Civil Works Ltd |
| RFI title | Clarification on pile cut-off level |
| HSE risk title | Working at height during pier formwork |
| Inspection / NCR smoke | Hold point — rebar before pour |

---

## 4. Steps, assertions, screenshots

| Step | Action | Assertions | 📷 name |
|------|--------|------------|---------|
| 1 | Open CON project | Friendly code; shell OK | `CON-01-home` |
| 2 | Sidebar review | CON items in consolidated sections; Core RAID/Schedule still present; no separate industry-only top block | `CON-02-sidebar` |
| 3 | Construction Management → Construction Overview | Loads | `CON-03-overview` |
| 4 | Sites → Site Register (list) | Table default; `#`; search; Card toggle | `CON-04-sites-list` |
| 5 | Create site empty → validate → create Pier 3 | Validation + success modal; Audit tab | `CON-05-site-crud` |
| 6 | Construction Packages → create Package A row | Validation + success modal | `CON-06-package-crud` |
| 7 | Contractors → register / appointment smoke | List loads; create or open one contractor with validation on empty save | `CON-07-contractors` |
| 8 | RFIs → create empty → validate → create RFI | Success modal; friendly id if any | `CON-08-rfi-crud` |
| 9 | Design & Engineering or Technical Queries landing | Loads | `CON-09-design` |
| 10 | Health & Safety → Risk Assessments **or** Core Risk with HSE classification | Prefer shared Risk engine + HSE tag/filter (taxonomy §16 reuse); create one HSE risk with validation + save | `CON-10-hse-risk` |
| 11 | Quality Control → NCR or Inspections smoke | List/create path; validation on empty create | `CON-11-quality` |
| 12 | Commercial → Variations or Valuations landing | Loads (smoke) | `CON-12-commercial` |
| 13 | Handover & Commissioning → Commissioning Plan or Handover Certificates | Loads | `CON-13-handover` |
| 14 | Theme toggle + console/network sweep | Readable; no pageerror; no 5xx on saves | `CON-14-theme` |

---

## 5. Validation & UX rules under test

- Site, package, RFI, HSE risk required fields.  
- Rules 16, 41, 44, 61, 63.1, 65, 73, 75, 76, 77 (fictional contractors).  
- Prefer **reuse** of Core Risk for HSE rather than a wholly separate risk product — assert classification/filter, not a second unrelated risk stack, when that is how the build is shipped.  
- Permits expiry fields use RegionalDateInput if dates are captured on touched forms (rule 79).

---

## 6. Performance probes

| Probe | Measure |
|-------|---------|
| Sites list | Nav → table |
| Site save | Save → modal |
| RFI save | Save → modal |

---

## 7. Simulator parity note

Repeat overview + site create + RFI create on live Sim CON routes if present; else **SKIP-SIM**.

---

## 8. Expected end state

- Site, package, RFI, and HSE-classified risk evidence (or documented register equivalents).  
- Handover entry confirmed reachable.

---

## 9. Out of scope

- Full BoQ / payment certificate calculation correctness.  
- Plant mobilisation logistics.  
- Multi-site progress measurement algorithms.  
- FIN/ICT composite (separate case study).
