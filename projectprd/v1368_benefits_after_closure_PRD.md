# v1368 — Benefits that survive closure (module 3, `benefits_after_closure`) — PRD

Status: **Agreed with the owner 2026-12-30 (B1–B11, testing, scope). Next: implementation plan v1368.** (programme v1363, module 3, D2).
Programme: `projectprd/v1363_differentiator_modules_programme_PRD.md` · Step 0: `Documentation/Module_Access_Foundation_Guide.md` · Module 1: `projectprd/v1365_early_warning_project_health_PRD.md` · Module 2: `projectprd/v1367_lessons_to_risks_PRD.md`

## a) Problem statement

Most project benefits are realised months or years after the project closes. The project team disperses, the project manager moves on, and nobody is reminded to measure the benefit. Organisations then cannot say whether the money they spent delivered what the business case promised, and the PMO cannot report realised benefits across the portfolio. Nidus already holds the benefits, their owners, targets and measurements, but everything is tied to the live project and stops when the project closes.

What exists today (facts from the codebase and the test database, 2026-12-30):

| Existing piece | What it does | Gap for this module |
|---|---|---|
| `public.benefits` (v40) | Benefit per project / programme / portfolio: owner (`benefit_owner_user_id`), category, type, baseline / target / current / realised values, status (identified … realized, partially_realized, lost, cancelled), `expected_realization_date`, `tracking_frequency` (weekly … annually, on_demand), `last_measured_date` | Nothing uses `tracking_frequency`: no due date, no reminder. Owner is any user; nothing checks the owner can still reach the benefit after closure |
| `public.benefit_measurements`, `benefit_measures`, `benefit_targets` (v40) | Measurements over time with data quality and verification | Entered through project pages; after closure the owner may no longer be on the project |
| Benefits Register, Measures, Realisation Tracking, Post-Implementation Review pages (v1050) | Project-scoped Platform pages | No organisation-wide "after closure" view; no "my benefits" list for owners |
| `public.project_closures.benefits_transition_status` (v963z) | `not_started` / `in_progress` / `complete` flag on the closure record | A flag only: no handover of each benefit, no check that an owner and next measurement exist |
| Benefits Review Plan (v186; Simulator `sim.practice_benefits_review_plans`, v238) | The plan document: how and when benefits are measured | Not linked to reminders |
| Simulator | Benefits Review Plan documents only. **No per-benefit records in `sim`** (no owner, target or measurement rows). `apps/simulator/src/services/benefitsService.js` reads `public.benefits` through `platformDb` | Nothing to track after a practice project closes |
| Background jobs (v1352, rule 80) | Catalogue + single tick, `organisation` time basis for people-facing reminders | No benefits job registered |
| Module access (Step 0) | Catalogue row `benefits_after_closure` exists (Platform, Simulator, sort 30) | — |

Test database: 16 benefits (all with an owner and a project; 14 monthly, 2 quarterly), 24 measurements, closures in all three transition states.

## b) Solution (summary)

Module `benefits_after_closure` (add-on, switched on per plan / early access, Step 0). Platform and Simulator.

1. **Handover at closure.** A Benefits handover step in the closure form lists every open benefit (not realised / lost / cancelled). For each: owner (active organisation member), next measurement date, review-by date (default from settings). The closure's benefits transition status is derived from it (B10). Closing is not blocked; the PMO sees incomplete transitions (B2).
2. **Due dates.** After handover the next due date follows the tracking frequency from the last measurement (B4). `on_demand` benefits have no due date.
3. **Reminders.** Benefit measurements are a record type in the existing reminder engine: before (lead days) and on the due day to the owner; after the escalation window the PMO is told and the benefit shows Overdue. In-app, email via the daily digest (B8).
4. **My benefits.** Owners see their post-closure benefits (Due, Overdue, All), record a measurement and propose to end tracking, without project access (B3, B6).
5. **End of tracking.** Owner proposes the end with a final status and closing note; a PMO admin confirms or sends back with a required comment. At the review-by date the owner is asked to end or extend (B5).
6. **PMO "Benefits after closure".** Organisation-wide list with clickable cards (Due, Overdue, Awaiting confirmation, Realised this year), reassign owner, confirm end, export, and "Summarise with AI" (on demand, not saved; figures only) (B6, B9, B9a).
7. **Home card.** "Benefits due" on the PM / owner home.
8. **Settings.** Admin system defaults (lead 7 days, escalation 14 days, review-by 12 months) with PMO organisation override (B7).
9. **Simulator.** New practice benefits and measurements; handover on the Practice "Closing a project" page; "Advance one period" moves the practice clock (B1, B11). The Simulator benefits service stops reading `public.benefits`.

## c) User stories

1. As a project manager closing a project, I see every open benefit in a Benefits handover step and must name an owner, a next measurement date and a review-by date for each before the benefits transition is complete.
2. As a project manager, I can only pick an owner who is an active member of my organisation; a person who has left is refused.
3. As a project manager, I can still close the project while the handover is incomplete; the transition shows In progress or Not started.
4. As a PMO admin, I see closures whose benefits transition is incomplete.
5. As a benefit owner, I see my post-closure benefits on "My benefits" even if I was never on the project or my project access ended.
6. As a benefit owner, I get an in-app reminder 7 days before a measurement is due and on the due day, and the reminders appear in my daily digest email if I have it switched on.
7. As a benefit owner, I record a measurement (date, value, data quality, note); the next due date moves on by the tracking frequency and the reminders for that period stop.
8. As a PMO admin, I am told when a measurement is 14 days overdue, and the benefit shows Overdue on both lists.
9. As a benefit owner, an `on_demand` benefit never reminds me.
10. As a benefit owner, at the review-by date I am asked to end or extend tracking; extending needs a new date and a reason.
11. As a benefit owner, I propose ending tracking with a final status (realised, partially realised, lost) and a closing note; reminders stop.
12. As a PMO admin, I confirm the end or send it back, and I must write a comment either way.
13. As a PMO admin, I see every post-closure benefit in my organisation, filter by the cards Due / Overdue / Awaiting confirmation / Realised this year, and each card opens the list filtered.
14. As a PMO admin, I can reassign a benefit's owner (active organisation member) and record a measurement on the owner's behalf.
15. As a programme or portfolio manager, I can view post-closure benefits linked to my programme or portfolio, but not change them.
16. As a former member of the closed project, I can view its benefits but not change them.
17. As a PMO admin, I export the post-closure list (Excel, CSV, Word, PowerPoint, XML, JSON, Print).
18. As a PMO admin, I press "Summarise with AI" and get a short summary of realised vs planned benefits; it is not stored and uses only figures, never notes.
19. As a PMO admin, I change lead days, escalation days and the default review-by period for my organisation, or go back to the system defaults.
20. As an Admin user, I change the system defaults with a reason, and the change is audited.
21. As a project manager or owner, a "Benefits due" card on my home shows how many measurements are due or overdue and opens My benefits filtered.
22. As a user in an organisation without the module, I see none of this and the closure flag stays hand-set.
23. As a user, I never see another organisation's benefits, owners or measurements.
24. As a learner, I hand over my practice project's benefits on the Practice "Closing a project" page.
25. As a learner, I press "Advance one period" on My benefits to move the practice clock, see the next measurement fall due (and Overdue if I skip it), record it, and end tracking with a confirmation step.
26. As a learner, I can use "Summarise with AI" on my practice benefits, paid from my plan's credits.
27. As any user, each new field explains itself (field help) and each new page works in light and dark mode and on a phone.

## d) Implementation decisions (answered 2026-12-30)

| # | Question | Answer |
|---|---|---|
| B1 | Simulator scope (no per-benefit records exist in `sim`) | **Full practice copy.** New `sim` practice benefits + measurements (owner, target, due dates) keyed by `practice_project_id`; learners hand benefits over at practice closure and record measurements; time is compressed (a period can be advanced on demand). Also stop the Simulator benefits service reading `public.benefits`. |
| B2 | Handover at closure: what is required, and does it block closing | **Required, blocks the transition, not the closure.** Each open benefit (not realised / lost / cancelled) needs an owner who is an active member of the organisation, a next measurement date and a review-by date. `benefits_transition_status` can only be `complete` when every open benefit is handed over; closing the project is not blocked, and the PMO sees closures whose transition is incomplete. |
| B3 | Who can see and record benefits after closure | **Owner + PMO + sponsors**, through the module's server functions (not project membership). Benefit owner: view, record measurements, update status, end tracking. PMO admins of the organisation: view all, record, reassign owner. Programme / portfolio managers of a linked programme or portfolio: view. Former project members: view only. |
| B4 | Measurement due dates, reminders and escalation | **Due + lead + escalate.** Next due date = last measurement + tracking frequency (the first from the handover's next measurement date). Owner reminded 7 days before and on the due day; if still missing 14 days after, the PMO is told and the benefit shows Overdue. `on_demand` gets no reminders. Daily background job (rule 80), `organisation` time basis, each reminder sent once per period (idempotent). Lead / escalation days are defaults (B7). |
| B5 | When post-closure tracking ends | **Owner ends it, PMO confirms.** The owner proposes the end with a final status (realised, partially realised, lost) and a closing note; a PMO admin confirms or sends it back, with a required comment (rule 53). At the review-by date the owner is asked to end or extend it (new review-by date + reason). Reminders stop once the end is proposed. |
| B6 | Where it appears (pages, menus, dashboard cards) | **My benefits + PMO page + closure step.** (1) "My benefits" routed page for owners: Due / Overdue / All, record a measurement, end tracking. (2) PMO "Benefits after closure" page under PMO oversight with clickable cards (Due, Overdue, Awaiting confirmation, Realised this year; rule 64) and list export (rule 38). (3) A Benefits handover step in the closure form. (4) A "Benefits due" card on the PM / owner home. Simulator: the same for practice projects. Menus via catalogue + placement (rule 75). |
| B7 | Defaults and overrides (Admin / organisation) | **Admin default + organisation override.** Settings: lead days (7), escalation days (14), default review-by period after closure (12 months). System row set in Admin (System › Benefits After Closure Defaults, reason required, audited, narrow exception); a PMO admin can override for their organisation. Same pattern as modules 1 and 2. |
| B8 | Notification channels | **Reuse the v1352 reminder engine.** Benefit measurements become a record type in `public.reminder_record_types` (and the Simulator equivalent): in-app notification per reminder, email only through the daily digest (respects each person's Notification Preferences). No new email sending. The "before" / "on the day" reminders and the PMO escalation of B4 use the engine's lead time, overdue window and markers; anything the engine cannot express (e.g. a second recipient for escalation) is added to the engine, not built separately. |
| B9 | AI (e.g. realisation summary) | **AI realisation summary** on the PMO "Benefits after closure" page: a short summary of realised vs planned benefits across closed projects. Uses AI credits through the AI gate (`startAiRun`, audit + credits), like other AI features. Details in B9a. |
| B9a | AI summary details | **On demand, not saved, both apps.** "Summarise with AI" shows the summary on the page; it can be copied or exported with the list but is not stored. Sends only figures (benefit and project names, values, statuses, dates), never measurement notes or closing notes. Simulator gets it too, using the learner's plan credits. |
| B10 | Existing closure flag `benefits_transition_status` | **Derived from the handover** while the module is on: `not_started` (no open benefit handed over), `in_progress` (some), `complete` (all). The PM no longer sets it by hand. With the module off it stays hand-set as today. Existing closures keep their value until their handover is next saved. |
| B11 | Simulator closure and time | **Closing page + "Advance one period".** The handover step sits on the Practice "Closing a project" page; finishing it hands the practice project's benefits over. On "My benefits" the learner presses "Advance one period" to move that practice project's clock forward one tracking period, which makes the next measurement due and drives the same reminders and Overdue state. No real-time waiting. |

## e) Testing decisions (agreed)

- **SQL tests** (rolled back, one file): handover rules (owner must be an active member; transition derived), due-date maths per frequency, reminder markers (one before, one on the day, one escalation per period), owner access without project membership, former-member and sponsor view-only, end / confirm / send-back with required comment, settings set / inherit, module off → client functions refuse, other organisation never visible, Simulator advance-period and practice handover. Every direct insert lists the table's required columns first (module 2 lesson).
- **Unit tests** for the shared service and the main screens (handover step, My benefits, PMO page, Admin defaults service).
- **Tenant probe** extended with every new table (public and sim).
- **Gate `BA-01`** in Chromium, Firefox and Edge on production builds: early access → a closed gate project with an open benefit → handover in the closure form → owner records a measurement on My benefits → PMO sees it on Benefits after closure. Clean-up in `finally`.
- Checks: field help, tenant RLS, background jobs, native date inputs, unreachable code, shared drift, builds of Platform, Simulator and the Admin module.

## f) Out of scope (agreed)

- Planner (not in this module's app list, D4).
- Benefits at programme / portfolio level that never belonged to a project (they have no closure); they keep today's pages.
- Field-level change history of benefits (rule 63.1 metadata only).
- Immediate (non-digest) emails and messaging channels (module 5 covers messaging).
- Storing AI summaries; AI on notes.
- Benefits Review Plan documents: unchanged, apart from being linked from the handover step.
- Moving existing project-scoped Benefits pages to the register engine (rule 74: they stay hand-built).

## g) Further notes

- Rules in play: 16.x display IDs, 25.1, 28.1, 34.x parity, 38 exports, 40/41/44 lists, 52, 53, 63.1, 64, 65, 66, 70/75 menus, 73, 76/77 field help, 78, 80 background jobs, 81 tenant RLS.
- Admin narrow exception expected (defaults row), same pattern as modules 1 and 2.
