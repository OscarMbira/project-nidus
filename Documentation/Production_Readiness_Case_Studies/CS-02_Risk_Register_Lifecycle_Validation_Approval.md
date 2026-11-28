# CS-02 — Risk register lifecycle (validation, hold, approval)

**Suite:** Production-readiness browser gate  
**Apps:** Platform Risk module (primary); Simulator risk practice in CS-05  
**Primary roles:** Project Manager → Approver (second storageState)  
**Priority:** P0  
**Automation key (planned):** `e2e-cs02-risk-lifecycle`  
**Spec path (planned):** `e2e/case-studies/CS-02-risk-lifecycle.spec.js`

---

## 1. Business story

On East Hub Rollout, the PM logs a schedule risk (“Vendor cutover window slips”), tries to save incomplete data (must fail), uses field help, saves a draft/hold, completes the record, submits for authorisation, and an Approver rejects silent approve (must require justification) then approves with notes. While `unauthorised`, the form stays read-only.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | CS-01 project exists (or seeded project with known `project_code`). |
| P2 | Risk Register menu reachable for PM role. |
| P3 | Record lifecycle / authorisation enabled for risks (or equivalent decide flow). |
| P4 | Approver user seeded with decide permission. |
| P5 | Field help rows exist for risk capture fields (`public.field_help` / aliases). |

---

## 3. Data pack

| Field | Value |
|-------|--------|
| Title | Vendor cutover window slips |
| Description | Risk that the primary vendor cannot meet the London cutover weekend. |
| Category | Schedule (or DB-driven equivalent) |
| Probability / Impact | Mid values that produce a visible score if UI shows one |
| Owner | Seeded team member / PM |
| Hold reason | Waiting for vendor written confirmation |
| Approval justification | Accepted — mitigation plan documented in Issue link follow-up. |

---

## 4. Steps, assertions, screenshots

| Step | Action | Assertions | 📷 name |
|------|--------|------------|---------|
| 1 | Open Risk Register (table default) | Table-List view default; search; `#` column present; Card/Table toggle | `CS02-01-register` |
| 2 | Open Create Risk (routed page, not modal) | Dedicated URL; Back control; Details + Audit tabs (Audit placeholder if unsaved) | `CS02-02-create` |
| 3 | Click Save with empty required fields | Buttons blocked or validation shown; no success modal; no network insert success | `CS02-03-validation` |
| 4 | Open ⓘ on a capture field | Popover shows purpose/examples from DB; no live people names as examples; `listOptions={false}` on people pickers | `CS02-04-field-help` |
| 5 | Enter partial data → Hold/Draft | Record appears in hold/draft queue; can resume | `CS02-05-hold` |
| 6 | Resume draft; complete required fields; if amount field present, type `10k` + Enter | Amount expands per rule 36; Regional formats applied | `CS02-06-amount-shorthand` |
| 7 | Save | Success modal `created` with display ID (e.g. risk reference) | `CS02-07-created` |
| 8 | Confirm URL uses display ID | Loader resolves display ID or UUID | `CS02-08-friendly-url` |
| 9 | Submit for authorisation (if applicable) | Status → `unauthorised` (or product equivalent); edit fields disabled (`fieldset disabled`) | `CS02-09-locked` |
| 10 | As Approver: open decide; leave justification blank | Approve/Reject disabled | `CS02-10-no-silent-approve` |
| 11 | Enter justification; Approve | Success path; status authorised/open; fields editable again for PM as designed | `CS02-11-approved` |
| 12 | Update one field → Save | Success modal `updated` | `CS02-12-updated` |
| 13 | Audit tab | Identity / Classification / Record history populated | `CS02-13-audit` |
| 14 | Return to register; find risk via search | Row visible; export menu present (do not need full file assert) | `CS02-14-list-search` |

---

## 5. Validation rules under test

- Required title/description (and module-required fields) enforced client-side before/at submit.  
- Authorisation cannot complete with whitespace-only justification (rule 53).  
- Unauthorised records are read-only for editors (rule 53).  
- Amount shorthand where amount fields exist (rule 36).

---

## 6. UX / product rules under test

- Non-modal create (rule 65); field help (rule 76); hold/draft (rule 37); success modal (rule 16); Audit tab (rule 63.1); icon-only row actions on list when present (rule 61); default table view (rule 41); row numbers (rule 40/44).

---

## 7. Performance checks

| Metric | Measure |
|--------|---------|
| Register first content | Heading + table/skeleton → rows |
| Create save | Save → success modal |
| Approver decide save | Confirm → status badge change |

---

## 8. Error capture

Same as CS-01. Additionally fail if Approve succeeds while justification textarea is empty (regression of rule 53).

---

## 9. Expected end state

- One active risk with Admin display reference.  
- Approval justification stored.  
- Screenshot/trace evidence for validation failure, lock, and approve paths.

---

## 10. Out of scope

- Monte Carlo / QRA quantitative analysis (separate module).  
- Bulk risk import legend (rule 71) — only assert export/import entry points if visible.  
- Cross-project risk rollup dashboards (clickable cards — rule 64 — optional smoke only).
