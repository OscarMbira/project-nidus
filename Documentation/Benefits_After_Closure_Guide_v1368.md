# Benefits that survive closure — Guide (v1368)

Add-on module `benefits_after_closure` (module 3 of the v1363 programme). PRD: `projectprd/v1368_benefits_after_closure_PRD.md`. Plan: `projectplan/v1368_benefits_after_closure_plan.md`.

## What it does

Most benefits are only realised after a project closes. Before this module, a benefit's owner, its measurements and its reminders stopped with the project. Now:

1. At closure, the project manager **hands each open benefit over**: an owner who keeps measuring it, the first measurement date and a date to review tracking.
2. The owner finds the benefit under **My benefits**. They get reminders and record measurements there.
3. When the benefit is realised, or will not be, the owner **proposes ending tracking**. A PMO admin confirms it or sends it back, and must add a comment either way.
4. The PMO sees every benefit still being tracked on **Benefits After Closure**, with clickable counts, an AI summary and the organisation's settings.

## Where people find it

| Who | Where | What they see |
|---|---|---|
| Project manager, PMO admin | Platform: Project Closure form › Benefits section › **Benefits handover** | One card per open benefit: owner after closure, how often it is measured, first measurement due (not shown for "only when asked"), review tracking by. Hand over one at a time or "Hand over all N". The closure's **Benefits transition** status is worked out from the handover (B10) and can no longer be set by hand. |
| Learner | Simulator: Closing a project › **Benefits handover** | The same handover for the practice project's benefits, plus **Advance one period**. |
| Benefit owner | **My benefits** (Platform `/platform/benefits/my-benefits`; Simulator `/simulator/benefits/my-benefits`) | Count cards: Due or due soon, Overdue, Awaiting confirmation, All. Each card filters the list. Opening a benefit shows the Details, Measurements, History and Audit details tabs, with Record a measurement, End tracking, Extend and an export menu. Simulator: **Advance one period** for each practice project. |
| Project manager, owner | Platform PM home › **Benefits due** card | Shown only when something is due or overdue. Opens My benefits with that filter. |
| PMO admin, portfolio manager | PMO › **Benefits After Closure** (Platform `/pmo/oversight/benefits-after-closure`; Simulator `/simulator/pmo/oversight/benefits-after-closure`) | Cards: Due, Overdue, Awaiting confirmation, Realised this year. Then the list, Review for confirming or sending back an end, Summarise with AI, and export. Platform also has **Incomplete closures** (closures whose transition is not complete) and **Settings**. |
| Admin | System › **Benefits After Closure Defaults** (`/system/benefits-after-closure`) | The system defaults for every organisation without its own values. A reason is required, and every change is audited. |

Notifications link to the benefit on My benefits (`related_entity_type = 'benefit_aftercare_due'`).

## Who may do what (B3)

| Person | View | Record a measurement | Propose end / extend | Confirm end, change owner |
|---|---|---|---|---|
| Benefit owner | Yes | Yes | Yes | No |
| PMO admin of the organisation | Yes | Yes | Yes | Yes |
| Programme / portfolio manager of a linked programme or portfolio | Yes | No | No | No |
| Former project members | Yes | No | No | No |

Access goes through the module's server functions, not through project membership, so it continues after people leave the project.

## Dates and reminders (B4, B8)

- **Next due date** = the measurement date plus one tracking period: a week, a month, a quarter or a year. The first one comes from the handover. A benefit measured "only when asked" has no due date and gets no reminders.
- **Status order**: ended → awaiting confirmation → **overdue** (more than *escalation days* after the due date) → **due** (on or after the due date) → **review** (review-by date reached) → **due soon** (within *lead days*) → on track.
- **Reminders** use the v1352 reminder engine. There are four record types for each of `public` and `sim`: owner before the due date, owner on the due date, PMO when overdue, and owner at the review-by date. Each reminder is an in-app notification. Email goes out only through the daily digest, following each person's Notification Preferences. Each reminder is sent once per due date. Reminders stop once an end is proposed.

## Settings (B7)

| Setting | Default | Range | Set by |
|---|---|---|---|
| Review tracking after | 12 months | 1–120 | PMO admin (organisation), Admin (system default) |
| Remind owners before | 7 days | 0–60 | same |
| Tell the PMO after | 14 days overdue | 1–120 | same |

An organisation can go back to the system defaults with "Use the default values" on the Settings tab.

## AI summary (B9, B9a)

**Summarise with AI** on the PMO page sends at most 60 benefits through the `ai-benefits-summary` Edge Function. It sends only figures: benefit and project names, values, statuses and dates. It never sends owners, measurement notes or closing notes. The result is shown on the page and can be copied, but it is not stored. The button appears only when AI is on for the organisation. Each run uses AI credits; in the Simulator these come from the learner's plan.

## Simulator (B1, B11)

- **Benefits Register** now lists **practice benefits** (`sim.practice_benefits`). Each benefit has routed pages to create, view and edit it, with an Audit tab and export. Benefits Review Plans stay on their own pages. The old Simulator benefit measurement form, and the service that read `public.benefits` from the Simulator, were removed. Their old links now redirect to My benefits.
- **Advance one period** moves the practice project's due and review-by dates one tracking period earlier, so the next measurement falls due now. This drives the same reminders and Overdue status as Platform, with no real-time waiting.

## Data

| Table | Purpose | Client access |
|---|---|---|
| `public.benefit_aftercare`, `sim.benefit_aftercare` | One row per handed-over benefit: owner, next due, review-by, state (`tracking` / `end_proposed` / `ended`), proposed status, notes | None (functions only) |
| `public.benefit_aftercare_events`, `sim.benefit_aftercare_events` | History: handover, measurement, extend, end proposed / confirmed / sent back, owner changed, advance | None |
| `public.benefits_after_closure_settings` | Defaults row (account NULL) and organisation rows | None |
| `sim.practice_benefits`, `sim.practice_benefit_measurements` | Practice benefits and their measurements, scoped to the learner's practice projects | RLS (rule 81) |
| `public.benefits` (`benefit_owner_user_id`, `next_measurement_date`, `current_value`, `last_measured_date`), `public.benefit_measurements` | Existing tables, updated by the functions | Existing RLS |

All reads and changes go through the `benefits_after_closure_*` SECURITY DEFINER functions (SQL v1706), in both `public` and `sim`. Each one checks that the module is on, which project the reader can see (rule 81), and who may act. The practice benefit code uses the Admin ID rule SBEN (Admin v286).

## SQL run order

Monorepo: v1705 → v1706 → v1707 → v1708 → Admin v285 → Admin v286 → v1709 (Simulator sample benefits) → re-run v1251 (Planner wall) → v1711 (Simulator module-check fix) → v1710 (tests, rolls back). Then deploy the Edge Function `ai-benefits-summary` (`supabase functions deploy ai-benefits-summary`).

## Checks

- SQL tests: `SQL/v1710_benefits_after_closure_tests.sql` (T1–T17; rolls back).
- Unit tests: `packages/shared/src/services/__tests__/benefitsAfterClosureService.test.js`, `packages/ui/src/benefitsAfterClosure/__tests__/BenefitsHandoverStep.test.jsx`, Admin `packages/shared/src/__tests__/benefitsAfterClosureAdminServices.test.js`.
- Gate: `e2e/scenarios/BA-01-benefits-after-closure.spec.js` in Chromium, Firefox and Edge.
- Tenant probe: the new tables are listed in `e2e/tools/tenant-probe.mjs`.
