# v1375 — Tracker sync (Jira / Azure DevOps): implementation plan

PRD: `projectprd/v1375_tracker_sync_PRD.md` (T1–T11 agreed 2027-01-01) · Programme: v1363 module 11 · Module code `tracker_sync` (Platform + Simulator + Planner; Admin defaults)

Status: **Draft for owner approval 2027-01-01 — plan questions 1–3 answered.**

---

## 1. Approach

- **One permission path.**
  - New tables have RLS on and no client grants, with `GRANT ALL … TO service_role` in the same file (v1749 lesson).
  - Every read and write goes through `public.ts_*` / `sim.ts_*` SECURITY DEFINER functions. Each one checks:
    - `module_available('tracker_sync', app)`;
    - the caller's organisation, through the rule 81 set helpers;
    - the caller's role:
      - connections: Account Owner / PMO Admin (Planner: account owner);
      - project link and status map: the project's PM;
      - send / unlink: PM or schedule-edit rights on the project.
  - The functions return `pe_fail`-style answers.
  - The worker uses only `public.ts_w_*` (service role).
- **Neutral core, thin providers.**
  - Tables, functions, folders and components use `tracker_*` / `ts_*` names; `provider` is data (`jira_cloud` / `azure_devops` / `practice`).
  - Each provider is one adapter in `supabase/functions/_shared/tracker/` with the same calls:
    - `listTargets` (projects, item types, area paths, statuses with their group);
    - `createItem`, `updateItem`, `addComment`;
    - `getItem`;
    - `listUpdatedSince(since, limit)`;
    - `registerHook` / `renewHook` / `removeHook`;
    - `refreshToken` (Jira only).
  - Handlers stay host-neutral (rule 80). Only the adapters talk HTTP.
- **A webhook is a hint, not data.**
  - An inbound call only says "item X changed". The `tracker-hook` Edge Function checks the per-link secret in the call, then queues `tracker.apply` for that item, with dedupe key `item id + updated time`.
  - The worker then reads the item through the API (`getItem`) and applies it.
  - So a forged or replayed call can at most cause one extra read, and the same apply path serves webhooks, the 15-minute check and the practice board (T9).
- **Applying an update (T2, T3).**
  - One SQL function, `ts_w_apply_item(link_id, item jsonb)`, with a sim copy, does the following:
    1. Ignores the update if its `updated_at` is not newer than the last one applied (T3-5).
    2. Maps the status through the project's status map, derives % complete and actual dates (T2), and matches the assignee by email to a project member.
    3. Writes the task with the session flag `nidus.tracker_apply = on`.
    4. Compares the item's name and dates with the last values Nidus sent, and sets or clears the "differs in tracker" flag.
    5. Writes the sync log.
  - A deleted item → unlink, keep the values, and send the PM a notice (T3-3).
- **Locks and outgoing changes: triggers on `public.tasks` and `sim.tasks`.**
  - **BEFORE UPDATE:** if the task is linked and a tracker-owned field changes without the apply flag, the update is refused with a plain message ("Managed in tracker — unlink the task to change it"). This is the server-side guard for T3-1; the UI also shows the fields as read-only.
  - **AFTER UPDATE:** if a linked task's name or planned dates changed (and not by the apply path), `tracker.send` is queued, deduped per task (T4).
  - **Soft delete / delete:** queue the "Removed from the project plan in Nidus" comment and drop the link (T3-4).
  - The triggers start with a cheap check: return at once unless the task id is in `tracker_item_links` (indexed).
- **Connecting (T7). New Edge Function `tracker-connect`, modelled on `ledger-connect`:**
  - **Jira:**
    - `start` returns the Atlassian sign-in URL with a signed one-time `state`;
    - `callback` swaps the code for tokens, reads the accessible site (cloud id, name), seals the tokens and stores them through a service-role SQL function.
  - **Azure DevOps:** `pat` checks the PAT with one read call against the organisation URL, seals it and stores it with its expiry date.
  - **Both:** `targets` lists projects, item types, area paths and statuses for the link form (cached in SQL).
  - **Sealing:** the existing `tokenBox.js` is reused, moved to `_shared/crypto/tokenBox.js` and given the name of the key it uses as a parameter (key decision in §5).
- **Webhook registration (T4).** Linking a project registers the hook, and unlinking removes it.
  - **Jira:** dynamic webhook through the REST API, filtered by JQL `project = <key>`, for `jira:issue_updated` and `jira:issue_deleted`. The URL carries the link's secret. A daily `tracker.renew_hooks` job renews hooks older than 20 days (they expire at 30).
  - **Azure DevOps:** a service-hook subscription for work item updated and deleted in the target project, with the secret in a header. If the organisation refuses the subscription, the link is saved with the note "Backup check only (every N minutes)".
- **Backup check (T4).** The `tracker.check` job runs every minute as a dispatcher:
  - It picks the connections whose last check is older than the interval setting (default 15 minutes).
  - For each, it calls `listUpdatedSince(last_check_at - 2 min, limit 500)`:
    - Jira: JQL `project in (...) AND updated >= …`;
    - Azure DevOps: WIQL on `System.ChangedDate`.
  - It queues `tracker.apply` for linked items only.
  - It stops early when nothing has changed.
- **Practice tracker (T9).**
  - The `practice` adapter has no HTTP: it reads and writes `sim.tracker_practice_items`.
  - The board's moves call `sim.ts_practice_move|rename|reassign|delete`. Each changes the practice item and then calls the same `sim.ts_w_apply_item` in the same transaction, so the learner sees the plan change at once.
  - "Simulate a busy week" moves about 30 % of the open items forward one column and completes some In Progress ones, all in one transaction.
- **Notices (T11).**
  - In-app notices through the existing notification helper.
  - Connection problems also send an email through the existing email handler, at most once per connection per day.
  - `tracker.pat_reminders` runs daily, on organisation time.
- **Shared code, all apps together (D4).**
  - UI in `packages/ui/src/trackerSync/`; service in `packages/shared/src/trackerSync/`; schema picked by `useAppConfig().db`.
  - The task form, grid and board labels live in `packages/planning`, so Platform, Simulator and Planner all get them.

## 2. Data model (public, with sim copies unless noted)

| Table | Purpose / key columns |
|---|---|
| `tracker_settings` | System defaults row only: `check_minutes` 15 (15 / 30 / 60), `pat_reminder_days` {14, 3}, `max_tries` 5, `items_per_check` 500. Written only by Admin functions. Public only (sim reads it). |
| `tracker_connections` | organisation, `connection_reference` (display ID), name, provider, site / organisation URL, external site id, status `connected` / `needs_attention` / `needs_token` / `paused` / `removed`, `pat_expires_on`, last check, last success, failure count, audit, soft delete. |
| `tracker_connection_tokens` | connection (PK), `token_box` (sealed), `expires_at`. Server only. Public only. |
| `tracker_targets` | Cached lists per connection: kind `project` / `item_type` / `area_path` / `status`, external id, name, parent, status group, fetched_at. |
| `tracker_project_links` | project (PK; sim: `practice_project_id`), connection, target project id / key / name, item type, area path, `half_step_on` (default true), hook id, `hook_secret_hash`, hook state `active` / `backup_only`, last applied. |
| `tracker_status_map` | link, tracker status id + name + group, Nidus `status_id`. Unique (link, tracker status). |
| `tracker_item_links` | `record_type` ('task'), `record_id`, project link, item id, item key, item URL, `last_item_updated_at`, `sent_snapshot` (name, start, finish as last sent), `differs` JSONB (fields that differ), state `linked` / `unlinked`. Unique (record_type, record_id) among linked rows; unique (project link, item id). |
| `tracker_sync_log` | organisation, project, link, direction `out` / `in`, record id, item key, `changes` JSONB, result `ok` / `failed` / `ignored`, plain message, tries, at. Kept 180 days (retention target, v1352 slice 3). |
| `sim.tracker_practice_items` | Practice tracker contents: organisation, practice project, item key (`PT-1`…), title, description, start, due, column `todo` / `doing` / `done`, assignee email, updated_at, deleted. Simulator only. |

**All new tables:**
- RLS on, no client grants, `service_role` granted;
- `database_tables` rows;
- display-ID trigger on `tracker_connections` (public `TCON`, sim `STCN`) and the matching Admin ID rules;
- `v1251` Planner wall re-run and allow-list generator run for the public tables;
- companion seed with blank references (rule 18.2).

**Dropped (T8):** `jira_connections`, `jira_sync_logs`, `jira_field_mappings`, `jira_item_mappings`, `jira_webhooks`. The drop is guarded: each table must be empty, or the file stops with a message.

## 3. Slices and to-do list (tests first in each slice)

### Slice 1 — Tracer bullet: Simulator practice tracker, send → move → task updates (T1, T9)
- [x] SQL foundation: tables, RLS, grants, registry rows, display-ID trigger, module checks, settings row
- [x] `sim.ts_practice_connection_ensure`, `ts_link_project`, default status map, `ts_send_tasks` (leaf only), practice adapter path (items created in the same call)
- [x] `sim.ts_w_apply_item` (status map, % rule, actual dates) + BEFORE / AFTER triggers on `sim.tasks`
- [x] Routed page `/simulator/practice-tracker-sync` with tabs (`DetailAuditTabList` `tabs`): Link, Send tasks, Practice tracker board, Sync log
- [ ] Tests: SQL (leaf only, module off, lock refused, apply maps status / % / dates), board UI test — SQL tests in v1767 and service tests; no separate board UI test (see §7)

### Slice 2 — All sync rules (T2, T3)
- [x] Assignee match by email → "assignee not on project" note; half-step switch; Azure DevOps work-based % path (adapter side)
- [x] "Differs in tracker" compare and flag; out-of-order ignore; item deleted → unlink + notice; task deleted → comment job + unlink; unlink one task; remove project link
- [x] Status map editor (pre-filled by group; `SelectField`)
- [x] Public copies of the Slice 1 functions and triggers on `public.tasks`
- [x] Tests: each T3 rule in SQL; status map UI

### Slice 3 — Task surfaces in the schedule (shared `packages/planning`)
- [x] Task form: item key + link chip, "Managed in tracker" read-only fields, "differs in tracker" flag with the differences, Unlink action
- [ ] Grid / board: item key column (hidden when the module is off), send picker with "send all leaf tasks in this phase" — not built: the item key shows on the task page and on Send tasks; the send picker has "Choose all not sent" instead of per phase (see §7)
- [x] Tests: read-only state, picker excludes summaries / milestones / parents

### Slice 4 — Sync log and notices (T11)
- [x] Sync log tab (table view by default, `#`, sort, search, export with rule 38 formats), retention target
- [x] In-app notices for one-task failures and deleted items (PM); connection notices + email (connection admins, once a day)
- [x] Tests: notice routing, one email per connection per day

### Slice 5 — Live providers (T4, T6, T7)
- [x] `tracker-connect` Edge Function (Jira start / callback, Azure DevOps PAT check, targets); `tokenBox` moved to `_shared/crypto/` with the key name as a parameter (`ledger-connect` and the worker updated, tests kept green)
- [x] `jira_cloud` and `azure_devops` adapters (create / update / comment / get / updated-since / hooks / refresh) with rate-limit back-off; field discovery (Jira "Start date" field id per site; Azure DevOps date fields per item type — a missing field is skipped with a log note)
- [x] `tracker-hook` Edge Function (secret check → queue `tracker.apply`)
- [x] Jobs (rule 80): `tracker.send`, `tracker.apply`, `tracker.check` (dispatcher), `tracker.renew_hooks`, `tracker.pat_reminders`
- [x] Organisation page Connections (add Jira / add Azure DevOps, replace PAT, pause / resume, Sync now, remove with confirm) — Platform and Planner offer live providers only
- [x] Project Tracker sync page on Platform (`/pm/tracker-sync?projectId=`, resolved through `usePlatformProjectId`)
- [x] Tests: adapters against recorded responses; hook secret check; token round trip; dispatcher picks only due connections

### Slice 6 — Planner
- [x] Planner settings → Tracker sync (connections, account owner); plan → Tracker sync (link, send, log) using the shared screens; Planner menu allow-list rows
- [x] Run `generate-planner-table-allowlist.mjs --write`; Planner tests

### Slice 7 — Admin (Admin repo)
- [x] Admin SQL: `public.admin_tracker_defaults|set_defaults|health` (reason, audit, `system.tracker_sync.view` / `.edit`); ID rules `TCON` / `STCN`
- [x] Admin page System › Tracker sync (defaults form, health list — no tokens, item titles or task names)
- [x] CLAUDE.md 34.5 narrow-exception entry (both repos)

### Slice 8 — Clean-up (T8)
- [x] Guarded drop of the five v45 `jira_*` tables (+ their `database_tables` rows)
- [x] Delete `packages/shared/src/utils/jiraIntegration.js`; point any Jira / Azure DevOps entry in the `/integrations` catalogue to Tracker sync

### Slice 9 — Help, menus, seed, docs, gate
- [x] Field help (rule 76) for every new field in all four systems; `RegionalDateInput` for the PAT expiry date (rule 79)
- [x] Menus: catalogue, grants, placements (§4), taxonomy (rule 70), placement doc (rule 75)
- [x] Seed: a practice connection, a linked practice project, and sample items and log rows (blank references)
- [x] Rolled-back SQL test file; tenant probe table list; guide `Documentation/Tracker_Sync_Guide_v1375.md`
- [x] Gate `TS-01` in Chromium, Firefox and Edge (passed 2027-01-02); live round trip with the owner's test sites (skipped with a note when they are absent) — after the owner runs the SQL and sets the secrets
- [x] Review section (§7)

## 4. Menus and placement (proposed)

| Menu code | Label | Route | Placement / grants |
|---|---|---|---|
| `plat_org_tracker_sync` | Tracker sync | `/platform/organisation/integrations/tracker-sync` | Beside API keys under Integrations & Security, same placement keys as `plat_org_integrations`; `pmo_admin`, `account_owner`; `module_code = tracker_sync` |
| `plat_pm_tracker_sync` | Tracker sync | `/pm/tracker-sync` | §4 Plan & Schedule, `pm` placement; project manager; module-gated |
| `sim_tracker_sync` | Tracker sync | `/simulator/practice-tracker-sync` | §4 Plan & Schedule in the Simulator; all Simulator roles (learners are PM and team); module-gated |
| Planner | Tracker sync | settings tab + plan tab | Planner menu allow-list; module-gated |

The Jira sign-in callback route `/platform/organisation/integrations/tracker-sync/connected` has no menu item.

## 5. Owner decisions on the plan (2027-01-01)

1. **Token sealing key — agreed (owner, 2027-01-01): a new key.** Edge Function secret `TRACKER_TOKEN_KEY` (32 random bytes, base64), used only for tracker tokens; the owner keeps a copy. Losing or changing it means every tracker connection is reconnected; accounting connections are unaffected.
2. **Jira e-mail privacy — agreed (owner, 2027-01-01): e-mail, then exact name.** Atlassian hides a user's e-mail unless they allow it. Match by e-mail when given. Otherwise match by exact display name against project members, only when exactly one member has that name; the log says "assignee matched by name". No match → the T2 note. Azure DevOps always gives the e-mail, so this applies to Jira only (amends PRD T2).
3. **Simulator menu — agreed (owner, 2027-01-01): all Simulator roles** see "Tracker sync" (learners play both PM and delivery team), module-gated, as with Accounting in module 9.

## 6. Run order (numbers fixed at build: monorepo next free after v1759, Admin after v292)

| # | Repo | File | Notes |
|---|---|---|---|
| 1 | monorepo | foundation (tables, RLS, grants, registry, triggers on tasks, settings row) | |
| 2 | monorepo | functions (`ts_*` public + sim, `ts_w_*`, practice) | |
| 3 | monorepo | jobs (send, apply, check, renew, reminders) + retention target | |
| 4 | monorepo | menus + placements | |
| 5 | monorepo | field help | |
| 6 | Admin | defaults / health / ID rules | before the seed |
| 7 | monorepo | `v1251_planner_table_wall.sql` re-run | |
| 8 | monorepo | seed | |
| 9 | monorepo | v45 clean-up (guarded drop) | |
| 10 | monorepo | tests (rolled back) | |
| 11 | — | Atlassian app (scopes `read:jira-work`, `write:jira-work`, `manage:jira-webhook`, `read:jira-user`, `offline_access` — confirmed at build), secrets `TRACKER_TOKEN_KEY`, `TRACKER_JIRA_CLIENT_ID`, `TRACKER_JIRA_CLIENT_SECRET`, `TRACKER_REDIRECT_URL`; deploy `tracker-connect`, `tracker-hook`, `background-job-worker` | Owner |
| 12 | — | Jira Cloud test site + project; Azure DevOps test organisation + project, service account PAT (Work Items read & write, Service Hooks read & write — confirmed at build); switch `module.tracker_sync` on; early-access overrides for the gate organisations | Owner |
| 13 | — | Tenant probe; v1452 menu audit; field-help check; TS-01 in Chromium, Firefox and Edge | |

## 7. Review

**Built 2027-01-02 (all slices).** All SQL run by the owner 2027-01-02 (v1760–v1767, Admin v293, v1251 and v1765 re-run); module switched on with early-access overrides for the gate organisations; tenant probe clean; **TS-01 passed in Chromium, Firefox and Edge** 2027-01-02.

### What was built

- **SQL (monorepo):** `v1760` foundation (tables, RLS, service-role grants, registry rows, display-ID triggers, settings row) · `v1761` functions (`ts_*` page functions in `public` and `sim`, `ts_w_*` worker functions, task guard / after / delete triggers, practice tracker, `ts_my_projects`) · `v1762` jobs, notices, token reminders, 180-day log retention · `v1763` menus, grants, placements, Planner allow-list rows · `v1764` field help (+ Simulator aliases) · `v1765` seed · `v1766` guarded drop of the v45 `jira_*` tables · `v1767` rolled-back tests (T1–T14).
- **SQL (Admin):** `v293_tracker_sync_admin.sql` — `admin_tracker_defaults|set_defaults|health`, permissions, ID rules TCON / STCN, System › Tracker Sync nav node, Admin field help.
- **Edge / worker:** `_shared/crypto/tokenBox.js` (shared AES-GCM box; `_shared/ledger/tokenBox.js` is now a wrapper, ledger tests still pass), `_shared/tracker/{http,oauth,jira_cloud,azure_devops,trackerJob,connect}.js`, `tracker-connect`, `tracker-hook`, six `tracker.*` handlers registered in `handlers/index.js`.
- **Shared:** `packages/shared/src/trackerSync/trackerSyncService.js` (+ `trackerCatalogueTarget` for the integrations catalogue).
- **UI:** `packages/ui/src/trackerSync/` — `ConnectionsPanel` (Integrations & Security tab), `ConnectedPage` (Jira sign-in return), `TrackerSyncPage` (project page: Link · Send tasks · Practice board (Simulator) · Sync log · Audit details), `PracticeBoardTab`, `TaskTrackerPanel` + `useTaskTracker` (task page: item key, "Managed in tracker", differs note, Unlink / Send again; assignee, % done and actual dates read-only while linked).
- **Routes:** Platform `organisation/integrations/tracker-sync(/connected)` and `pm/tracker-sync`; Simulator `simulator/practice-tracker-sync`; Planner `settings/integrations/tracker-sync(/connected)` and `schedule/tracker-sync`. The shared Integrations & Security page has a Tracker sync tab.
- **Clean-up (T8):** `packages/shared/src/utils/jiraIntegration.js` deleted (no importers). The Jira quick card on `/integrations` and the catalogue detail page's Connect for `jira` / `jira_cloud` / `azure_devops` / `azure_boards` go to Tracker sync.
- **Admin app:** `packages/shared/src/trackerSyncAdminServices.js` (+ tests), `modules/system/src/pages/TrackerSyncPage.jsx` (Health · Defaults · Audit details), route `/system/tracker-sync`.
- **Docs:** `Documentation/Tracker_Sync_Guide_v1375.md`; taxonomy §38; consolidated menus proposal rows; CLAUDE.md 34.5 exception in both repos; tenant probe table list.

### Checks

- Vitest: tracker Edge tests 28/28, ledger token tests 20/20, shared service 13/13, Admin service 6/6.
- SQL harness (local Postgres with stubs): v1760–v1767 all OK.
- `check-background-jobs` passed; `check-native-date-inputs` clean; `check-field-help`: no tracker gaps (3 other files flagged, not this work); `check-tenant-rls`: no tracker findings (1 in v1696, not this work); unreachable code: Planner clean, Platform / Simulator flag `services/helpService.js` (older, not this work).
- ESLint: no new errors (one existing `set-state-in-effect` error in `TaskFormScreen.jsx` predates this change).
- Planner table allow-list regenerated (`--write`): the drift came from earlier modules (portal tables added, `client_credit_notes` / `client_payments` no longer read directly). Re-run `SQL/v1251_planner_table_wall.sql`.

### Differences from the plan

- Platform edit rights on a project's link are the project manager or a PMO admin (`dr_is_pm`), not every project member.
- Added `ts_my_projects` (project picker) and `sim.ts_practice_*` board functions.
- Extra optional secrets: `TRACKER_REDIRECT_URL_PLANNER` (Planner sign-in return) and `TRACKER_HOOK_URL`.
- Sync now is its own job (`tracker.sync_now`).
- The Admin page is `/system/tracker-sync`.
- Not built: the item-key column in the schedule grid and "send all leaf tasks in this phase"; the Send tasks tab has "Choose all not sent" and shows the item key per task. No separate UI test for the board; the board path is covered by SQL test T14.
- The Jira webhook carries the per-link secret in its address (`?s=`); if Jira refuses it, the link shows "Backup check only" and the 15-minute check still brings changes. Confirm with the owner's test site.

### Gate (2027-01-02)

- Port 5174 was taken by an existing Simulator dev server, so TS-01 ran against dev servers (`E2E_SERVE=dev`) with speed limits as warnings (`E2E_PERF_MODE=warn`). Dev-server timings do not count.
- TS-01 fix: each step now waits for the signed-in page to finish loading before it navigates (dev servers left sign-in requests running, logged as "Failed to fetch").
- The first try failed because no early-access rows had been saved; they were added again in Admin.
- Tenant probe: the learner's own practice project (created by AE-01) was counted as a leak. The probe now leaves out the person's own `sim.practice_projects` rows, the same way it treats their own `user_roles`. After that, no table is readable by the outsider.
- Not yet done: v1452 menu audit (owner query), live Jira / Azure DevOps round trip (needs the owner's secrets and test sites).

### Still to do (owner)

1. Run monorepo SQL v1760 → v1764, Admin v293, then v1765, v1766, v1767; re-run v1251; v1452 menu audit; tenant probe.
2. Secrets: `TRACKER_TOKEN_KEY`, `TRACKER_JIRA_CLIENT_ID`, `TRACKER_JIRA_CLIENT_SECRET`, `TRACKER_REDIRECT_URL` (optional `TRACKER_REDIRECT_URL_PLANNER`). Deploy `tracker-connect`, `background-job-worker`, and `tracker-hook` with `--no-verify-jwt`.
3. ~~Switch `module.tracker_sync` on and add early-access overrides; gate TS-01~~ — done 2027-01-02.

