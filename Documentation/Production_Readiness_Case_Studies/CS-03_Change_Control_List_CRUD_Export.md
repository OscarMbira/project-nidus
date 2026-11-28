# CS-03 — Change control (list UX, CRUD, export)

**Suite:** Production-readiness browser gate  
**Apps:** Platform Change module  
**Primary roles:** Project Manager  
**Priority:** P0  
**Automation key (planned):** `e2e-cs03-change-control`  
**Spec path (planned):** `e2e/case-studies/CS-03-change-control.spec.js`

---

## 1. Business story

A scope change (“Add dual-control goods-out scan”) is raised against East Hub Rollout. The PM uses the Change Log/register list (table default), proves search/sort/row numbers/view toggle, fails validation on empty create, successfully creates and updates the change, opens View with export options, and confirms branding does **not** recolour informational ID text.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | Seeded project with Change Log / Change Register menu. |
| P2 | PM can create and edit changes. |
| P3 | At least one existing change row optional (for sort/search density); create path must work on empty list. |
| P4 | Organisation branding may be active — ID columns must stay theme colours (rule 72). |

---

## 3. Data pack

| Field | Value |
|-------|--------|
| Title | Add dual-control goods-out scan |
| Description | Introduce dual-control scanning at goods-out to reduce dispatch errors. |
| Category / type | Scope (or DB enum) |
| Priority | Medium |
| Schedule impact note | +3 days on cutover rehearsal task (text or linked field as UI allows) |
| Update title suffix | — revised after vendor estimate |

---

## 4. Steps, assertions, screenshots

| Step | Action | Assertions | 📷 name |
|------|--------|------------|---------|
| 1 | Open Change register | Default **Table-List**; search bar; Card ⊞ / Table ≡ toggle; `#` first column | `CS03-01-list-table` |
| 2 | Switch to Card view | `#N` badges via row-number utility; same search | `CS03-02-list-card` |
| 3 | Return to Table; click a sortable header twice | Asc then desc indicators; `#` not sortable | `CS03-03-sort` |
| 4 | Open Create Change (routed) | Form + Audit tab placeholder; Back button | `CS03-04-create` |
| 5 | Save empty | Validation; Save disabled or errors; no success modal | `CS03-05-validation` |
| 6 | Fill required; Save | Success modal `created` + display/log ID | `CS03-06-created` |
| 7 | Open View | Icon-only View from row (`RowActionButton`); detail page | `CS03-07-view` |
| 8 | Open Export on record or list | Dropdown shows Excel/Word/PowerPoint/CSV/XML/JSON/Print (as implemented) | `CS03-08-export-menu` |
| 9 | Edit → change title → Save | Success modal `updated` | `CS03-09-updated` |
| 10 | Confirm Log/Change ID text colour | ID uses standard blue/mono classes — not org brand green/other from text overrides | `CS03-10-id-colour` |
| 11 | Delete (or Archive) with confirm | Confirmation dialog (modal OK for confirm); success `deleted` or status archived per product | `CS03-11-delete-confirm` |
| 12 | List after delete/archive | Record gone or filtered; no pageerror | `CS03-12-list-after` |

---

## 5. Validation rules under test

- Required change title (and module-required fields).  
- Confirm-before-delete (destructive action).  
- Update persists and shows updated success modal.

---

## 6. UX / product rules under test

- Rules 38/38.1 export entry points; 40/40.1 sort + default alpha-then-created where client-sorted; 41 view toggle default list; 44 row numbers; 61 icon-only View/Edit/Delete; 65 routed forms; 72 branding must not recolour ID text; 16 success modal.

---

## 7. Performance checks

| Metric | Measure |
|--------|---------|
| List paint | Menu click → table headers visible |
| Create save | Save → modal |
| View open | Row View → detail heading |

---

## 8. Error capture

Fail on pageerror; fail if export menu throws; fail if success toast is the only create confirmation (rule 16 — modal required on amended save flows).

---

## 9. Expected end state

- Evidence of list UX, validation failure, create, update, export menu, and destructive confirm.  
- If delete is soft-archive only, document actual behaviour in the run report.

---

## 10. Out of scope

- Full binary comparison of exported PPTX/DOCX bytes.  
- Full change-approval workflow if separate from CS-02 lifecycle (add only if same engine).  
- Cost ledger postings.
