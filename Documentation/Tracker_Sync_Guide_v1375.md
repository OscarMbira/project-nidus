# Tracker sync (v1375)

Module 11 of the v1363 differentiator programme. Module code `tracker_sync`.
PRD: `projectprd/v1375_tracker_sync_PRD.md` · Plan: `projectplan/v1375_tracker_sync_plan.md`.

## What it does

Links a project plan to Jira Cloud or Azure DevOps so the plan and the delivery team's board stay in step without double entry.

- **Nidus owns** the task name, planned start and finish, and which tasks are sent. Changes are sent to the tracker within about a minute.
- **The tracker owns** status, % complete, actual start and finish, and the assignee. On a linked task these are read-only in Nidus ("Managed in tracker") until the task is unlinked.
- If someone changes a Nidus-owned field in the tracker, the task shows **Differs in tracker**. Nidus does not overwrite its own value.
- An item deleted in the tracker unlinks its task and keeps the task's values; the project manager is told. A task removed in Nidus gets a comment on its item: "Removed from the project plan in Nidus".
- Only tasks without sub-tasks are sent. Milestones stay in Nidus.

| Tracker status group | Nidus status | % complete | Actual dates |
|---|---|---|---|
| To do | To do | 0 | — |
| In progress | In progress | 50 (can be switched off per project; Azure DevOps Completed / Remaining Work gives the real %) | Actual start = first move out of To do |
| Done | Completed | 100 | Actual finish = moved to Done; cleared if reopened |

Each project has a **status map**: every tracker status can be pointed at any Nidus status.

Assignees are matched by email to a project member. Jira may hide emails; then an exact name held by exactly one member is used. With no match the assignee is left as it was and the task shows a note.

## Who uses it

| Who | Where | What |
|---|---|---|
| Account owner / PMO admin | Integrations & Security › Tracker sync | Add connections, sign in to Jira, enter Azure DevOps tokens, pause, remove, Sync now |
| Project manager (or PMO admin) | Project › Plan & Schedule › Tracker sync (`/pm/tracker-sync`) | Link the project, set the status map, send tasks, unlink, Send again |
| Anyone on the project | Same page (read-only), and each task page | See links, the Sync log, and "Managed in tracker" on a task |
| Planner edition | Settings › Integrations › Tracker sync; Schedule › Tracker sync | Same as Platform; anyone on a plan can link and send |
| Simulator learner | Practice Tracker sync (`/simulator/practice-tracker-sync`) | A practice board: send tasks, move cards, rename, reassign, delete, **Simulate a busy week** |

## Setting up (Platform / Planner)

1. **Jira Cloud:** Integrations & Security › Tracker sync › Add connection (Jira Cloud) › **Sign in**. Sign in with an Atlassian account that can see the Jira projects. If the account reaches more than one site, the first is used and the others are listed.
2. **Azure DevOps:** Add connection (Azure DevOps, with the address such as `https://dev.azure.com/example-org`) › **Enter token**. Create a personal access token with **Work Items (Read & write)**, and enter its expiry date. Admins are reminded 14 and 3 days before it expires.
3. On each project: Tracker sync › **Link** (connection, tracker project, item type, area path for Azure DevOps) › check the **Status map** › **Send tasks**.

Live updates come through a webhook (Jira) or service hooks (Azure DevOps) set up automatically when a project is linked. If that is refused, the link shows "Backup check only" and changes still arrive through the backup check every 15 minutes (Admin can set 30 or 60).

## Notices

- Connection problems (sign-in refused, token expired) go to the organisation's account owner and PMO admins, in the app and by at most one email a day.
- One-task problems (a send failed, an item was deleted in the tracker) go to the project manager.

## Admin

System › Tracker Sync (Admin SQL v293): the defaults (backup check 15 / 30 / 60 minutes, token reminder days, tries before a send fails, items read per check) and a health list of organisations with a tracker. Tokens, webhook secrets and task names are never shown. Every change asks for a reason and is audited.

## Owner set-up (one time)

| Item | Where |
|---|---|
| `TRACKER_TOKEN_KEY` — 32 random bytes, base64. Keep a copy; tokens sealed with it cannot be read without it | Edge Function secret |
| `TRACKER_JIRA_CLIENT_ID`, `TRACKER_JIRA_CLIENT_SECRET` (optional `TRACKER_JIRA_SCOPES`) | Edge Function secrets, from an Atlassian developer console OAuth 2.0 (3LO) app with the Jira API scopes `read:jira-work`, `write:jira-work`, `manage:jira-webhook`, `read:jira-user` (plus `offline_access`) |
| `TRACKER_REDIRECT_URL` — `https://<platform host>/platform/organisation/integrations/tracker-sync/connected` | Edge Function secret; also a callback URL in the Atlassian app |
| `TRACKER_REDIRECT_URL_PLANNER` (optional) — `https://<planner host>/app/settings/integrations/tracker-sync/connected` | Edge Function secret; also a callback URL in the Atlassian app |
| `TRACKER_HOOK_URL` (optional) — only if the hook must use another address than `<SUPABASE_URL>/functions/v1/tracker-hook` | Edge Function secret |
| Deploy `tracker-connect` and `background-job-worker`; deploy `tracker-hook` **with `--no-verify-jwt`** (trackers call it without a Supabase session; the per-link secret in the address identifies the project) | Supabase Edge Functions |
| Switch the module on for an organisation | Admin › System › Modules (`tracker_sync`) |

## SQL run order

Monorepo `SQL/v1760` → `v1761` → `v1762` → `v1763` → `v1764`, then Admin `SQL/v293_tracker_sync_admin.sql`, then monorepo `v1765` (seed), `v1766` (drops the empty v45 `jira_*` tables — kept if any holds rows) and `v1767` (rolled-back tests). Then re-run `SQL/v1251_planner_table_wall.sql`, run the `v1452` menu audit query and `node e2e/tools/tenant-probe.mjs`.

## Technical notes

- Tables: `tracker_settings`, `tracker_connections`, `tracker_connection_tokens` (sealed tokens, service role only), `tracker_connect_states`, `tracker_targets`, `tracker_project_links`, `tracker_status_map`, `tracker_item_links`, `tracker_sync_log`, plus the `sim` equivalents and `sim.tracker_practice_items`. No client grants; pages use the `ts_*` SECURITY DEFINER functions, the worker only `public|sim.ts_w_*`.
- Task triggers: a guard refuses changes to tracker-owned fields of a linked task (`TRACKER_MANAGED: …`); a change to the name or planned dates queues a send; removing a task queues the "removed" comment.
- Jobs (rule 80): `tracker.send` (queued), `tracker.apply` and `tracker.hook` (queued), `tracker.check` (every minute, picks the connections due), `tracker.sync_now` (Sync now), `tracker.renew_hooks` (daily; Jira webhooks expire after 30 days), `tracker.pat_reminders` (daily, organisation time).
- Sync log rows are kept 180 days (background job housekeeping).
- The Simulator practice tracker applies sends and card moves at once in the database; nothing leaves the system.
- Code: `packages/shared/src/trackerSync/trackerSyncService.js`, `packages/ui/src/trackerSync/*` (the task page panel is `TaskTrackerPanel.jsx`, used by `packages/planning/src/screens/schedule/TaskFormScreen.jsx`), `supabase/functions/_shared/tracker/*`, `supabase/functions/_shared/crypto/tokenBox.js`, `supabase/functions/tracker-connect/`, `supabase/functions/tracker-hook/`, `supabase/functions/background-job-worker/handlers/tracker.*.js`.
