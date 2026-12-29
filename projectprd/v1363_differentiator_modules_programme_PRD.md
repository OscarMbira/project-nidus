# v1363 — Differentiator modules programme (PRD)

**Status:** Draft for owner approval · **Date:** 2026-12-30
**Plan:** `projectplan/v1363_differentiator_modules_programme_plan.md`
**Source:** `Documentation/Nidus_Sales_Funnel_Slide_Brief.md` §7 (modules that would add a sharper differentiator) and the 2026-12-29 product analysis.

This is the **programme** PRD. It fixes the scope, order, app coverage, access model and done rules for twelve new modules. Each module gets its own short PRD and plan (next free version number at the time) just before it is built; those documents decide the module's detail and may not contradict this one without an owner decision.

---

## a) Problem statement

Nidus already solves the core delivery problems (one trusted status, governed approvals, confidence dates, levelling, billing, industry registers, a practice twin of the live system). For the YouTube sales funnel the owner wants a set of further modules that solve real operating problems current PMIS products leave open, and so act as differentiators:

- Sponsors learn a project is late after the date has already moved.
- Lessons are written at closure and never reused; promised benefits are never measured after closure.
- Field work (site diaries, inspections, NGO monitoring visits) happens where there is no network.
- Approvals stall because the sponsor is travelling; managers in target markets live in WhatsApp, not email.
- Clients and donors chase status by email; NGOs rebuild donor reports by hand every quarter.
- Training buyers cannot follow a class or prove competence, only attendance.
- Invoices and actuals are re-keyed into the accounting system.
- Public-sector projects need procurement rules, approval limits and audit-ready records.
- ICT teams will not use a PMIS that ignores their tracker.
- Contractors keep a separate scheduling tool because they need delay and claims analysis a contract accepts.

The production-readiness gate (v1360) is **not** passed. By owner decision (2026-12-30) the twelve modules are built first and the gate fixes follow (§d, D6).

## b) Solution

Build twelve modules, in a fixed order, each switched off behind its own feature flag and tied to subscription plans from day one, with Platform and Simulator delivered together. A shared **module access foundation** (step 0) provides the flag and plan checks every module uses.

| Order | Module | Code | Builds on |
|---|---|---|---|
| 0 | Module access foundation | `module_access` | `admin.feature_flags`, `subscription_plans` |
| 1 | Early-warning project health | `early_warning` | Rule-based dashboard insights, schedule, risks, cost |
| 2 | Lessons that seed the next risk register | `lessons_to_risks` | Lessons Log, Risk register |
| 3 | Benefits that survive closure | `benefits_after_closure` | Benefits module, background jobs |
| 4 | Offline site and field capture | `field_capture` | `useOfflineQueue` (risks, issues, tasks) |
| 5 | Approvals and updates on the move (phone, then WhatsApp / SMS) | `mobile_approvals` | Record lifecycle approvals, PWA |
| 6 | Client and donor portal with evidence | `portal_evidence` | Client portal (`apps/platform/src/modules/pmis-gaps`) |
| 7 | Donor and grant reporting pack | `donor_reporting` | NGO logframe / M&E / grants registers (SQL v1431) |
| 8 | Simulator for training buyers (instructor view + certification path) | `sim_training_buyers` | Team mode, scores, certificates, learning paths |
| 9 | Accounting export | `accounting_export` | Client invoices, actuals (v1353) |
| 10 | Government pack | `gov_pack` | GOV catalogue registers, register engine |
| 11 | Tracker sync (Jira / Azure DevOps) | `tracker_sync` | Public API, webhooks (v1356) |
| 12 | Forensic delay and claims | `delay_claims` | Baselines, Delay Register, schedule engine |

Two pairs were merged by owner decision (D1): phone approvals + WhatsApp / SMS → module 5; Simulator certification path + instructor dashboard → module 8.

## c) User stories

Programme-level stories (module stories live in each module PRD):

1. As the owner, I can switch each module on or off for the whole system from Admin, without a deploy.
2. As the owner, I can set per subscription plan whether each module is included, and (for messaging) a monthly message allowance, from Admin.
3. As an organisation on a plan without a module, I do not see its menus, and its server functions refuse the call.
4. As a user, when a module is switched off, nothing of it appears: no menu, no button, no dashboard card, no empty page.
5. As a Simulator learner, every module that exists in Platform has a practice equivalent in the same release.
6. As a Simulator learner, modules that talk to outside services (accounting export, tracker sync, WhatsApp / SMS) work in practice without contacting any outside service.
7. As a Planner customer, I get early warning (schedule signals only), offline task capture and tracker sync for tasks; other modules are not in Planner.
8. As the owner, I can turn a module on early for one organisation (e.g. a demo or recording account) without turning it on for everyone.
9. As a PMO, every new form, list and record page in these modules follows the existing rules (theme, field help, audit tab, routed pages, exports, row numbers, regional dates, display IDs in URLs).
10. As the owner, each module arrives with its tests, its own end-to-end check, its SQL, its menu placement and its documentation in the same change.
11. As the owner, when all twelve are done, the fix phase starts and the full gate runs with the modules switched on.

## d) Implementation decisions (owner, 2026-12-30)

| ID | Decision |
|---|---|
| D1 | Scope: twelve modules (§b). Phone approvals and WhatsApp / SMS are one module; Simulator instructor dashboard and certification path are one module. |
| D2 | Documents: this programme PRD and plan now; a short PRD and plan per module, agreed with the owner just before that module is built. |
| D3 | Build order as in §b (smallest, foundation-based first; largest and most specialised last). |
| D4 | App coverage: Platform and Simulator in the same change for every module. Modules 5 (WhatsApp / SMS channel), 9 and 11 get a practice version in Simulator with no outside connection (in-app phone preview, a downloadable export file, a simulated tracker). Planner only for modules 1 (schedule signals only), 4 (tasks) and 11 (tasks). Admin holds system-wide settings (provider settings, default thresholds) through its own screens, reason required, audited. |
| D5 | Done = tests written first and passing; one new end-to-end test per module added to the gate, run on its own when the module finishes; owner has run its SQL; field help, menu catalogue + placement, taxonomy updated; committed and pushed when the owner asks. |
| D6 | Every module ships switched off behind its own feature flag. After all twelve: fix phase (email Edge Function, gate blockers), then a full gate with the modules switched on. |
| D7 | Every module checks the organisation's subscription plan from day one. Starting value: included in all paid plans. WhatsApp / SMS has a monthly message allowance per plan (like AI credits). Prices are decided separately before launch. |
| D8 | Module access foundation (step 0) is built first: one read-only check of `admin.feature_flags` (the CLAUDE.md 34.5 read exception) combined with the plan setting and a per-organisation early-access override, exposed as one server function and one shared React hook. Today no shared feature-flag reader exists in Platform or Simulator (only `planner_public_signup` is read, inside SQL v1247). |

## e) Testing decisions

- **Test-first** (App_Guide): each module is built in vertical slices; each slice starts with a failing test.
- **Foundation (step 0):** SQL tests for the access function (flag off → false for everyone; flag on + plan excludes → false; flag on + plan includes → true; early-access override → true for that organisation only; Simulator plan path); unit tests for the shared hook (loading, cached value, off-by-default when the check fails).
- **Each module:** unit tests for its services and calculations; RLS / tenant tests for every new table (rule 81, `check-tenant-rls.mjs`, tenant probe lists the new tables); one e2e test in `e2e/` run alone at module end, with the module's flag switched on for the test organisation.
- **Access gate tests per module:** menu hidden and server function refused when the flag is off or the plan excludes it.
- **Not in this programme:** the full multi-browser gate run, which happens in the fix phase (D6).

## f) Out of scope

- Fixing the current gate failures and the `send-email` security issue — the fix phase after module 12 (D6).
- Prices and launch packaging (D7).
- Buying or configuring outside accounts (WhatsApp Business provider, Xero, Sage, Jira, Azure DevOps): owner actions, listed in each module PRD.
- Admin app modules beyond the settings each module needs.
- Full UI translation (deferred, separate decision).

## g) Further notes

- **Naming:** no component, folder or table is named after an outside brand (rule 26/27). Use neutral names: `tracker_sync`, `accounting_export`, `messaging_channel`; brand names appear only as provider options in data.
- **Background work** (review reminders, sync, message sending) goes through the background-job catalogue and single tick (rule 80); no new cron entries.
- **AI use** (e.g. lessons matching, early-warning narrative) follows the v1272 AI rules: grounded in the database, respects access, AI credits, a person confirms before governed records are written.
- **Owner gates carry forward:** v1272 AI and v1239 Planner launch steps are still owner tasks; modules that depend on them say so in their PRD.
- **Sales use:** modules can be switched on for a recording organisation (US 8) so videos can show them before general release.
