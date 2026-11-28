# CS-04 — Schedule task (routed form, regional dates, unsaved guard)

**Suite:** Production-readiness browser gate  
**Apps:** Platform planning / schedule (planning-hub); Planner app smoke optional  
**Primary roles:** Project Manager  
**Priority:** P0  
**Automation key (planned):** `e2e-cs04-schedule-task`  
**Spec path (planned):** `e2e/case-studies/CS-04-schedule-task.spec.js`

---

## 1. Business story

The PM adds a schedule task “Cutover rehearsal — East Hub” using the **routed** task pages (`schedule/tasks/new`, `…/:taskKey`, `…/edit`) — not a modal (rule 65; modal exception withdrawn). Dates use `RegionalDateInput` (not browser `type="date"`). Leaving with dirty fields must prompt the unsaved-changes guard. Save/Update use the success modal.

---

## 2. Preconditions

| # | Precondition |
|---|--------------|
| P1 | Project with Schedule / Plan Sheet (or Tasks) enabled. |
| P2 | `useTaskPage` routes registered in the running shell/module. |
| P3 | Regional & Format settings resolve for the org/project. |
| P4 | `UnsavedChangesProvider` mounted in the app router. |

---

## 3. Data pack

| Field | Value |
|-------|--------|
| Task name | Cutover rehearsal — East Hub |
| Start date | A weekday consistent with org “first day of week” |
| Finish date | Start + 2 business days |
| Parent | Optional — create under a known WBS parent if UI requires |
| Update | Rename to Cutover rehearsal — East Hub (final) |

---

## 4. Steps, assertions, screenshots

| Step | Action | Assertions | 📷 name |
|------|--------|------------|---------|
| 1 | Open Schedule → Tasks (or Plan Sheet entry that links to tasks) | Schedule chrome loads; no pageerror | `CS04-01-schedule` |
| 2 | Navigate to `schedule/tasks/new` (or UI “New task”) | **Full page** form — not dialog overlay; URL matches routed pattern | `CS04-02-new-route` |
| 3 | Inspect date control | Not `input[type=date]`; regional format / calendar; week start matches settings | `CS04-03-regional-date` |
| 4 | Fill name only; click Save | Validation for required dates/fields as designed | `CS04-04-validation` |
| 5 | Complete required fields; do **not** save; click Back or sidebar link | Unsaved-changes guard prompt appears | `CS04-05-unsaved-guard` |
| 6 | Cancel discard; remain on form | Dirty values retained | `CS04-06-stay` |
| 7 | Save | Success modal `created`; task key / display id shown | `CS04-07-created` |
| 8 | Open task view URL by key | Friendly key in URL when available | `CS04-08-view` |
| 9 | Edit → change name → attempt navigate away → Discard | Guard accepts discard; navigates | `CS04-09-discard` |
| 10 | Re-open edit; change name; Save | Success modal `updated` | `CS04-10-updated` |
| 11 | Audit tab on task form | Present with identity/history or empty-state copy for new-then-saved | `CS04-11-audit` |
| 12 | Return to schedule list/board; locate task | Task visible in current view | `CS04-12-listed` |

---

## 5. Validation rules under test

- Required task name / dates per form rules.  
- Finish not before start (if enforced).  
- Native date inputs absent (`check-native-date-inputs` spirit — assert in UI).

---

## 6. UX / product rules under test

- Rule 65 routed forms; rule 52 unsaved guard; rule 79 RegionalDateInput; rule 16 success modal; rule 63.1 Audit; rule 73 Back.

---

## 7. Performance checks

| Metric | Measure |
|--------|---------|
| New task page | Navigation → name field editable |
| Save | Click → modal |
| Schedule return | Task visible without full reload failure |

---

## 8. Error capture

Fail if create still opens a modal shell. Fail if `type="date"` is used. Fail if navigate-away with dirty form skips the guard.

---

## 9. Expected end state

- Task persisted and findable.  
- Evidence of guard accept/cancel paths and regional date control.  

---

## 10. Out of scope

- Resource levelling proposals (v1354).  
- Critical-path algorithm correctness.  
- Full Gantt drag-and-drop (optional later visual test).  
- Import/export of entire schedules.
