# CS-IND-ICT — Information Technology

**Suite:** Industry production-readiness (Phase 2, first wave)  
**Pack code:** `ICT`  
**Apps:** Platform (primary); Simulator practice ICT when available  
**Primary roles:** Project Manager on an ICT-tagged project  
**Priority:** P0 for releases touching ICT pack, Requirements (v1338), Environments merge, Defects, Production Readiness  
**Depends on:** Core CS-01; Core gate PASS recommended  
**Automation key (planned):** `e2e-cs-ind-ict`  
**Spec path (planned):** `e2e/case-studies/industry/CS-IND-ICT.spec.js`

---

## 1. Business story

**Example Systems Integrator Ltd** delivers **Customer Portal Rebuild** (industry: Information Technology only). The PM confirms consolidated ICT placements, opens Technology Delivery Overview, creates a Requirements Specification / requirement row (v1338), uses the merged Environments register, opens Development or Releases smoke, runs Testing + Defects (defect create with validation), and opens Production Readiness → Go-Live / Hypercare. Confirms no duplicate Environments/Testing menus.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | Project tagged **only** `ICT`. |
| P2 | Requirements register / FRS surfaces from v1338 available. |
| P3 | Merged Environments register (v1342 / v1467+) live. |
| P4 | Defects register reachable under consolidated Deliver & Test style section. |
| P5 | E2E PM user; Platform URL (local then staging per D1). |

---

## 3. Data pack

| Field | Value |
|-------|--------|
| Organisation | Example Systems Integrator Ltd |
| Project name | Customer Portal Rebuild |
| Industry | Information Technology (`ICT`) |
| Requirement title | Users can reset password via email link |
| Requirement category | Functional |
| Environment title | UAT — Portal |
| Environment type | UAT |
| Defect title | Reset email not sent in UAT |
| Defect severity | High (or DB enum) |
| Release note smoke | RC-1 portal auth |

---

## 4. Steps, assertions, screenshots

| Step | Action | Assertions | 📷 name |
|------|--------|------------|---------|
| 1 | Open ICT project | Friendly project code; shell OK | `ICT-01-home` |
| 2 | Sidebar review | ICT items in consolidated sections; single Testing; single Environments under Project Settings | `ICT-02-sidebar` |
| 3 | Technology Delivery → Delivery Overview | Loads; theme-aware | `ICT-03-overview` |
| 4 | Requirements → All Requirements or Specification | Register/list; Table default; `#`; search | `ICT-04-req-list` |
| 5 | Create requirement empty → Save | Validation; no success modal | `ICT-05-req-validation` |
| 6 | Create valid functional requirement → Save | Success modal `created`; Audit tab; friendly id in URL if applicable | `ICT-06-req-created` |
| 7 | Open Traceability (matrix link) | Page loads or empty state — no crash | `ICT-07-traceability` |
| 8 | Project Settings → Environments | Merged register; types include Dev/Test/SIT/UAT/Production/DR as seeded | `ICT-08-environments` |
| 9 | Create UAT environment (validate then save) | Validation + success modal | `ICT-09-env-crud` |
| 10 | Testing page with ICT filters | Unit/Integration/SIT/UAT/Regression/Performance/Security/DR as filters/tabs — not duplicate menus | `ICT-10-testing` |
| 11 | Defects → create empty → validate → create valid defect | Validation + success modal; list shows row | `ICT-11-defect-crud` |
| 12 | Releases or Deployments landing | Loads; Back on secondary | `ICT-12-releases` |
| 13 | Technical Debt or Cybersecurity landing (smoke) | Loads without pageerror | `ICT-13-debt-or-security` |
| 14 | Production Readiness → Operational Readiness / Go-Live / Hypercare | At least one readiness page loads | `ICT-14-readiness` |
| 15 | Theme toggle + console sweep | Readable; no pageerror; no 5xx on saves | `ICT-15-theme` |

---

## 5. Validation & UX rules under test

- Requirement and defect required fields; Environment create rules.  
- Rules 16, 38 (export entry if list), 41, 44, 61, 63.1, 65, 73, 75, 76, 79 if dates present.  
- Fail if native `type="date"` appears on touched forms.  
- Fail if ICT adds a second Environments or Testing **top-level** menu beside the merged slot.

---

## 6. Performance probes

| Probe | Measure |
|-------|---------|
| Requirements list | Nav → rows/empty |
| Requirement save | Save → modal |
| Defect save | Save → modal |

---

## 7. Simulator parity note

Repeat overview + requirements create + defects create on live Sim ICT/practice routes if present; else **SKIP-SIM** in evidence index.

---

## 8. Expected end state

- One requirement, one UAT environment, one defect (or documented engine-equivalent).  
- Evidence of merged Environments/Testing and Production Readiness entry.

---

## 9. Out of scope

- Full architecture decision records suite.  
- Penetration test evidence upload.  
- Composite with Banking (see `CS-IND-COMPOSITE-FIN-ICT`).  
- Planner-only schedule depth (Core CS-04).
