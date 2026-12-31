# v1369 — Offline site and field capture (module 4, `field_capture`) — PRD

Status: **Agreed with the owner 2026-12-30 (F1–F11, testing, scope). Next: implementation plan v1369.** (programme v1363, module 4, D2).
Programme: `projectprd/v1363_differentiator_modules_programme_PRD.md` · Step 0: `Documentation/Module_Access_Foundation_Guide.md` · Module 3: `projectprd/v1368_benefits_after_closure_PRD.md`

## a) Problem statement

Construction sites, field offices, rural programmes and plant rooms often have weak or no mobile signal. Today a site manager, inspector or field officer writes on paper or in a phone note and types it into Nidus later, if at all. Records arrive late, photos sit on personal phones, and there is no trusted time or place for what was seen. Nidus is installable as an app (PWA), but it does not work without a connection: pages need the network to load data, and saves made offline are lost.

What exists today (facts from the codebase and the test database, 2026-12-30):

| Existing piece | What it does | Gap for this module |
|---|---|---|
| PWA (`vite-plugin-pwa`, `vite.base.config.js`) in Platform, Simulator and Planner | App shell is cached; install prompt; `registerType: 'prompt'` update | Every Supabase call is `NetworkOnly`, so **no data can be read offline** |
| Background-sync rules for `tasks`, `issues`, `risks`, `defects` (`vite.base.config.js`) | Meant to replay saves made offline | The rules set no `method`, and Workbox's default is GET, so **POST / PATCH saves are not queued** (in practice nothing is replayed). No conflict check, no "waiting to sync" list |
| `useOfflineQueue()` (`packages/shared/src/hooks/`) | Online / offline toast; listens for a sync message | Used only by Platform Tasks create and the Issue / Risk register views; says changes "may be queued", which is not true today |
| `OfflineIndicator`, PWA Settings page (both apps) | Shows offline state; PWA preferences | No offline data, storage use or sync status |
| Register engine (`local_registers` / `local_register_records`, `field_values` JSONB, rule 74) | All industry registers. Field-type registers already exist: **Site Diary** (`con_site_diary`), **Daily Progress**, **Site / Safety / Quality Inspections**, **Inspection Plan**, **Snag / Punch List**, **Toolbox Talks**, **HSE / Safety Incidents** (construction, energy), NGO **Field Teams / Field Offices** | Field types: text, long text, number, currency, date, datetime, dropdown, multi-select, URL, multi-line, table, linked records, record reference. **No photo field and no location field.** Attachments exist only as document annexures (`local_register_record_attachments`, private bucket, 10 MB) |
| Hand-built Daily Log (`daily_logs`, `daily_log_entries`, `daily_log_attachments`, v166; Platform PM Delivery › Daily Log, Simulator Practice Daily Log) | Daily log with attachments | Online only |
| Attachment tables (tasks, issues, risks, defects, lessons, change log, forms …) | File upload per record type | Online only; no photo compression; no capture time / place |
| Location | — | **No geolocation anywhere in the apps** |
| Planner (`apps/planner`) | Tasks and schedules | Online only |
| Simulator | Practice daily log and practice registers | No practice of working offline |
| Module access (Step 0) | Catalogue row `field_capture`: Platform, Simulator, Planner, sort 40 | — |

## b) Solution (summary)

Module `field_capture` (add-on, switched on per plan / early access, Step 0). Platform, Simulator and Planner (tasks).

1. **Offline-capable registers (F1).** A register can be marked "works offline". The 9 field registers start marked, and a PMO admin can mark others. Records of those registers can be created and edited with no signal. Task progress updates (status, % complete, note) also work offline in Platform and Planner (F8).
2. **Offline pack (F2).** The person ticks "Make available offline" for up to about 5 projects. For each, the phone keeps:
   - the definitions and dropdown lists of the offline registers;
   - their records (all still open, plus the last 90 days);
   - the team list;
   - the person's own open tasks.

   The pack is refreshed on every sync.
3. **Photos field (F3).** A new register field type. Photos come from the camera or the gallery, with a caption on each. The phone shrinks each one to about 1600 px (roughly 300–500 KB). Photos upload to a private bucket on sync. Limits per field and per record.
4. **Location and time (F4).** Each register has a location switch. When it is on, GPS position and accuracy are saved on the record and on each photo, with the person's permission; they can refuse and still save. Capture time and sync time are always recorded and shown on the Audit tab. A location opens in the phone's map app.
5. **Conflicts (F5).** New records never clash. Edits merge field by field. When the server changed the same field, the person picks a value on a clash screen, and the value not chosen stays in the record's history.
6. **Storage and security (F6).** Each phone has a storage cap: a warning at 80%, and no new photos at 100% until synced. Signing out wipes offline data, after a warning if anything is unsynced. Data is also cleared after 30 days without signing in. The PMO sees who has unsynced items, but not their content.
7. **Sync (F7).** Sync starts by itself when the signal returns and when the app opens, and "Sync now" starts it by hand. Records go up first, then photos with resumable uploads. A "Waiting to sync" header badge and an Offline & sync page list every item as waiting, sent or needs attention. An optional "photos on Wi-Fi only" setting.
8. **Simulator (F9).** The same engine works on practice registers and practice tasks. A "Practise offline" switch simulates having no signal, and an optional scenario-driven clash gives practice in resolving one.
9. **Honest offline elsewhere (F10).** The four background-sync rules that do not work are removed. Pages that are not offline-capable say "You are offline. This page needs a connection to save." and disable Save while offline.
10. **Settings (F11).** Admin sets the system defaults; a PMO admin can override them for the organisation and chooses which registers work offline and record location.

## c) User stories

1. As a site manager, I mark a project "available offline" on my phone while I have signal, so I can work on site without it.
2. As a site manager with no signal, I open the Site Diary of an offline project and add today's entry, and it saves on the phone.
3. As an inspector with no signal, I create a Site Inspection, take 4 photos with captions, and the record keeps my location and the capture time.
4. As an inspector, I refuse the location permission and can still save the inspection, without a location.
5. As a site engineer with no signal, I open an existing open snag from the pack, mark it fixed and add a photo.
6. As a field worker, I see "Waiting to sync: 3" in the header and can open the Offline & sync page to see each item.
7. As a field worker, when the signal returns my records sync by themselves, text first and photos after. A dropped connection does not lose a photo upload.
8. As a field worker on mobile data, I switch on "photos on Wi-Fi only" so photos wait for Wi-Fi.
9. As a field worker, when a colleague changed a different field of the same snag, my change merges without asking me.
10. As a field worker, when a colleague changed the same field, I see both values side by side and choose one, and the other value stays in the history.
11. As a field worker, a failed item shows "needs attention" with the reason and a Retry button.
12. As a field worker, I am warned when offline data reaches 80% of the storage cap. At 100% I cannot add photos until I sync.
13. As a field worker signing out with unsynced items, I am warned and must sync or explicitly discard them first.
14. As a field worker, the offline data on a phone I have not used for 30 days is cleared.
15. As a team member on Platform or Planner with no signal, I update status, % complete and a progress note, with photos, on my assigned open tasks.
16. As a Planner user offline, I cannot change task dates, dependencies or create tasks. The screen tells me this needs a connection.
17. As a PMO admin, I choose which registers work offline and which record location.
18. As a PMO admin, I set my organisation's offline limits, or go back to the system defaults.
19. As a PMO admin, I see which people have unsynced items and how old the oldest one is, without seeing the content.
20. As an Admin user, I set the system defaults under System › Field Capture Defaults, with a reason that is audited.
21. As a reviewer of a record, I see on its Audit tab when it was captured, when it was synced, and where (a map link) when a location was recorded.
22. As a register designer, I can add a Photos field to any register, online or offline.
23. As a learner in the Simulator, I switch on "Practise offline", capture practice records and task updates, see them queue, then switch it off and watch them sync.
24. As a learner, I can practise resolving a clash created by a scenario event.
25. As anyone on a page that does not work offline, I see "You are offline. This page needs a connection to save." and Save is disabled. Nothing pretends to be queued.
26. As an organisation without the module, I see no offline options. The honest offline message still applies.
27. As a person from another organisation, I can never see another organisation's offline records, photos or sync status.

## d) Implementation decisions (answered 2026-12-30)

| # | Decision | Owner answer |
|---|---|---|
| F1 | Which records can be captured offline | **Field registers + tasks.** Any register-engine record from a register marked "works offline". The 9 field registers start marked: Site Diary, Daily Progress, Site / Safety / Quality Inspections, Snag / Punch List, Toolbox Talks, HSE / Safety Incidents. A PMO admin can mark other registers. Plus task progress updates (status, % complete, note) in Platform and Planner. One offline engine built on the register engine. The hand-built Daily Log stays online. |
| F2 | What is kept on the phone for reading offline | **Chosen projects pack.** The person ticks "Make available offline" for each project, up to about 5 projects. For each chosen project the phone keeps: the definitions and dropdown lists of its offline-capable registers; its records in those registers (all still open, plus the last 90 days); the team list for person pickers; and the person's own open tasks. The pack is refreshed on every sync. |
| F3 | Photos (capture, size, compression, storage) | **Photo field, shrunk on the phone.** A new register field type "Photos": take with the camera or pick from the gallery, several per record, with a caption on each. The phone shrinks each photo to about 1600 px on the long side, a JPEG of roughly 300–500 KB, before saving it. Photos are stored offline with the record and uploaded to a private bucket on sync. The full-size original is not kept. Limits come from Admin defaults (starting values: 10 photos per field, 20 per record). |
| F4 | Location and capture time | **Per register, asked once.** Each offline register has a "record location" switch. It is on by default for inspections, incidents, snags and the site diary. When it is on, the phone's GPS position and its accuracy are saved with the record and with each photo, once the person has allowed it. They can refuse and still save. Capture time (the phone's clock) and sync time are always recorded and shown on the Audit tab. A location shows as a link that opens in a map; there is no map inside Nidus. |
| F5 | Two people edit the same record offline (conflicts) | **Field-level merge; ask on a clash.** New records never clash. For an edited record, changes to different fields merge automatically. If the server changed the same field after the phone took its copy, sync stops for that record. The person sees both values side by side and picks one, or edits it. Nothing is overwritten silently, and the value not chosen is kept in the record's history. |
| F6 | Phone storage limits, retention and security (lost phone, sign-out) | **Cap, and wipe on sign-out.** Each phone has a storage cap (Admin default about 500 MB). The person is warned at 80%; at 100%, new photos stop until the phone has synced. Each pack refresh drops records that have fallen outside the pack window. Signing out wipes all offline data. If there are unsynced changes, the person is warned first and must sync or explicitly discard them. Offline data is also cleared after 30 days without signing in. A PMO admin can see who has unsynced items, but not their content. |
| F7 | Sync behaviour and the "waiting to sync" screen | **Automatic, plus a Sync screen.** Sync starts by itself when the signal returns and when the app opens, and there is also a "Sync now" button. Records go up first, then photos one at a time; photo uploads resume after a dropped connection, so text gets through on a weak signal. A "Waiting to sync" badge sits in the header. An Offline & sync page lists every item as waiting, sent or needs attention (a clash or an error), with retry and the clash screen. Each person can switch on "photos on Wi-Fi only". |
| F8 | Planner tasks offline | **Update own tasks.** Planner users choose projects for offline use, as in Platform. Offline, they see their assigned open tasks and can update status and % complete and add a progress note, with photos on the note. They cannot edit the schedule offline (dates, dependencies or new tasks). They use the same sync screen. Platform task updates work the same way. |
| F9 | Simulator practice | **Real offline, plus a practice switch.** The same offline engine works on practice registers and practice tasks (`sim` schema). A "Practise offline" switch makes the app behave as if there were no signal: saves queue up and the Sync screen fills, so learners can practise on a laptop. Turning the switch off syncs. An optional practice clash, where a scenario event changes a field the learner also changed, lets learners practise resolving a conflict. |
| F10 | Existing broken background-sync rules (tasks, issues, risks, defects) | **Remove them and show an honest message.** The four rules that do not work are removed. Fixed blindly, they could later replay a stale save. On pages that are not offline-capable, the offline message becomes "You are offline. This page needs a connection to save.", and Save is disabled there while offline. Offline saving then exists only through the module's engine, which checks for conflicts. This applies whether or not the module is switched on. |
| F11 | Settings (Admin defaults, organisation overrides) | **Admin defaults, organisation override.** Admin › System › Field Capture Defaults (reason required, audited) sets: maximum offline projects (5), pack window (90 days), phone storage cap (500 MB), photos per field / per record (10 / 20), photo size (1600 px), and days before unused offline data is cleared (30). A PMO admin can override these for their organisation and choose which registers work offline and record location. Same pattern as modules 1–3; Admin narrow exception for the defaults row. |

## e) Testing decisions (agreed)

- **Gate FC-01** in Chromium, Firefox and Edge on production builds:
  1. Switch on early access.
  2. Choose the gate project for offline.
  3. Switch the browser offline.
  4. Create a Site Inspection with a photo and a mocked GPS location, and update a task.
  5. The Sync screen shows 2 waiting.
  6. Go back online. Both sync and the photo is in storage.
  7. Make a clash (a server change and an offline change to the same field) and resolve it on the clash screen.

  Clean-up in `finally`.
- **SQL tests** (rolled back, one file):
  - merge and clash rules;
  - sync idempotency (the same queued item sent twice is saved once);
  - limits (photos per field and per record);
  - registers that are not offline-capable refuse offline saves;
  - module off → refused;
  - another organisation never visible;
  - Simulator practice path;
  - every direct insert lists the table's required columns first.
- **Unit tests:** the offline queue, pack refresh and window, photo shrinking, the field merge, the storage cap, sign-out wipe with the unsynced warning, the Offline & sync page and the clash screen.
- **Tenant probe** extended with every new table (public and sim).
- **Checks:** field help, tenant RLS, background jobs, native date inputs, unreachable code, shared drift, and builds of Platform, Simulator, Planner and the Admin module.

## f) Out of scope (agreed)

- Native app-store apps (iOS / Android). Nidus stays a PWA.
- Maps inside Nidus (map views, geofences, route tracking). A location is a link that opens the phone's map app.
- Offline for hand-built pages: risks, issues, changes, the Daily Log, defects, forms, documents and reports. They show the honest offline message (F10), and the engine allows adapters later.
- Video, audio and drawing on photos. Photos with captions only.
- Offline schedule editing (dates, dependencies, new tasks) in Planner or Platform.
- Encrypting offline data on the phone beyond what the browser provides (F6).
- Full-size photo originals.

## g) Further notes

- Rules in play: 16.x display IDs, 25.1, 28.1, 29/39 PWA, 34.x parity, 52, 63.1, 65, 66, 74 register engine, 76/77 field help, 79 dates, 80 background jobs, 81 tenant RLS.
- Admin narrow exception expected for the defaults row, as in modules 1–3.
- iOS PWAs get no background sync: on iPhone, sync runs while the app is open (on open and when the signal returns). The plan must state this, and the guide must tell users.
- Browser storage can be cleared by the phone under storage pressure. The plan asks for persistent storage (`navigator.storage.persist()`) and shows the result on the Offline & sync page.
- Server-side, each queued change carries a client id, so a repeat send is ignored (idempotent), and a base version per field for the clash check.
