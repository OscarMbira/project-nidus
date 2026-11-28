# CS-01 — Project setup & governance baseline

**Suite:** Production-readiness browser gate  
**Apps:** Platform (primary); Simulator practice-project mirror noted in CS-05  
**Primary roles:** Account Owner / PMO Admin → Project Manager  
**Priority:** P0 — blocks deploy if failed  
**Automation key (planned):** `e2e-cs01-project-setup`  
**Spec path (planned):** `e2e/case-studies/CS-01-project-setup.spec.js`

---

## 1. Business story

Example Freight Ltd opens a new delivery project (“East Hub Rollout”). An Account Owner creates the project, sets regional formats, invites a Project Manager, and confirms the project appears correctly in the sidebar and project home — with audit identity and a human-readable project code in the URL.

Fictional org only (CLAUDE.md rule 77): **Example Freight Ltd**, project code pattern from Admin ID Generation, places like London / Dubai in address examples.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | Staging Platform app reachable (`VITE` base URL / port 5173 or CI preview). |
| P2 | E2E user with rights to create projects and open Project Setup. |
| P3 | Active countries exist (`countries.is_active = true`) for country pickers. |
| P4 | Clean or known test organisation; no dependency on leftover UI draft state. |
| P5 | Dark mode may be default; both themes will be spot-checked. |

---

## 3. Data pack

| Field | Value |
|-------|--------|
| Organisation | Example Freight Ltd |
| Project name | East Hub Rollout |
| Project description | Delivery of warehouse systems for the East Hub, London. |
| Country | GB (or active UK row) |
| Currency / date format | From org Regional & Format Settings (do not hard-code `$`) |
| Invitee | `project.manager@company.example` (or seeded PM user) |

---

## 4. Steps, assertions, screenshots

Capture **full-page screenshot** after every step marked 📷. Fail the step if the assertion fails; continue evidence capture on failure where possible.

| Step | Action | Assertions | 📷 name |
|------|--------|------------|---------|
| 1 | Open Platform login | Login form visible; no console pageerror | `CS01-01-login` |
| 2 | Sign in as E2E Account Owner | Lands in authenticated shell; Platform header (not minimal “Project Nidus” only) | `CS01-02-home` |
| 3 | Navigate to project create (menu or `/…/projects/create`) | Create form shown; fields labelled with help where seeded (`FieldLabelWithHelp`) | `CS01-03-create-form` |
| 4 | Click **Save/Create** with required fields empty | Validation blocks save; inline/required messages visible; **no** success modal | `CS01-04-validation-empty` |
| 5 | Fill name + required fields; Save | Blocking **success confirmation modal** (`useSuccessModal`) with display/project code and operation `created` | `CS01-05-success-modal` |
| 6 | OK on modal → project detail/home | URL uses friendly `project_code` (or display id), not raw UUID only | `CS01-06-project-home` |
| 7 | Open **Audit details** tab | Tab visible even after first save; Identity / Classification / Record history cards; no Technical UUID card | `CS01-07-audit` |
| 8 | Open Project Setup → Regional & Format (if in scope for role) | Settings load from DB; country list only `is_active` | `CS01-08-regional` |
| 9 | Update one non-critical setting → Save | Success modal `updated`; toast not used as sole CRUD success | `CS01-09-update-success` |
| 10 | Use **Back** on a secondary page | `navigate(-1)` behaviour; control present above title | `CS01-10-back` |
| 11 | Toggle light ↔ dark on project home | Surfaces readable (`bg-white dark:bg-gray-800` pattern; no `gray-950` full-page shell) | `CS01-11-theme-light`, `CS01-11-theme-dark` |
| 12 | Open project members / invitation entry (smoke) | Page loads under Platform chrome (`isPlatformApp` path if `/app/...`) | `CS01-12-members` |

---

## 5. Validation rules under test

- Required project name (and any other required create fields) cannot submit empty.  
- Country dropdown excludes inactive countries.  
- Success path uses shared success modal with record id + operation.  
- Deep link / post-create URL prefers human-readable project identifier (rules 16.1 / 16.3).

---

## 6. UX / product rules under test

- Rule 16 success modal; rule 63.1 Audit tab; rule 73 Back button; rule 28.1 theme; Layout grey surfaces (theme surface rule); Platform header for `/app/*` platform routes.

---

## 7. Performance checks (soft in CS-01; hard in CS-05)

| Metric | Measure |
|--------|---------|
| Login → shell interactive | Time from submit to sidebar visible |
| Create save round-trip | Click Save → success modal visible |
| Project home LCP proxy | Time to main heading visible |

Record timings in the HTML report annotation; CS-05 applies fail thresholds.

---

## 8. Error capture

- Collect `console.error`, `pageerror`, failed `fetch`/XHR (4xx/5xx) during the journey.  
- Any `pageerror` → **FAIL**.  
- Failed save RPC → **FAIL** even if UI appears unchanged.

---

## 9. Expected end state

- Project “East Hub Rollout” exists with Admin-generated display/project code.  
- Evidence folder contains 12+ screenshots + trace (gate mode).  
- User can reopen the project via friendly URL.

---

## 10. Out of scope

- Full invitation email delivery (assert UI queue / API success only unless mail catcher configured).  
- Industry pack enablement (covered lightly in CS-05 if needed).  
- Billing / subscription changes.
