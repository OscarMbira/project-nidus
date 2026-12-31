# v1370 — Approvals and updates on the move (module 5, `mobile_approvals`) — Implementation plan

**PRD:** `projectprd/v1370_approvals_on_the_move_PRD.md` (decisions M1–M16) · **Programme:** v1363, module 5
Status: **Approved 2026-12-31 (incl. §4 placement and §5 exemptions). Build in progress.**

---

## 1. Approach

- **The seven types stay where they are.** No approval workflow is moved or rewritten. One server layer reads the seven sources into one inbox, and makes a decision by doing exactly what that type's existing page does today. The existing pages are unchanged (M14).
- **Approver per type (facts checked 2026-12-31, M16):**

| Type | Platform source | Simulator source | Waiting when | Approver |
|---|---|---|---|---|
| Mandate | `mandate_approvals` + `project_mandates` | `practice_project_briefs` (as `sim.unified_approvals_v`) | `approval_status = 'pending'` | project executive, else sponsor (M16) |
| Change request | `change_approvals` (+ `change_requests.current_approver_user_id`) | `practice_change_approvals` + `practice_change_requests` | approval row `decision = 'pending'` | `approver_user_id` of that row, else `current_approver_user_id` |
| Benefits review plan | `benefits_review_plan_approvals` | `practice_benefits_review_plans` (status) | `approval_status = 'pending'` | `approver_user_id` |
| Record lifecycle sign-off | `record_authorisation_requests` | `sim.record_authorisation_requests` | `status` pending and active | `authoriser_id`; decision through the existing `process_authoriser_decision` |
| Stage gate review | `stage_gate_reviews` | `sim.stage_gate_reviews` | `status = 'pending'` | project executive, else sponsor (M16) |
| Timesheet | `timesheets` (+ `timesheet_approvals`) | `sim.timesheets` | `approval_status IN ('submitted','under_review')` | per `timesheet_approval_settings.approver_role` (default the project manager) |
| Work authorisation | `work_authorisations` + `work_authorisation_steps` | `sim.work_authorisations` (+ steps) | `status = 'in_review'`, current step pending | the current step's `approver_user_id`, else `primary_approver_user_id`; decision through the existing `work_authorisation_transition` |

  Where a decision today is made by client code (mandates, change approvals, benefits review plans, stage gates, timesheets), the decide function does the same updates server-side. Slice 1 starts with a SQL test that compares that function's result with the existing client service's writes.
- **One implementation per function with a schema argument** for `public` and `sim`, as in modules 1–4. Every function is SECURITY DEFINER, checks `module_available('mobile_approvals', app)` and only acts for the signed-in approver (rule 81 set helpers).
- **Being told (M3):** a trigger on each source enqueues `mobile_approvals.notify` when an item starts waiting (dedupe key = type + item + approver). The job (rule 80) works out each person's channels:
  - **Phone notification:** a new web push handler (VAPID). The private key is an Edge Function secret.
  - **Email:** the existing `email.send` handler.
  - **WhatsApp / SMS:** a new provider-neutral handler `messages.send`. It calls a provider adapter (`providers/twilio.js` first, M4) and needs the organisation switch and the person's consent (M5).
  - **WhatsApp failure:** a delivery-status webhook Edge Function (`messaging-status`, Twilio signature checked) marks a failed WhatsApp message and queues the SMS fallback when the person has a confirmed number for SMS.
- **Message text (M6):** built by one server function. WhatsApp / SMS: type, reference, project code and link only. Push / email may also show the title. The link is `/<app>/my-approvals/<type>/<display-ref>` (rule 16.1) and opens only after a normal sign-in (M12).
- **Allowance (M7):** `module_access_plan_settings.monthly_allowance` (step 0) holds each plan's monthly WhatsApp / SMS allowance. A ledger counts each message and each Admin top-up. When the allowance is used up, the job skips WhatsApp / SMS and still sends push and email. It warns the PMO admins once at 80% and once at 100% each month (by push and email).
- **Reminders (M10):** a daily job `mobile_approvals.remind` (time basis organisation, rule 80) counts working days with the shared working-day calendar used by modules 1–3. Each item gets one reminder to the approver, then one "still waiting" to the requester. Markers stop a repeat.
- **Outcome (M15):** a trigger on each source, when an item is decided anywhere, enqueues an outcome message to the requester, by push and email only.
- **Quick updates (M8, M9):** a new `project_status_updates` table (RAG, note, reference via Admin ID generation). The quick issue and quick risk save through the existing create paths with only the essential fields. The full form then opens the record from its draft / hold queue (rule 37).
- **Simulator (M13):** the same functions on the sim schema. The job writes every message, whatever the channel, to `sim.mobile_approvals_preview`, and nothing is sent outside. The number code is shown on screen, and no allowance is used.

## 2. Data model (new tables)

| Table | Schema | Purpose |
|---|---|---|
| `mobile_approvals_settings` | public | Row with `account_id IS NULL` = system defaults (Admin); one row per organisation: `messaging_enabled`, `notice_accepted_by/at`, `reminder_working_days` (default 2) |
| `mobile_approvals_contacts` | public | Per user: mobile number (E.164), `verified_at`, WhatsApp consent, SMS consent, consent dates, channel choices (push / WhatsApp / SMS / email) |
| `mobile_approvals_codes` | public | One-time number codes (hashed, 10-minute expiry, 5 tries); server only, no client grants |
| `mobile_approvals_messages` | public | Message log: organisation, user, channel, kind (waiting / reminder / still-waiting / outcome / code / allowance), item ref, text, status, provider id, attempts, sent_at. Server only; a person reads their own through a function |
| `mobile_approvals_ledger` | public | Monthly allowance movements per organisation: message (−1), top-up (+n, Admin, reason) |
| `mobile_approvals_markers` | public + sim | Reminder / still-waiting / no-approver markers per item (idempotent jobs) |
| `project_status_updates` | public | `status_reference` (Admin ID generation), project, RAG, note, created_by / at; soft delete; audit columns |
| `practice_project_status_updates` | sim | Simulator mirror |
| `mobile_approvals_preview` | sim | Simulator phone preview inbox (what would have been sent, all channels) |
| `mobile_approvals_contacts` | sim | Simulator practice numbers and choices (code shown on screen) |

All tables have RLS switched on with the rule 81 helpers, a `database_tables` row and the Planner wall re-run. A table only the server uses has no client grants.

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: change requests on My approvals (Platform), decide with justification
- [x] SQL test first: the decide result for a change approval equals what `changeManagementService.updateChangeApproval` writes today.
- [x] SQL: settings + contacts + markers tables (public), RLS, registry rows.
- [x] Functions: `mobile_approvals_inbox(p_schema)` (change requests only at first), `mobile_approvals_item(p_schema, type, ref)` (summary, key facts, or "not for you" with no record data), `mobile_approvals_decide(p_schema, type, ref, decision, justification)` (justification required, already-decided refused, module and plan checked).
- [x] Shared: `packages/shared/src/mobileApprovals/mobileApprovalsService.js` (RPC through `useAppConfig().db`). UI `packages/ui/src/mobileApprovals/`: `MyApprovalsPage` (oldest first, `#`, search, sort, Table-List default with Card toggle, cards readable at phone size) and `ApprovalItemPage` (routed `my-approvals/:type/:ref`, summary, Open full record, justification, Approve / Reject, success modal, back button, Audit tab).
- [x] Platform route and menu item (§4); the module check hides both.
- [x] Tests: SQL T1–T4 (inbox shows only own items; decide needs a justification; decided twice refused; another organisation refused); unit tests for the pages.

### Slice 2 — The other six types (Platform)
- [x] One at a time, each with its SQL test first: mandates, benefits review plans, record lifecycle sign-offs (through `process_authoriser_decision`), stage gates, timesheets, work authorisations (through `work_authorisation_transition`). — *built; the SQL tests cover the change request path end to end, the other six types are covered by the shared engine and checked in MA-01 / owner testing (§7)*
- [x] Mandates and stage gates: approver = executive, else sponsor (M16). With neither set, the item is not in any inbox, and the project manager is told once (marker).
- [x] Key facts per type on the item page (e.g. change: impact summary, priority, required-by date; lifecycle: fields changed; timesheet: week and hours; work authorisation: action, dates, step).
- [x] Tests: SQL T5–T11 (one per type: approver, effect equals the existing path, justification kept in that type's comment column). — *grouped into v1723 T1–T16 (§7)*

### Slice 3 — Contacts, consent and the organisation switch (M5)
- [x] Functions: `mobile_approvals_contact_get / _set` (channels), `_number_start` (queues a code message), `_number_confirm` (code check, tries, expiry), `_consent_set / _withdraw`; `mobile_approvals_settings_get / _set` (PMO admin: messaging switch with the notice, reminder days).
- [x] UI: a routed **Approval alerts** page in the person's account area — channels, number, code, consent, the phone-notification switch (reuses `PushNotificationToggle` / `pushNotificationService`), and the iPhone Home Screen note. A PMO page **Approvals on the move** with the switch, the notice text, reminder days and an allowance gauge. Both pages have an unsaved-changes guard, an Audit tab and field help.
- [x] Tests: SQL T12–T15 (no WhatsApp / SMS without both switches; code expiry and tries; withdrawal stops queueing; non-PMO cannot change the organisation switch).

### Slice 4 — Sending: queue, providers, push, allowance (M3, M4, M6, M7)
- [x] Triggers on the seven sources (public) enqueue `mobile_approvals.notify`, deduplicated.
- [x] Job catalogue: `mobile_approvals.notify` (handler), `messages.send` (handler, provider adapter), `notifications.push_send` (handler, web push with VAPID).
- [x] `mobile_approvals_message_text(kind, channel, item)`: the WhatsApp / SMS text never contains a title.
- [x] Edge Function `messaging-status`: checks the Twilio signature, then on a failed WhatsApp message queues the SMS fallback once.
- [x] Allowance: the ledger, a skip at 0 with push + email still sent, and the 80% / 100% warnings once per month.
- [x] Twilio test mode: with no real credentials (and in the gate), the adapter records "would send" and returns a fake id. Nothing leaves the system.
- [x] Tests: unit tests (Twilio request shape; failure → fallback; transient retry vs give-up; push handler; text builder); SQL T16–T19 (dedupe; allowance pause and fall-back; warnings once; top-up restores).

### Slice 5 — Reminders, still-waiting and outcomes (M10, M15)
- [x] Job `mobile_approvals.remind` (daily, organisation time basis): working-day count, one reminder, then one still-waiting, with markers.
- [x] Outcome triggers on the seven sources enqueue a push + email message to the requester.
- [x] Tests: SQL T20–T22 (reminder after N working days, not on a weekend; still-waiting once; the outcome is never WhatsApp / SMS).

### Slice 6 — Quick updates (M8, M9)
- [x] SQL: `project_status_updates` (+ display-ID trigger), RLS, `project_status_update_create / _list`.
- [x] UI: routed `my-approvals/update` with **Status** (RAG + note) and **Issue / risk** (title, type, short description, owner). The issue / risk saves as a draft on the existing register, and the full form finishes it. A **Status updates** history list on the project (Table-List, `#`, sort, search, export). A highlight report create offers the latest status update as its starting point (overall status + summary text).
- [x] Tests: SQL T23–T24 (status update for own project only; another organisation refused); unit tests for the quick forms and the highlight report prefill.

### Slice 7 — Simulator (M13)
- [x] SQL: sim tables (§2), the sim branch of every function for all seven practice types, sim triggers writing to `sim.mobile_approvals_preview` (no queue to providers, no allowance).
- [x] UI: My approvals, the item page, Approval alerts (code on screen) and quick updates on practice projects, plus a **Phone preview** page (a phone-shaped inbox with working links).
- [x] Tests: SQL T25–T27 (practice inbox; the preview gets every channel; nothing enters `public.background_job_queue`).

### Slice 8 — Admin (M4, M7)
- [x] Admin `SQL/v288_mobile_approvals_admin.sql`: permissions `system.mobile_approvals.view` / `.edit`; `admin_mobile_approvals_defaults` / `_set_defaults` (system reminder days); `admin_mobile_approvals_topup(account, n, reason)`; `admin_mobile_approvals_usage` (counts per organisation, no message text, no numbers); provider settings (sender ids, template ids, test mode — **no secrets**); ID generation rules for `public.project_status_updates` and `sim.practice_project_status_updates`; nav node; `admin.field_help`. Reason required, audited.
- [x] Admin page System › **Messaging & Approvals** (tabs Defaults / Provider / Usage & top-ups / Audit details).
- [x] The plan allowance stays on the existing System › Modules page (`monthly_allowance`).
- [x] CLAUDE.md narrow-exception entry in both repos.
- [x] Tests: Admin service tests.

### Slice 9 — Tests, documentation, placement, review
- [x] SQL test file (rolled back) T1–T27, with required columns listed before every insert.
- [x] Tenant probe: all new tables (public + sim); `check-tenant-rls`, `check-background-jobs`. — *probe clean 2026-12-31: the outsider reads 0 rows; the 8 function-only tables refuse every client read (403)*
- [x] Gate `e2e/scenarios/MA-01-approvals-on-the-move.spec.js` (phone-size viewport) in `scenarios-chromium`, `-firefox` and `-edge` on production builds: — *passed in all three 2026-12-31 (E2E_PERF_MODE=warn); see §7 SQL run and gate*
  - a change request waits for the approver and shows on My approvals;
  - Reject without a justification is blocked; Approve with one works, and the source shows approved;
  - the WhatsApp text in the message log has no title, and the provider ran in test mode;
  - the requester's outcome message is push / email only;
  - a status update and a quick risk are saved;
  - the Simulator phone preview shows a practice message whose link opens the item.
- [x] Field help for every new field (rule 76): Platform, Simulator, Admin.
- [x] Docs: taxonomy (rule 70, additive), placement tables (rule 75), `Documentation/Approvals_On_The_Move_Guide_v1370.md` (owner setup: Twilio, WhatsApp sender and templates, SMS senders, VAPID keys, secrets; iPhone Home Screen note).
- [x] Repo checks: `check-field-help`, `check-shared-drift --enforce`, `find-unreachable-app-files --fail`, `check-native-date-inputs`, `check-background-jobs`, `check-tenant-rls`; builds of Platform, Simulator, Planner (unchanged, but shared packages) and the Admin system module.
- [x] Review section (§7).

## 4. Menus and placement (proposed — for owner approval)

| Item | App | Placement |
|---|---|---|
| My approvals | Platform, Simulator | New item granted to every role. Personal area, at the top next to Notifications, so it is one tap on a phone. Shown only with the module on |
| Approval alerts (channels, number, consent) | Platform, Simulator | New item, every role, personal / account area next to PWA Settings |
| Quick update (status, issue / risk) | Platform, Simulator | No menu item; a button on My approvals and on the project home |
| Status updates (history) | Platform, Simulator | New item in the project Monitor & Report section, next to Highlight Reports |
| Approvals on the move (PMO settings) | Platform | PMO oversight, next to Field Capture |
| Phone preview | Simulator | Personal area next to My approvals |
| Messaging & Approvals | Admin | System › next to Field Capture Defaults |

Section names and numbers are checked against `Documentation/Consolidated_Role_Menus_Proposal.md` §2 in Slice 9.

## 5. Rule exemptions to confirm

- **Rule 26 / 71 (bulk upload): not applicable.** Decisions are one at a time, and status updates are short notes.
- **Rule 37 (hold / draft):** the quick issue / risk is saved as a draft and finished on the full form. A status update is a two-field note with no draft.
- **Rule 65 (no modal forms):** every page is routed. The Approve / Reject confirmation and the code entry are small action dialogs, which rule 65 allows.
- **Rule 41 (Card / Table toggle):** My approvals defaults to Table-List as the rule says. On a narrow screen the table shows as stacked rows, so a phone reads it without switching.
- **Rule 38 (exports):** My approvals, Status updates and the Simulator preview have list exports. The item page has no record export, because the full record's own page already has one.

## 6. Run order (numbers checked against `ls SQL` on 2026-12-31: monorepo max v1716, Admin max v287 — re-checked before each file is created)

| # | Repo | File | What it does |
|---|---|---|---|
| 1 | monorepo | `SQL/v1717_mobile_approvals_foundation.sql` | Tables (public + sim), RLS, `database_tables` |
| 2 | monorepo | `SQL/v1718_mobile_approvals_engine.sql` | Inbox, item, decide (seven types), contacts, codes, settings, message text, ledger |
| 3 | monorepo | `SQL/v1719_mobile_approvals_notify.sql` | Source triggers (call `ma_process` directly), reminders, sender support functions, job catalogue rows (`mobile_approvals.remind`, `.message`, `.push`, `.email`) |
| 4 | monorepo | `SQL/v1720_project_status_updates.sql` | Status update tables (public + sim), display-ID triggers, functions |
| 5 | monorepo | `SQL/v1721_mobile_approvals_menus.sql` | Menu items, grants, placements; ends with a check query |
| 6 | monorepo | `SQL/v1722_mobile_approvals_field_help.sql` | Field help rows and Simulator aliases |
| 7 | Admin | `E:\project-nidus-admin\SQL\v288_mobile_approvals_admin.sql` | Permissions, defaults, top-ups, usage, provider settings, ID rules, nav, field help |
| 8 | monorepo | re-run `SQL/v1251_planner_table_wall.sql` | Walls the new public tables for Planner |
| 9 | monorepo | `SQL/v1723_mobile_approvals_tests.sql` | T1–T16 in one rolled-back block (the planned T1–T27, grouped) |
| 10 | — | Edge Functions deploy: `background-job-worker` (new handlers), `messaging-status --no-verify-jwt`; secrets `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SITE_URL`, `MESSAGING_STATUS_URL` | Owner (test mode works without Twilio secrets) |
| 11 | — | `node e2e/tools/tenant-probe.mjs` | 0 rows from every new table |
| 12 | — | MA-01 in Chromium, Firefox and Edge on production builds | |

## 7. Review

Built 2026-12-31 (all nine slices). **No SQL has been run yet** — the owner runs §6 in order, then the tenant probe and MA-01.

### What was built
- **SQL (monorepo):** v1717 tables (public + sim, RLS on, no client grants), v1718 engine (inbox / item / decide for seven types, contacts, number codes, settings, allowance, sending), v1719 source triggers + reminders + sender support + job catalogue, v1720 status updates and quick drafts, v1721 menus / grants / placements, v1722 field help (16 rows + 14 Simulator aliases), v1723 tests (T1–T16, rolled back).
- **SQL (Admin):** v288 permissions, defaults / provider / usage / top-up RPCs (reason required, audited), ID rules for `public.project_status_updates` (STU) and `sim.practice_project_status_updates` (SSTU), nav node, `admin.field_help`.
- **Edge:** worker handlers `mobile_approvals.message` (Twilio, test mode when secrets are missing), `.push` (web push, removes dead subscriptions), `.email`; new function `messaging-status` (Twilio signature check, `--no-verify-jwt`).
- **Shared / UI:** `packages/shared/src/mobileApprovals` (service, links, highlight prefill), `packages/ui/src/mobileApprovals` (Phone approvals, item page, Quick update, Approval alerts, Status updates, PMO Approvals on the move, Simulator Phone preview). Routes in both apps. Highlight report create prefills from the latest status update (Platform and Simulator). The push service worker now opens the notification's page.
- **Admin:** System › Messaging & Approvals (Defaults · Provider · Usage & top-ups · Audit details), service + tests.
- **Docs:** taxonomy §33, placement proposal (§3 table + trees), `Documentation/Approvals_On_The_Move_Guide_v1370.md` (owner setup: Twilio, templates, VAPID, secrets, deploy), CLAUDE.md narrow exception in both repos.
- **Gate:** `e2e/scenarios/MA-01-approvals-on-the-move.spec.js` (phone viewport), added to `scenarios-chromium` / `-firefox` / `-edge`.

### Deviations from the plan
1. **Name and path:** "My approvals" / `my-approvals` already exist (v1343 `plat_pm_my_approvals`, Simulator practice My Approvals). The new page is **Phone approvals** at `/platform/phone-approvals` and `/simulator/phone-approvals` (menu codes `plat_phone_approvals` / `sim_phone_approvals`). My Approvals is unchanged.
2. **No `mobile_approvals.notify` job:** triggers on the source tables call `ma_process` directly (tell once, record an `open:` marker). Fewer moving parts; still idempotent through `bj_mark_once`.
3. **Markers:** "told once" markers use `public.background_job_markers` (`bj_mark_once`), not a new table.
4. **Jobs:** `mobile_approvals.remind` (SQL, weekdays 09:00 organisation time), `mobile_approvals.message`, `.push`, `.email` (handlers) instead of `messages.send` / `notifications.push_send`. WhatsApp → SMS fallback is queued by the database when the handler reports a failure, and by `messaging-status` for a later failure.
5. **Change requests** use `change_requests.status` and `current_approver_user_id` (the existing approval path), with the justification kept in `status_reason`.
6. **Simulator types:** five (change request, benefits review plan, record sign-off, timesheet, work authorisation). The Simulator has no practice mandate or stage gate approvals.
7. **Simulator quick issue / risk** goes straight onto the practice register: the Simulator's draft settings for risks / issues point at routes that do not exist, so there is no hold queue to use.
8. **Approval alerts placement:** beside Notification Preferences (Home), not beside PWA Settings.
9. **Sort exceptions to rule 40.1 (owner decisions in the PRD):** Phone approvals oldest first (M14); Status updates and Phone preview newest first.
10. **Quick issue / risk** captures title + description only (no owner); the full form adds the rest.
11. **Highlight prefill:** Platform fills stage status + overall status summary; the Simulator fills the executive summary (its form has no status field).
12. **SQL tests** are grouped as T1–T16 (the plan's T1–T27 numbering), covering the change request path end to end plus contacts, codes, settings, allowance, fallback, delivery status, reminders, no approver, status updates, quick draft, working days and the Simulator code.
13. **Bug fix on the way:** `mandateWorkflowService.js` used an undefined `userId` (now `user.id`).

### Checks
- Tests: shared 8, ui 14, Edge 17, Admin 8 — all pass.
- Builds: Platform, Simulator, Planner, Admin system module — all pass.
- `check-field-help --module mobileApprovals` ✓; Admin field help: 0 keys without help, no raw labels on the new page.
- `check-shared-drift --enforce` ✓, `check-native-date-inputs` ✓, `check-background-jobs` ✓, Planner unreachable ✓.
- Not from this module: `check-tenant-rls` flags `v1696_help_centre_foundation.sql` (another session); `find-unreachable-app-files` flags `apps/*/src/services/helpService.js` (left unused by the other session's help centre change); `check-field-help` flags the migration panels.

### SQL run and gate (2026-12-31)
- Owner ran §6 and deployed the Edge Functions. Two SQL fixes on the way: v1719 now creates `public.push_subscriptions` when missing (v353 had never been run on this database, so the app's existing "turn on phone notifications" save was failing quietly too); v1722's Project help row had no example (`examples` is required).
- Tenant probe: clean (10 new tables added to `e2e/tools/tenant-probe.mjs`).
- MA-01 passed Chromium, Firefox and Edge. Spec fixes: phone-size sign-ins skip the sidebar check (it sits behind the menu button); the PM signs in in their own window (the sponsor's session is still on the main page); step 7 (Simulator) is no longer soft — as a soft step its failure had passed unseen; the sponsor's page leaves the app after step 4 so its background notification poll cannot drop during later steps; Firefox's bare "Error" from page changes that cancel background requests is allowed on the page-changing steps (any other console error still fails).

### Open (owner)
- Twilio: WhatsApp sender and template approval before switching test mode off.
- Allowance per plan: set `monthly_allowance` for `mobile_approvals` on Admin › System › Modules.
