# CS-IND-COMPOSITE-FIN-ICT — Core Banking replacement (Banking + IT)

**Suite:** Industry production-readiness (Phase 2, first wave)  
**Pack codes:** `FIN` + `ICT` (composite project)  
**Apps:** Platform (primary)  
**Primary roles:** Project Manager  
**Priority:** P0 for consolidated-menu / shared-slot releases and any dual-tagged banking transformation  
**Depends on:** CS-IND-FIN and CS-IND-ICT scenarios understood; Core CS-01…CS-05 PASS for shared engine  
**Automation key (planned):** `e2e-cs-ind-composite-fin-ict`  
**Spec path (planned):** `e2e/case-studies/industry/CS-IND-COMPOSITE-FIN-ICT.spec.js`  
**Reference:** `Documentation/Consolidated_Role_Menus_Proposal.md` §6.2 / §8.1 (composite rules D15–D17)

---

## 1. Business story

**Example Retail Bank Ltd** runs **Core Banking System Replacement** tagged with **both** Banking & Financial Services **and** Information Technology. Primary industry = **FIN** (leads naming/tab order). The PM must see **one** consolidated sidebar: shared slots (Testing, Environments, Interfaces, Data & Migration, Operational Readiness, Go-Live) appear **once**, with FIN+ICT content merged as tabs/filters — never two Testing menus or two Environments menus. Pack-only items (e.g. Core Banking Configuration, Technical Debt) still appear. The PM can switch off one unused industry leaf without breaking Core. A thin create path is exercised on one FIN-only and one ICT-only surface plus one shared slot.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | Project with `project_industries` containing **FIN and ICT**; primary = FIN. |
| P2 | Consolidated menu engine live (`menu_item_placements`, system/project switch behaviour). |
| P3 | Merged Environments register; Testing filters from both packs. |
| P4 | Project Settings → Industry Modules / per-project menu switch-off available to PM. |
| P5 | E2E PM user; local then staging (D1). |

---

## 3. Data pack

| Field | Value |
|-------|--------|
| Organisation | Example Retail Bank Ltd |
| Project name | Core Banking System Replacement |
| Industries | FIN (primary) + ICT |
| FIN-only capture | Product Configuration — Example Current Account |
| ICT-only capture | Technical Debt — Legacy batch interest calc |
| Shared environment | Pre-Production — CBS |
| Shared test filter | UAT (visible once) |

---

## 4. Steps, assertions, screenshots

| Step | Action | Assertions | 📷 name |
|------|--------|------------|---------|
| 1 | Open composite project | Loads; both industries reflected in project setup/industry UI | `COMP-01-home` |
| 2 | Full sidebar capture | **One** Testing entry; **one** Environments entry; Interfaces / Data Migration / Readiness not duplicated by pack name; FIN Configuration + ICT Technical Debt (or equiv.) present | `COMP-02-sidebar` |
| 3 | Count menu leaves in Deliver/Test-like section | No parallel “FIN Testing” + “ICT Testing” siblings | `COMP-03-no-dup-testing` |
| 4 | Open Testing | Tab/filter strip can expose SIT/UAT/… from combined packs; primary FIN order respected if product defines order | `COMP-04-testing-merged` |
| 5 | Open Environments | Single register; types suitable for banking+IT (incl. Pre-Production, DR) | `COMP-05-env-merged` |
| 6 | Create Pre-Production environment (validate → save) | Validation + success modal | `COMP-06-env-crud` |
| 7 | Open Interfaces (shared slot) | Single Interfaces home — not separate FIN and ICT interface menus as two section roots | `COMP-07-interfaces` |
| 8 | FIN-only: Core Banking Configuration / Products → create one row | Validation + success modal | `COMP-08-fin-product` |
| 9 | ICT-only: Technical Debt (or Defects) → create one row | Validation + success modal | `COMP-09-ict-debt` |
| 10 | Data Migration or ICT Data landing | Single consolidated entry reachable | `COMP-10-data-migration` |
| 11 | Operational Readiness / Go-Live / Hypercare | Reachable once under readiness section | `COMP-11-readiness` |
| 12 | Project Settings → switch off one non-essential ICT leaf (e.g. a pack page not needed) | Item disappears from sidebar; Core + FIN critical paths remain | `COMP-12-switch-off` |
| 13 | Re-enable or leave documented; confirm Core Risk still open | Industry switch-off did not remove Core RAID | `COMP-13-core-intact` |
| 14 | Theme + console/network sweep | No pageerror; no 5xx on saves | `COMP-14-theme` |

---

## 5. Hard fail conditions (composite-specific)

| ID | Fail if… |
|----|----------|
| F1 | Two visible sidebar entries that are clearly duplicate Testing or Environments for the same project |
| F2 | Industry-named top-level section (“Banking”, “ICT”) reappears as a separate sidebar block contrary to consolidated design |
| F3 | Switching off an industry leaf removes a Core PM item |
| F4 | Primary industry FIN does not lead tab order when the UI exposes pack tabs (if implemented) |
| F5 | Create/save on FIN-only or ICT-only surface skips success modal on amended flows |

---

## 6. Validation & UX rules under test

- Rules 16, 65, 73, 75 (catalogue + placement, never hand-built industry tree), 34.1 parity note for Sim if composite practice exists.  
- Shared-slot merge behaviour from proposal §4 / taxonomy industry maps.

---

## 7. Performance probes

| Probe | Measure |
|-------|---------|
| Sidebar ready | Project enter → menu sections visible |
| Testing merged | Open Testing → filters/tabs interactive |
| Env save | Save → modal |

---

## 8. Simulator parity note

If Simulator supports multi-industry practice projects, repeat steps 1–5 and 8–9. Else **SKIP-SIM** with reason.

---

## 9. Expected end state

- Evidence index proves single Testing/Environments, one FIN-only create, one ICT-only create, switch-off safety.  
- This CS is required when claiming consolidated-menu or composite-project production readiness (approach §8.4).

---

## 10. Out of scope

- Full CBS data migration dress rehearsal.  
- Every FIN and ICT leaf (those belong in CS-IND-FIN / CS-IND-ICT).  
- Other composites (e.g. CON+ICT) — add later as `CS-IND-COMPOSITE-CON-ICT` if needed.  
- Admin entitlement of packs to the organisation.
