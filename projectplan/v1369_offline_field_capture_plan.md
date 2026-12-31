# v1369 — Offline site and field capture (module 4, `field_capture`) — Implementation plan

Status: **Approved 2026-12-30 (incl. §4 placement and §5 exemptions). Built 2026-12-30 (all slices). All SQL run 2026-12-31; tenant probe clean; FC-01 passed in Chromium, Firefox and Edge (speed as warnings).**
PRD: `projectprd/v1369_offline_field_capture_PRD.md` (agreed F1–F11) · Programme: `projectplan/v1363_differentiator_modules_programme_plan.md` · Patterns to follow: `projectplan/v1365_early_warning_project_health_plan.md`, `projectplan/v1367_lessons_to_risks_plan.md`, `projectplan/v1368_benefits_after_closure_plan.md`

## 1. Approach

- **One offline engine in `packages/shared`, used by all three apps.** It has four parts:
  - **Offline store:** IndexedDB, one database per signed-in user, with stores `packs`, `outbox`, `photos` and `meta`.
  - **Outbox:** each queued change has a client id (UUID), a kind (`register_create` / `register_edit` / `task_update` / `photo`), its payload, the base values of the edited fields and a state (`waiting` / `sending` / `sent` / `attention`).
  - **Sync runner:** sends records first, then photos one at a time.
  - **Pack loader.**

  No new npm dependency: a small IndexedDB wrapper is written in the package and tested with `fake-indexeddb`, which is added as a dev dependency only, for tests. The engine reads the app (`useAppConfig().db`) to pick `public` or `sim`.
- **The server decides; the phone only proposes** (F5, rule 81). Every offline change goes through one SECURITY DEFINER function per kind, never a direct table write. Each function:
  - checks access with the reader's organisation-scoped helpers and checks `module_available('field_capture', app)`;
  - checks the register is marked "works offline";
  - is idempotent on the client id: a repeat send returns the first result;
  - compares the base value of each changed field with the current server value. Fields that match are merged. Clashing fields are returned without saving anything for that record, and the phone shows the clash screen. The person's choice is sent again with new base values.
  - The value not chosen is written to the history table, so nothing is lost.
- **Pages read from the pack when offline and from the server when online.** The register record list and form, and the task update form, get an "offline source" adapter: online they behave as today; offline (or with Practise offline on) they read the pack and write to the outbox. This applies only to registers marked offline in an organisation with the module on. Other pages are not touched except for the honest offline message (F10).
- **Photos field (F3) is a normal register field type `photos`**, so it also works online. The value in `field_values` is an array of `{ photo_id, caption, taken_at, lat, lng, accuracy_m }`. The files are in a new private bucket `field-capture-photos`, and their metadata rows are in `field_capture_photos` (public + sim). Shrinking happens on the phone with a canvas (long side 1600 px, JPEG quality about 0.8), and the EXIF orientation is applied before drawing. Uploads use Supabase Storage resumable (TUS) uploads, so a dropped connection resumes.
- **Location and time (F4).** Location uses `navigator.geolocation.getCurrentPosition` with high accuracy and a 15-second timeout. A refusal or timeout saves without a location. Capture time, sync time, location, accuracy and the device label are saved in a `field_capture_meta` row per record, shown on the Audit tab with a map link (`https://www.openstreetmap.org/?mlat=…&mlon=…`). They are not saved in `field_values`, so exports and reports are unchanged.
- **Storage and security (F6).**
  - The engine measures its own use (sum of blob sizes plus an estimate of the JSON size) against the cap, and asks for `navigator.storage.persist()`.
  - Sign-out goes through a guard: if the outbox has unsynced items, the person must choose Sync now or Discard, and then everything is wiped.
  - On app start, if `meta.last_sign_in` is older than the clear-after days, the store is wiped.
  - Each sync reports outbox counts (numbers and the oldest item's age only) to `field_capture_device_status`, so the PMO sees who has unsynced items without seeing their content.
- **Sync triggers (F7):** the `online` event, app open, a "Sync now" button, and a light check every 60 s while the app is open and online with items waiting. This runs in the browser while the app is open; it is not a background job, so rule 80 does not apply. iPhone has no Background Sync API, and none is used on any phone (the PRD's §g note). "Photos on Wi-Fi only" uses `navigator.connection.type` where the browser gives it. Where it does not (Safari, Firefox), the setting says it cannot tell and photos wait for "Sync now".
- **Service worker (F10).**
  - The four `backgroundSync` rules in `vite.base.config.js` are removed. Supabase stays `NetworkOnly`; offline data lives in IndexedDB, not in the HTTP cache.
  - The app shell precache is already in place. Route chunks of the offline pages are added to the precache so they open offline.
  - `useOfflineQueue()` drops the "may be queued" wording and shows "You are offline. This page needs a connection to save." A shared `useOnlineSave()` hook disables Save buttons while offline. It is wired into the pages that used `useOfflineQueue`, plus the shared register form and the task form.
- **Module gate.** With `field_capture` off: no offline options, no Photos field type in the field designer, nothing queued. The honest offline message applies anyway (F10).
- **Settings (F11).** One table, `field_capture_settings`: a defaults row (`account_id IS NULL`) and one optional row per organisation. The per-register switches (`works_offline`, `record_location`) are stored per organisation and register in `field_capture_register_settings`. The system defaults for the 9 field registers come from `local_registers.behaviour` keys set by SQL.
- **Simulator (F9).**
  - The same engine runs on `sim.local_register_records` and `sim.practice_tasks`.
  - "Practise offline" is a switch on the Offline & sync page and in the header menu. It forces the engine's offline mode (reads from the pack, writes to the outbox) without touching the network. Turning it off syncs.
  - A practice clash: a sim function `practice_field_capture_clash(record)` changes one field that the learner has queued, the way a scenario event would. It is called by an optional scenario event and by a "Try a clash" button on the Offline & sync page.
- **Lessons from modules 1–3:**
  - list required columns before every direct insert in test SQL or a gate spec;
  - load the Simulator after route changes;
  - gate specs let the page go quiet before navigation, and sign one user out before signing in another;
  - UI tests use stable mocked `useAppConfig` objects;
  - the Simulator module check passes the learner's organisation (v1711).

## 2. Data model

| Table / column | Schema | Purpose |
|---|---|---|
| `field_capture_settings` | public | Defaults row plus an optional row per organisation: `max_offline_projects` (5), `pack_window_days` (90), `storage_cap_mb` (500), `photos_per_field` (10), `photos_per_record` (20), `photo_long_side_px` (1600), `clear_after_days` (30). RLS on, no client grants. |
| `field_capture_register_settings` | public | Per organisation × register: `works_offline`, `record_location`. Used for both public and sim registers (keyed by `register_key`, so one setting covers both apps). RLS on, no client grants. |
| `local_registers.behaviour` keys | public + sim | System defaults: `{"field_capture": {"works_offline": true, "record_location": true}}` on the 9 field registers (location on for inspections, incidents, snags and the site diary; off for daily progress and toolbox talks). |
| `local_register_fields.field_type = 'photos'` | public + sim | New field type. `dropdown_options` may hold `{ "max": n }` (capped by the settings). The check constraint, if one exists, is widened. |
| `field_capture_photos` | public + sim | One row per photo: `id` (= `photo_id`, client-made), `record_id`, `field_key`, `storage_path`, `caption`, `taken_at`, `lat`, `lng`, `accuracy_m`, `bytes`, `width`, `height`, `uploaded_by`, `created_at`, `is_deleted`. RLS: through the parent record (rule 81 parent pattern). Inserts only through functions. |
| `field_capture_meta` | public + sim | One row per record created or edited offline: `record_kind` (`register` / `task`), `record_id`, `captured_at` (phone clock), `synced_at`, `lat`, `lng`, `accuracy_m`, `device_label`, `client_id`. Read through the record; written only by functions. |
| `field_capture_changes` | public + sim | Idempotency and history: `client_id` (unique), `user_id`, `record_kind`, `record_id`, `result` (`saved` / `merged` / `clash_resolved`), `clash_fields` jsonb (each field: server value, phone value, chosen, not chosen), `created_at`. No client grants; the Audit tab reads it through a function. |
| `task_progress_notes` | public | Progress notes on a task (`task_id`, `note`, `photos` jsonb like the Photos field, `created_by`, `created_at`). Online and offline. RLS through the task's project. |
| `practice_task_progress_notes` | sim | The same for `practice_tasks`. |
| `field_capture_offline_projects` | public + sim | Which projects a person keeps offline (`user_id`, `project_id`, `added_at`). Enforces the project limit. Own rows only. |
| `field_capture_device_status` | public | Per user × device: `device_label`, `waiting_count`, `attention_count`, `oldest_waiting_at`, `last_sync_at`, `pack_bytes`. No content. The PMO reads it through a function (own organisation only). |
| Storage bucket `field-capture-photos` | — | Private. Path `<schema>/<account_or_practice_project>/<record_id>/<photo_id>.jpg`. Storage policies use the same access check as the record. Limit of 2 MB per object. |

Display IDs: new records made offline get their `display_id` from the existing register trigger on insert at sync time. Before sync, the phone shows "Waiting to sync" in place of the ID. The new tables have no human-readable reference, so no Admin ID rule is needed.

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: Platform, one register, text only, offline create → sync
- [x] SQL foundation: `field_capture_settings` (defaults row), `field_capture_register_settings`, `field_capture_meta`, `field_capture_changes`, `field_capture_offline_projects`, `field_capture_device_status` (public), RLS on, `database_tables` rows, Planner wall re-run. `behaviour.field_capture` defaults on the 9 field registers.
- [x] Functions (public, one implementation with a schema argument as in modules 1–3):
  - `field_capture_config()`: resolved settings, the person's offline projects and the offline registers;
  - `field_capture_set_offline_project(project_ref, on)`: applies the limit;
  - `field_capture_pack(project_ref)`: offline register definitions, fields, dropdowns, records in the pack window, team list and own open tasks, returned as one JSON;
  - `field_capture_apply(changes jsonb)`: a batch of up to 50 outbox items, each idempotent on `client_id`, returning per item `saved` / `merged` / `clash` / `error`.
- [x] Shared engine `packages/shared/src/fieldCapture/`: `offlineStore.js` (IndexedDB wrapper), `outbox.js`, `syncRunner.js`, `packLoader.js`, `mergeFields.js` (pure), `fieldCaptureService.js` (RPC calls through `useAppConfig().db`), and a `FieldCaptureProvider` context (state, counts, online flag, `syncNow()`).
- [x] UI: "Make available offline" switch on the project home / project switcher (only with the module on); the shared register record form writes to the outbox when offline; a header badge "Waiting to sync: n"; and the routed **Offline & sync** page (Waiting / Sent / Needs attention, `#`, sortable, search, Table-List default, Sync now). _(built on the Offline & sync page, not the project home — §7 D5)_
- [x] Tests: unit tests (store, outbox, merge, sync runner with a mocked RPC); SQL T1–T5 (pack contents and window; apply is idempotent; register not marked offline refused; module off refused; another organisation refused).

### Slice 2 — Field-level merge and the clash screen (F5)
- [x] `field_capture_apply` handles edits: base value compare per field, merge, clash return, `clash_fields` history; the `clash_resolved` path writes the value not chosen to history.
- [x] Clash screen: a routed page `offline-sync/clash/:clientId` with both values side by side, Keep mine / Keep theirs / Edit, a success modal and an Audit tab.
- [x] The Audit tab of a register record shows the offline facts (captured, synced, device) and clash history (rule 63.1 Record history card).
- [x] Tests: SQL T6–T8 (different fields merge; same field clashes and saves nothing; the resolution keeps the losing value in history); unit tests for `mergeFields`.

### Slice 3 — Photos field and location (F3, F4)
- [x] SQL: `field_capture_photos` (public + sim); bucket `field-capture-photos` with storage policies; the `photos` field type allowed in the field designer (module on only); limits checked in `field_capture_apply` and in the online save path. _(no photos table; photo details live in the field value — §7 D1; exports: caption + map link lines — §7 D8)_
- [x] Shared: `photoShrink.js` (canvas; EXIF orientation; long side from settings; JPEG ~0.8); `PhotosFieldInput` in `@nidus/ui` (camera `capture="environment"` / gallery, captions, remove, limit counter), wired into `RegisterFieldInput`; a photo viewer in the record view; photos in record exports as image thumbnails in PDF / Word / PowerPoint, and as captions plus a link in Excel / CSV (rule 38.1).
- [x] Location: `captureLocation.js` (permission once, timeout, refusal OK); saved with the record and each photo when the register's switch is on; a map link on the Audit tab and the photo viewer.
- [x] Sync runner: photos after records, one at a time, resumable (TUS); "photos on Wi-Fi only". _(one upload per photo with upsert, no TUS — §7 D2)_
- [x] Tests: unit tests (shrink: size and orientation; location refusal; photo queue resume); SQL T9–T11 (photo limits; storage path policy refuses another organisation; register without location ignores coordinates).

### Slice 4 — Tasks offline in Platform and Planner (F8)
- [x] SQL: `task_progress_notes` (public); `field_capture_apply` kind `task_update` (status, % complete, note with photos) for the assignee's own open tasks only; no date, dependency or new-task changes.
- [x] UI: the shared task update form (`packages/planning`) uses the offline source. Offline, the schedule views show their data read-only from the pack, with "Editing the schedule needs a connection". Planner gets the header badge and the Offline & sync page (Planner route). _(offline task updates on the routed Offline & sync task page; schedule screens disable Save offline — §7 D6)_
- [x] Planner allow-list: `node scripts/generate-planner-table-allowlist.mjs --write` for the new public tables Planner uses. _(`--check`: up to date, Planner uses RPCs only)_
- [x] Tests: SQL T12–T13 (task update by the assignee; refused for someone else's task and for date fields); unit tests for the task offline form.

### Slice 5 — Storage, wipe and the PMO view (F6)
- [x] Engine: storage measure, the 80% warning, a photo stop at 100%, pack pruning on refresh, `persist()` request and result, the sign-out guard (Sync now / Discard, then wipe) wired into the sign-out of all three apps, and the clear-after-days check on start.
- [x] `field_capture_report_status(counts)` each sync; `field_capture_device_list()` for PMO admins (own organisation, counts only).
- [x] UI: storage bar and settings (Wi-Fi only, Practise offline in the Simulator) on the Offline & sync page; a PMO "Offline devices" tab on the PMO page (Slice 7).
- [x] Tests: unit tests (cap, prune, wipe guard, clear after 30 days); SQL T14 (device list shows counts only and only for the PMO's own organisation).

### Slice 6 — Honest offline elsewhere (F10)
- [x] Remove the four `backgroundSync` rules from `vite.base.config.js` and add the offline pages' chunks to the precache.
- [x] `useOfflineQueue()` wording; new `useOnlineSave()`; wired into Platform Tasks create, the Issue / Risk register views, and the shared register and task forms when the record is not offline-capable.
- [x] Tests: unit tests for both hooks; a check that the built service worker has no `backgroundSync` registration.

### Slice 7 — Settings: Admin defaults, organisation override, PMO page (F11)
- [x] Monorepo: `field_capture_settings_get` / `_set` (PMO admin, organisation row) and `field_capture_register_settings_list` / `_set` (PMO admin).
- [x] PMO page "Field capture" (Platform, PMO oversight) with tabs Settings / Registers / Offline devices. It has an unsaved-changes guard, an Audit tab, a success modal and field help.
- [x] Admin repo: `SQL/v{N}_field_capture_defaults_admin.sql` adds `admin_field_capture_defaults` / `_set_defaults` (permissions `system.field_capture.view` / `.edit`, reason required, audited), the menu node and `admin.field_help`. A System › Field Capture Defaults page (routed, Audit tab, service and tests). A narrow-exception entry in both `CLAUDE.md` files.
- [x] Tests: SQL T15 (an organisation override wins; non-PMO refused); Admin service tests.

### Slice 8 — Simulator (F9)
- [x] SQL: `sim.field_capture_photos`, `sim.field_capture_meta`, `sim.field_capture_changes`, `sim.field_capture_offline_projects`, `sim.practice_task_progress_notes` (RLS through practice projects, `database_tables`); the sim branch of every function; the module check uses the learner's organisation; `sim.practice_field_capture_clash(record_ref)`. _(sim tables without photos; practice tasks are `sim.tasks`, notes in `sim.task_progress_notes` — §7 D1, D3)_
- [x] UI: the engine works on practice registers and practice tasks. The Practise offline switch, a "Try a clash" button, and the Offline & sync page and badge in the Simulator.
- [x] Optional scenario event type `field_capture_clash`, wired only if the scenario event engine accepts a new type without a schema change. Otherwise only the button, noted in §7. _(button only — §7 D7)_
- [x] Tests: SQL T16–T18 (practice offline apply; the practice clash produces a clash; another learner cannot see it); unit test for Practise offline. _(covered by T15 and T9 in the 15-test file — §7 D9)_

### Slice 9 — Tests, documentation, placement, review
- [x] SQL test file (rolled back) covering T1–T18, with required columns listed before every insert. _(T1–T15, renumbered — §7 D9)_
- [x] Tenant probe: all new tables (public and sim); `check-tenant-rls` passes.
- [x] Gate `e2e/scenarios/FC-01-offline-field-capture.spec.js` in `scenarios-chromium`, `-firefox` and `-edge` on production builds:
  1. early access;
  2. turn the gate project offline-available;
  3. `context.setOffline(true)`;
  4. create a Site Inspection with a photo (a test JPEG) and a mocked geolocation (`context.grantPermissions` + `setGeolocation`); Firefox does not support the geolocation permission in Playwright, so there the test refuses location and checks the save still works;
  5. update a task; the Sync page shows 2 waiting;
  6. go online; both sync and the photo exists in storage;
  7. a server-side change to the same field, then an offline edit, makes a clash; resolve it.

  Clean-up in `finally`.
- [x] Field help for every new field (rule 76) in Platform, Simulator, Planner and Admin.
- [x] Docs: taxonomy (rule 70, additive), placement tables (rule 75), `Documentation/Offline_Field_Capture_Guide_v1369.md` (including the iPhone note and how to install the app).
- [x] Repo checks: `check-field-help`, `check-shared-drift --enforce`, `find-unreachable-app-files --fail` (all three apps), `check-native-date-inputs`, `check-background-jobs`, `check-tenant-rls`; builds of Platform, Simulator, Planner and the Admin system module.
- [x] Review section (§7).

## 4. Menus and placement (proposed — for owner approval)

| Item | App | Placement |
|---|---|---|
| Offline & sync | Platform, Simulator, Planner | New menu item, granted to every role, placed in the personal / account area next to PWA Settings. The header badge also opens it. Shown only with the module on |
| Make available offline | Platform, Planner, Simulator | A switch on the project home / project switcher; no menu item |
| Field capture (PMO page: Settings / Registers / Offline devices) | Platform | New item, PMO oversight, next to Benefits After Closure |
| Field capture (PMO page) | Simulator | Same section in the Simulator PMO menu (Settings and Registers are Platform only, as in module 3; the Simulator page shows Offline devices for practice) |
| Field Capture Defaults | Admin | System › next to Benefits After Closure Defaults |

Section names and numbers are checked against `Documentation/Consolidated_Role_Menus_Proposal.md` §2 during Slice 9.

## 5. Rule exemptions to confirm

- **Rule 26 / 71 (bulk upload): not applicable.** Offline capture is per record, and the register engine already has its own import.
- **Rule 37 (hold / draft queue): covered by the outbox.** An offline record waits in the outbox and can be opened and changed there until it syncs. No separate draft queue.
- **Rule 65 (no modal forms):** the clash screen is a routed page. The Sync now / Discard choice at sign-out and the Wi-Fi-only and Practise offline switches are small action dialogs or switches, allowed by rule 65.
- **Rule 80 (background jobs): not applicable.** Sync runs in the browser while the app is open; there is no server schedule.
- **Rule 41 / 44 (lists):** the Offline & sync list follows them (Table-List default, `#`, sortable, search, export of the list without content). The Offline devices list follows them too.

## 6. Run order (numbers checked against `ls SQL` on 2026-12-30)

| # | Repo | File | What it does |
|---|---|---|---|
| 1 | monorepo | `SQL/v1712_field_capture_foundation.sql` | Tables (public + sim), RLS, `photos` field type, register defaults, Photos fields on 7 registers, bucket `field-capture-photos` + storage policies, `database_tables` |
| 2 | monorepo | `SQL/v1713_field_capture_engine.sql` | All `fc_*` helpers and the `public` / `sim` `field_capture_*` functions |
| 3 | monorepo | `SQL/v1714_field_capture_menus.sql` | Menu items, grants, placements, Planner allow-list row; ends with a check query |
| 4 | monorepo | `SQL/v1715_field_capture_field_help.sql` | Field help rows and Simulator aliases |
| 5 | Admin | `E:\project-nidus-admin\SQL\v287_field_capture_defaults_admin.sql` | Permissions, defaults RPCs, nav node, `admin.field_help` |
| 6 | monorepo | re-run `SQL/v1251_planner_table_wall.sql` | Walls the new `public` tables for Planner sessions |
| 7 | monorepo | `SQL/v1716_field_capture_tests.sql` | T1–T15 in one rolled-back block; every test prints PASS |
| 8 | — | `node e2e/tools/tenant-probe.mjs` | Must read 0 rows of the 11 new tables (public + sim) |
| 9 | — | FC-01 in `scenarios-chromium`, `-firefox`, `-edge` on production builds | `npx playwright test -c e2e/playwright.config.js --project=scenarios-chromium e2e/scenarios/FC-01` (then firefox, edge) |

## 7. Review (2026-12-30)

**Built.** All 9 slices. SQL v1712–v1716 + Admin v287 written (not run). Shared engine `packages/shared/src/fieldCapture/` (IndexedDB store, outbox, sync runner, pack view, field merge, photo shrink, location, storage budget, sign-out guard, `FieldCaptureProvider`). Shared UI `packages/ui/src/fieldCapture/` (Offline & sync, offline project, record, task and clash pages, PMO page, status badge with sign-out guard, Photos input, Audit card). Wired into Platform, Simulator and Planner (provider, badge, routes, sign-out in every header/sidebar/mobile menu), the register form / builder / Audit panel in both apps, and Admin System › Field Capture Defaults.

**Checks.**
- Tests: shared 31 (engine) + 20 (register export, incl. Photos export); UI 10 (badge, sign-out guard, record page, clash page, PMO page); Admin service 5; Platform localRegisters + ProtectedRoute (incl. the new offline-session test); Simulator localRegisters 10; planning schedule screens 35; Planner 13. All pass.
- `check-field-help`: 0 keys without help (monorepo and Admin). `check-shared-drift --enforce`, `check-native-date-inputs`, `check-background-jobs`: pass. Planner allow-list `--check`: up to date.
- Builds: Platform, Simulator, Planner, Admin system module and Admin shell all build. The built service workers contain no `backgroundSync` (F10).
- Pre-existing failures from other sessions, not from v1369: `check-tenant-rls` flags `v1696_help_centre_foundation.sql` (`help_search_misses_insert`); `find-unreachable-app-files` flags `services/helpService.js` in Platform and Simulator; 3 raw labels in `packages/ui/src/migration/`.
- Fixed on the way (another session's code): Planner `HomePage.jsx` (committed in 0ace66e5) had two adjacent JSX elements in the "no projects" branch, so the Planner app did not build. It is now wrapped in a fragment; nothing else changed.

**Deviations from the plan.**
- D1 No `field_capture_photos` table. Each photo's details (path, caption, time, location, size) live in the Photos field value and in `task_progress_notes.photos`; the bucket path `<app>/<project>/<photo>.jpg` drives the storage policies.
- D2 Photo upload is one upsert per photo, not TUS. A dropped upload is simply sent again (the photo stays on the device until it is sent).
- D3 Simulator practice tasks are `sim.tasks` (the live table); notes go to `sim.task_progress_notes`.
- D4 The header badge is a floating pill on every page (same in all three apps, no per-header wiring) and carries the sign-out guard. Sign-out in every sidebar/header/mobile menu asks it first.
- D5 "Make available offline" is on the Offline & sync page (searchable project picker + Remove), not on the project home.
- D6 Offline capture runs on dedicated routed pages (record, task, clash). The ordinary register form and the schedule task form stay online: offline they say "You are offline. This page needs a connection to save.", disable Save, and the register form links to "Capture offline instead". The register form still takes photos online.
- D7 Simulator "Try a clash" is a button on Offline & sync (`sim.field_capture_practice_clash`); no scenario event type.
- D8 Record exports show a Photos field as one line per photo (caption + map link), not image thumbnails; thumbnails would need signed URLs at export time — follow-up if wanted.
- D9 SQL tests are T1–T15 (Simulator path in T15, other-organisation refusal in T9) rather than T1–T18.
- D10 Offline & sync is placed in §1 Home (all six placement keys, sort 90) and the PMO page beside Benefits After Closure (§6, sort 43).
- D11 Signed-in pages open with no signal: `ProtectedRoute` (Platform, Simulator) falls back to the session kept on the device; Planner's layout shows Offline & sync while the workspace cannot load.
- D12 PMO settings ranges match the table CHECKs; photos per field may not exceed photos per record.
- D13 `queuePhotos` added so photos taken on the online register form are uploaded through the same queue.
- D14 The Offline & sync device choices (projects, Wi-Fi only, Practise offline) got field help instead of an exemption.
- D15 FC-01 uses the Site Diary (all fields optional) rather than a Site Inspection; it covers a photo, location (Chromium/Edge), a task update, 2 waiting, sync, storage and a clash.

**Docs.** `Documentation/Offline_Field_Capture_Guide_v1369.md`; taxonomy §32; placement tables (§3 rows, PM Home, PMO Oversight); narrow-exception entries in both `CLAUDE.md` files.

**Remaining (owner).** Run §6 in order, then the tenant probe and FC-01 in three browsers.

**Gate run (2026-12-31).** Owner ran all SQL in §6. Tenant probe: an outsider reads 0 rows of every new table (the sim tables without client grants answer 403, as intended). FC-01 passed in Chromium, Firefox and Edge with `E2E_PERF_MODE=warn`, as for modules 1–3. The gate found and fixed:
- G1 Offline pages crashed when opened without a signal unless the service worker had cached them: Offline & sync now loads the project, record, task and clash pages in the background while online.
- G2 Photo uploads used upsert, which was 4–5 times slower than a plain insert on this database (29 s vs 6 s) and timed out (544). Now a plain insert; "already exists" counts as sent.
- G3 A timed-out or busy server (5xx, 408, 429) marked items "needs attention", and Sync now never retried them. They now stay waiting and go again.
- G4 A call that hung as the signal returned (Firefox) left sync "in progress" until reload. Every server call now has a time limit (config 20 s, others 45 s, photo 90 s), and a sync stopped for lack of signal retries after 10 s and 30 s before the 60 s poll.
- G5 Gate only: the badge counts the photo as its own item (3 waiting: record, photo, task update); the gate creates its own task; offline network messages of each browser are allowed on the offline steps.
- Speed warnings for the v1360 work: Offline & sync LCP 2.6 s and CLS 0.367 in Chromium (limit 0.1).
- Small follow-up (shared code, not this module): `accountResolution.getAccessibleWorkspaces` logs an aborted request (Firefox NS_BINDING_ABORTED) as a console error.
