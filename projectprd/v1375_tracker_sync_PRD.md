# v1375 — Tracker sync (Jira / Azure DevOps) — PRD

**Module 11 of the v1363 differentiator programme** · module code `tracker_sync` · Apps: Platform, Simulator (simulated tracker), Planner (tasks)
Programme PRD: `projectprd/v1363_differentiator_modules_PRD.md` · Programme plan: `projectplan/v1363_differentiator_modules_programme_plan.md`
Status: **Agreed 2027-01-01** (T1–T11; T2 amended by plan decision 2)

---

## a) Problem statement

ICT delivery teams plan and track their day-to-day work in an issue tracker (Jira Cloud or Azure DevOps Boards). The project manager plans the same work in the Nidus schedule (`tasks`). Today the two never meet. The PM copies progress by hand, the schedule goes stale, and early warning (module 1) reads old data. The programme PRD says: *"ICT teams will not use a PMIS that ignores their tracker."*

**Facts found in the codebase and database (2027-01-01):**
- **Leftover scaffolding, never used:**
  - v29 added `integrations`, `integration_sync_log`, `external_item_mappings` and `integration_webhooks`.
  - v45 added `jira_connections`, `jira_sync_logs`, `jira_field_mappings`, `jira_item_mappings` and `jira_webhooks`.
  - All are in `public` and all have **0 rows**.
  - The v45 table stores `api_token` as plain text.
  - `packages/shared/src/utils/jiraIntegration.js` calls Jira from the browser with Basic auth, and nothing imports it.
  - The `/integrations` pages (`IntegrationsHomePage` / `IntegrationConfigPage` / `IntegrationSyncPage`, routed in v963) are a general catalogue that uses the v29 tables. They are not a working sync.
- **Tasks:** `public.tasks` (Platform / Planner, `project_id`) and `sim.tasks` (Simulator, `practice_project_id`) have identical columns: `task_code`, `task_name`, `status_id`, `assigned_to_user_id`, planned / actual dates, `percentage_complete`, `row_version`, `custom_fields`, etc.
- **Patterns to reuse:**
  - v1374 accounting export: sealed OAuth tokens with an Edge Function secret key (`ledger-connect`), `ae_w_*` service-role worker functions, background jobs with retry, and a practice provider in Simulator with no outside call.
  - v1356 public API / webhooks: signed inbound calls through an Edge Function.
  - v1352: the background job catalogue (rule 80).
  - v1363 step 0: module access (`module_available`, `menu_items.module_code`).
- **The module switch** `module.tracker_sync` must exist in `admin.feature_flags`, seeded off.

## b) Solution

A **Tracker sync** add-on module (`tracker_sync`) keeps Nidus schedule tasks and tracker items in step. Each field has **one owner**:
- **Nidus owns the plan:** name, planned dates, and which tasks are sent.
- **The tracker owns the work:** status, % complete, actual dates and assignee.

How it works:
1. **Organisation connections.**
   - An organisation admin connects Jira Cloud (OAuth) or Azure DevOps (a personal access token, or PAT, from a service account).
   - Tokens are sealed server-side with an Edge Function secret key and never shown again.
   - An organisation may have several connections.
2. **Project link.** The PM links a project to one connection and one target (a Jira project, or an Azure DevOps project with area path and item type), then reviews the status map.
3. **Send tasks.**
   - The PM ticks leaf tasks (or a whole phase) and sends them. Each becomes a tracker item, and the task shows the item's key and link.
   - Later edits to the name or planned dates are queued and sent within about a minute.
4. **Take progress back.**
   - Tracker changes arrive through signed webhooks / service hooks, with a 15-minute check as backup.
   - They update status, % complete, actual dates and assignee on the linked task. The task then shows those fields as "Managed in tracker".
   - Differences in Nidus-owned fields are flagged, never silently overwritten.
5. **Sync log and notices.** Every change in or out is written to a per-project sync log. Failures reach whoever can fix them (T11).
6. **Neutral core, thin providers.**
   - Tables, functions, folders and components use `tracker_*` names.
   - Each provider (`jira_cloud`, `azure_devops`, `practice`) is one adapter file behind the same worker, as in v1374.
7. **Other apps.**
   - **Simulator** gets the same screens over a **practice tracker** (no outside call), with a board the learner drives.
   - **Planner** gets the same feature for its plans.
   - **Admin** holds the system defaults and a health view.
8. **Clean-up:** the empty v45 `jira_*` tables and the unused `jiraIntegration.js` are removed.

## c) User stories

**Connections (organisation admin)**
1. As an Account Owner or PMO Admin, I can open Tracker sync and see my organisation's connections, each with its provider, status (Connected / Needs attention / Needs a new token / Paused) and last successful sync.
2. As an organisation admin, I can connect Jira Cloud by signing in to Atlassian and approving access, and then see the connection as Connected with the site name.
3. As an organisation admin, I can connect Azure DevOps by entering the organisation URL, a PAT and its expiry date. The PAT is checked before saving and never shown again.
4. As an organisation admin, I can replace a PAT on an existing connection without losing any project links or item links.
5. As an organisation admin, I am reminded 14 and 3 days before a PAT expires, in the app and by email.
6. As an organisation admin, I can pause and resume a connection. While it is paused, nothing is sent or read, and queued changes wait.
7. As an organisation admin, I can remove a connection only after confirming. Its project links are removed, and its tasks keep their last synced values.
8. As an organisation admin, I can press "Sync now" on a connection.
9. As a project member who is not an organisation admin, I cannot see tokens or change connections.

**Project link (PM)**
10. As a PM, I can link my project to one of my organisation's connections and choose the tracker project. For Jira I can also choose the default issue type; for Azure DevOps, the area path and work item type.
11. As a PM, I see the status map pre-filled from the tracker's status groups, and I can change which Nidus task status each tracker status maps to.
12. As a PM, I can switch off the 50 % "In progress" step, so In Progress leaves % complete unchanged.
13. As a PM, I can change or remove the project link. Removing it unlinks all tasks and keeps their values.

**Sending tasks**
14. As a PM (or anyone with schedule-edit rights), I can pick leaf tasks, or "send all leaf tasks in this phase", and send them. Each becomes a tracker item with name, description and planned dates.
15. As a PM, I cannot send summary tasks, milestones or tasks with subtasks, and the picker explains why.
16. As a PM, I see each linked task's item key, with a link that opens the item in the tracker.
17. As a PM, when I change a linked task's name or planned dates, the change reaches the tracker within about a minute. Several quick edits are sent once.
18. As a PM, I can unlink a single task, which gives me back control of its tracker-owned fields.

**Taking progress back**
19. As a PM, when the team moves an item, the task's status, % complete and actual start / finish update automatically (T2 rules).
20. As a PM, on a linked task the status, % complete, actual dates and assignee are read-only, with a "Managed in tracker" label.
21. As a PM, when the item's assignee is a member of my project (matched by email), the task's assignee follows. When not, the task keeps its assignee and shows "assignee not on project".
22. As a PM, when someone renames the item or moves its dates in the tracker, the task shows "differs in tracker" and the sync log says what differs. My plan is not changed, and the tracker is not overwritten until I next edit that field.
23. As a PM, when an item is deleted in the tracker, the task is unlinked and kept with its last synced values, and I get an in-app notice.
24. As a PM, when I delete a linked task, the tracker item is kept and gets the comment "Removed from the project plan in Nidus".
25. As a PM, updates that arrive out of order never move a task backwards.
26. As a PM, if a webhook call is missed, the 15-minute check still brings the change in.

**Sync log and notices**
27. As a PM, I can open the project's sync log, showing time, direction, task, item key, what changed and the result. It opens as a table by default, with search, sort and export.
28. As a PM, I get an in-app notice when a change to one of my tasks fails after all tries.
29. As an organisation admin, I get an in-app notice and an email when a connection stops working: token refused or expired, webhook not renewed, or tracker not answering.
30. As anyone, I see tracker changes in early warning signals, just like manual progress updates.

**Simulator (practice tracker)**
31. As a Simulator learner, I find a practice tracker connection for my organisation the first time I open Tracker sync. There is nothing to sign in to.
32. As a learner, I can link my practice project to the practice tracker and send leaf tasks, exactly as on Platform.
33. As a learner, I can open the Practice tracker board (To Do / In Progress / Done), move items, change the assignee, rename an item and delete one. My practice plan reacts: status, %, dates, locks, flags and the sync log.
34. As a learner, I can press "Simulate a busy week" to move a random set of items forward and watch the plan and early warning react.
35. As a learner, I can be sure that nothing I do contacts an outside service.

**Planner**
36. As a Planner account owner, I can create Jira / Azure DevOps connections on Tracker sync in settings.
37. As a Planner user who can edit a plan, I can link the plan, send leaf tasks and see progress come back, with the same labels, flags and log as Platform.

**Admin**
38. As an Admin operator with `system.tracker_sync.view`, I can see the system defaults and a per-organisation health view (connections, last successful sync, failure count). It shows no tokens, item titles or task names.
39. As an Admin operator with `system.tracker_sync.edit`, I can change the backup check interval (15 / 30 / 60), PAT reminder days, tries before failure and items per check. A reason is required, and the change is audited.

**Access**
40. As anyone in an organisation without the module (switch off, plan excluded, no override), I do not see Tracker sync menus, linked-task labels or send actions. The server refuses its functions with `module_off`.

## d) Implementation decisions

| # | Decision | Answer |
|---|----------|--------|
| T1 | Sync direction and which side owns each field | **Each field has one owner (owner, 2027-01-01).** Nidus owns the plan: task name, planned start / finish, and which tasks are sent (the first send creates the tracker item). The tracker owns the work: status, % complete, actual start / finish and assignee. No field is written on both sides, so there are no conflicting edits to settle. |
| T2 | Which fields sync | **Recommended set (owner, 2027-01-01).** Nidus → tracker: task name → Summary / Title; description on create only; planned start / finish → Start / Due (Jira) or Start / Target Date (Azure DevOps). Tracker → Nidus: status through a per-connection status map (default by status group: To Do / In Progress / Done → Not started / In progress / Completed); % complete derived as 0 / 50 / 100 (the PM can switch off the 50 % step; Azure DevOps Completed + Remaining Work gives the real %); actual start = first move out of To Do; actual finish = move to Done (cleared on reopen); assignee matched by email to a project member (no match → unchanged, with an "assignee not on project" note). *Plan amendment 2027-01-01: when Jira hides the e-mail, match by exact display name if exactly one project member has it (logged as "matched by name").* Only leaf tasks are sent (no summary tasks, milestones or parents); the PM picks tasks or "send all leaf tasks in this phase". |
| T3 | Conflict rule | **Five rules (owner, 2027-01-01).** (1) On linked tasks the tracker-owned fields are read-only in Nidus ("Managed in tracker" label + item link); unlinking gives control back. (2) Nidus sends its fields only when they change in Nidus. A tracker-side edit of a Nidus-owned field stays until the next Nidus edit; it is noted in the sync log and flags the task "differs in tracker". It is never overwritten without a Nidus edit. (3) Item deleted in the tracker → task unlinked and kept, last synced values stay, never deleted. (4) Task deleted in Nidus → tracker item kept, a comment "Removed from the project plan in Nidus" added, link dropped. (5) Each update carries the tracker's updated time; an update older than the last applied is ignored. |
| T4 | How often (webhook vs background job) | **Webhooks + 15-minute check (owner, 2027-01-01).** Nidus → tracker: a change to a linked task's name or dates queues a job (rule 80, dedupe per task); the worker sends it within about a minute, with retry and back-off. Tracker → Nidus: signed webhook / service-hook calls to an Edge Function, with Jira registrations renewed by the connection before their 30-day expiry. A background check runs every 15 minutes per connection for items updated since the last check, as a safety net; it also covers Azure DevOps organisations that do not allow service hooks. "Sync now" on the connection. The check interval is a system default the Admin app can raise (30 / 60 min). |
| T5 | What the sync links to on our side (tasks only, or RAID issues too) | **Schedule tasks only (owner, 2027-01-01).** RAID issues (`public.issues`) are left for a follow-up PRD. The link table stores a record type next to the record id, so another type can be added later without redesign. |
| T6 | Scope of a connection (per organisation, per project) and who sets it up | **Organisation connects once, PM links each project (owner, 2027-01-01).** The Account Owner or a PMO Admin creates organisation connections. Several are allowed, e.g. one Jira site and one Azure DevOps organisation. Tokens are sealed server-side and never shown. This matches v1609 (integrations for admins only) and v1374 (ledger connections). The project's PM links the project to one connection and target (Jira project + optional default issue type; Azure DevOps project + optional area path + work item type) and reviews the status map (defaults pre-filled). One target per Nidus project; several Nidus projects may share a tracker project. The PM and anyone with schedule-edit rights on the project send tasks; team members see "Managed in tracker" but change nothing. |
| T7 | How to connect (OAuth app vs API token) per provider | **Jira: OAuth; Azure DevOps: PAT (owner, 2027-01-01).** Jira Cloud: OAuth 2.0 (3LO) through one app we register with Atlassian (owner action + 2 Edge Function secrets), storing a sealed refresh token. This lets us register and renew webhooks through the API. Same flow as the v1374 ledger connection. Azure DevOps: a personal access token from a service account (scopes Work Items read & write + Service Hooks, to be confirmed in the plan), sealed on save and never shown again. Its expiry date is stored, and connection admins are reminded 14 and 3 days before by a background job. On expiry the connection shows "Needs a new token" and syncing pauses without data loss. Microsoft Entra ID sign-in is a later follow-up. |
| T8 | What happens to the v29 / v45 leftover tables and code | **Clean up v45 only (owner, 2027-01-01).** Drop the five empty, unused v45 tables (`jira_connections`, `jira_sync_logs`, `jira_field_mappings`, `jira_item_mappings`, `jira_webhooks`), which model a plain-text token. Delete `packages/shared/src/utils/jiraIntegration.js` (no importers, rule 78). Leave the `/integrations` catalogue pages and the v29 tables alone, as a separate feature, except that any Jira / Azure DevOps catalogue entry points to the new Tracker sync page. New tables are named `tracker_*`. |
| T9 | Simulator simulated tracker | **Practice tracker with a learner-driven board (owner, 2027-01-01).** Same pattern as the v1374 practice ledger: provider `practice` (no internet calls, no token), one connection per organisation created on first visit, Simulator only (Platform never offers it). The learner links a practice project and sends leaf tasks; the practice adapter writes to `sim.tracker_practice_items`. A "Practice tracker" tab shows a To Do / In Progress / Done board where the learner plays the delivery team (move, reassign, rename, delete). Each change runs the same code path as a real webhook: plan updates, locks, "differs in tracker" flags and the sync log. Same status map and T2 / T3 rules; no 15-minute check. Includes a "Simulate a busy week" button that moves a random set of items forward. |
| T10 | Planner coverage | **Same feature, Planner roles (owner, 2027-01-01).** The Planner account owner creates connections on the shared "Tracker sync" settings page; anyone who can edit the plan links it and sends leaf tasks. Labels, flags and sync log come from shared `packages/ui` / `packages/planning` code. New `tracker_*` tables go on the Planner allow-list (generator script, v1251 wall); access is only through SECURITY DEFINER functions. Which Planner plans include the module is a module-access setting in Admin (default per D7: all paid plans). |
| T11 | Admin defaults and error notices | **System defaults in Admin; notices go to whoever can act (owner, 2027-01-01).** A system defaults row, changed only through audited Admin functions: backup check interval 15 min (15 / 30 / 60); PAT expiry reminders 14 and 3 days before; tries before an outgoing change fails: 5; most items read per check per connection: 500 (the rest are read at the next check). Organisations cannot change these values. Admin health view per organisation: connection count, last successful sync, failure count, with no tokens, item titles or task names. Connection problems (token expired or refused, webhook not renewed, tracker not answering after all tries) → connection admins (Account Owner / PMO Admin; Planner account owner), as an in-app notice and an email. One-task problems (a change that failed after all tries, an item deleted in the tracker) → the project's PM, as an in-app notice only. Everything else (e.g. assignee not on project) → the task flag and the sync log only. |

## e) Testing decisions

- **Seams:**
  - SQL functions, tested in a rolled-back SQL test script (as v1756):
    - link / unlink;
    - send queueing and dedupe;
    - the function that applies a tracker update (status map, % rules, actual dates, assignee match, out-of-order updates, deleted items);
    - the "differs in tracker" flag;
    - the module gate;
    - tenant isolation.
  - Provider adapters (Vitest, HTTP mocked):
    - Jira and Azure DevOps request building;
    - reading webhook payloads and updated-since pages;
    - token refresh;
    - checking webhook signatures and shared secrets.
  - Shared UI (Vitest + RTL):
    - connection list and forms;
    - project link and status map;
    - send picker (leaf tasks only);
    - "Managed in tracker" / "differs in tracker" states;
    - sync log;
    - practice board.
- **Tenant probe:** every new `tracker_*` table reads 0 rows as a user of another organisation, and `check-tenant-rls` is clean.
- **Module gate e2e `TS-01`**, in Chromium, Firefox and Edge:
  - Platform: the admin views connections; the PM links a project and sends tasks.
  - Simulator practice flow, run end to end:
    - link, then send;
    - move items on the board;
    - check the plan updates and the locks;
    - rename an item and check the "differs" flag;
    - delete an item and check it is unlinked;
    - Simulate a busy week;
    - export the sync log.
  - Planner: link and send through the same shared screens.
- **Live provider check** (owner-assisted, not in CI): one round trip each against the owner's Jira Cloud and Azure DevOps test projects:
  - connect;
  - send 3 tasks;
  - move an item;
  - progress arrives by webhook, and again, with the webhook switched off, through the 15-minute check.
- **Done** means all of the following:
  - all of the above pass;
  - the owner has run the SQL;
  - the tenant probe is clean;
  - the v1452 menu audit is clean;
  - field help is at 100 % for the new screens in Platform, Simulator, Planner and Admin;
  - TS-01 passes in all 3 browsers.

## f) Out of scope

- Syncing RAID issues, risks or any record other than schedule tasks (follow-up PRD; the link table is ready).
- Full two-way sync of the same field, and settling conflicting edits.
- Summary tasks, milestones, parent / child structure, dependencies, sprints, story points, comments and attachments.
- Importing existing tracker items as new Nidus tasks (the flow starts from Nidus tasks). Linking an existing item to an existing task by key could be added later.
- Microsoft Entra ID sign-in for Azure DevOps; Jira Data Center / Server (Cloud only); other trackers.
- Organisation-level overrides of the system defaults.
- Changes to the general `/integrations` catalogue pages and the v29 tables, apart from pointing any Jira / Azure DevOps entry to Tracker sync.
- Full UI translation (deferred programme-wide).

## g) Further notes

- **Naming (programme rule):** no table, folder or component is named after an outside brand. Use `tracker_*`. "Jira" and "Azure DevOps" appear only as provider options in data.
- **Owner actions:**
  1. Create an Atlassian developer app (OAuth 2.0 3LO) with the Jira scopes listed in the plan and the redirect URL. Set Edge Function secrets for its client id and secret.
  2. Set an Edge Function secret for the tracker token sealing key and one for the webhook signing secret (exact names in the plan).
  3. Provide a Jira Cloud test site and project, and an Azure DevOps test organisation and project with a service account and PAT, for the live check.
  4. Run the SQL, switch `module.tracker_sync` on, and add early-access overrides for the gate organisations.
- **Dependencies:**
  - module access foundation (v1363 step 0);
  - background jobs catalogue (v1352);
  - Edge Function hosting for the sign-in callback and webhook endpoints (as v1374 `ledger-connect`).
- **Early warning:** because progress now arrives automatically, module 1's schedule signals become more reliable. No change to early warning itself is planned.
- **Cost note:** the 15-minute backup check adds up to 96 small reads per connection per day. It stops early when nothing has changed, and Admin can lengthen the interval.
