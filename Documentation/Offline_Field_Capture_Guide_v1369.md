# Offline site and field capture — Guide (v1369)

Add-on module `field_capture` (module 4 of the v1363 programme). PRD: `projectprd/v1369_offline_field_capture_PRD.md`. Plan: `projectplan/v1369_offline_field_capture_plan.md`.

## What it does

People on site often have a weak signal or none. Before this module, a save without a signal failed, or was replayed later without any check that someone else had changed the same record. Now:

1. A person chooses which projects to **keep on this device** (up to the organisation's limit, 5 by default).
2. With no signal they can create and change records in the **offline registers** (site diary, inspections, snags, incidents and others), with **photos** and, where the register asks for it, their **location**. They can also update **their own tasks**: status, % complete and a progress note with photos.
3. Every change waits on the device. A **"Waiting to sync"** badge shows how many there are.
4. When the signal returns (or when the app opens, or on **Sync now**), the changes go up: records first, then photos. Changes to different fields merge by themselves. If someone changed the **same field** in the meantime, the change stops and the person chooses on a **clash** page. Nothing is overwritten silently.

## Where people find it

| Who | Where | What they see |
|---|---|---|
| Everyone on a project (PM, team, programme, portfolio, PMO) | Home › **Offline & sync** (Platform `/platform/offline-sync`; Simulator `/simulator/offline-sync`; Planner Settings › Offline & sync `/app/offline-sync`) | Count cards: Waiting to sync, Needs attention, Sent, All (each filters the list). Projects kept on this device, with "Make available offline" and Remove. Storage used against the cap. Photos on Wi-Fi only. Sync now. Clear offline data. The list of changes with Resolve, Retry and Discard. Simulator: **Practise offline** and **Try a clash**. |
| Same | One offline project (`…/offline-sync/project/:project`) | The offline registers and their records, "New … record", and my open tasks. Works with no signal. |
| Same | Offline record (`…/record/new`, `…/record/:id`) | The register's own form, including Photos fields and a "Record my location" button where the register records location. Save keeps it on this device. Audit details tab with capture time, sync time, device and location. |
| Same | Offline task (`…/task/:id`) | Status, % complete, progress note and photos. Dates, dependencies and new tasks are not editable offline. |
| Same | Resolve a clash (`…/clash/:clientId`) | For each clashing field: Keep yours (this device), Keep theirs (saved now) or Type a new value. The value not chosen stays in the record's history. |
| PMO admin, portfolio manager | PMO › **Field capture** (Platform `/pmo/oversight/field-capture`; Simulator `/simulator/pmo/oversight/field-capture`) | Platform tabs: **Settings** (organisation limits, Use system defaults), **Registers** (which work offline and record location), **Offline devices** (who has changes waiting, never their content). Simulator: Offline devices only. |
| Admin | System › **Field Capture Defaults** (`/system/field-capture`) | The system defaults for every organisation without its own values. A reason is required, and every change is audited. |

The "Waiting to sync" badge shows on every page while the module is on and something is waiting, or while the device is offline.

## Photos

- **Photos** is a register field type. The Photos fields on Site Diary, Site / Safety / Quality Inspections, Snag / Punch List, HSE Incidents and Safety Incidents come with the module, and a register owner can add one in the register builder.
- A photo is taken with the camera or picked from the gallery, with a caption. The device shrinks it to the organisation's photo size (1600 px on the long side by default) as a JPEG before saving. The full-size original is not kept.
- Photos are uploaded to the private bucket `field-capture-photos` on sync, after the record. Only people on the project can open them.
- Limits per field and per record come from the settings (10 and 20 by default).

## Location and time

- Each offline register has a **Record location** switch (PMO › Field capture › Registers). When it is on, the record and each photo store the device's position and accuracy, once the person allows it. They can refuse and still save.
- Capture time (the device clock), sync time and the device name are always stored and shown on the record's **Audit details** tab.
- A location is a link that opens the phone's map app. There is no map inside Nidus.

## Storage, sign-out and security

- Each device has a **storage cap** (500 MB by default). The Offline & sync page warns at 80%. At 100%, no new photos can be added until the device has synced.
- The page asks the browser for **persistent storage** and shows whether it was granted. Without it, the phone may clear offline data when it runs short of space.
- **Signing out wipes all offline data.** If anything has not synced, the person is warned first and chooses **Sync now** or **Discard and sign out**.
- Offline data is also cleared after **30 days without signing in** (setting).
- A PMO admin sees who has changes waiting and how many, never what they contain.

## Install the app on the phone first

Offline capture works best from the installed app, which keeps its files on the phone:

- **Android (Chrome or Edge):** open Nidus, then the browser menu › **Install app** (or **Add to Home screen**).
- **iPhone / iPad (Safari):** open Nidus, tap **Share** › **Add to Home Screen**.

Then, **while you still have a signal**: sign in, open Offline & sync, tick **Make available offline** for the projects you will work on, and press **Sync now**. Only those projects can be opened without a signal.

## iPhone and iPad

iPhones and iPads do not let web apps sync in the background. On these devices, **sync runs only while Nidus is open**: when it opens, when the signal returns, and when you press Sync now. Before closing the app on site, open Offline & sync and check that nothing is waiting. The Offline & sync page shows the same note.

## Settings

| Setting | Default | Range | Set by |
|---|---|---|---|
| Projects kept offline per person | 5 | 1–20 | PMO admin (organisation), Admin (system default) |
| Days of closed records kept offline | 90 | 7–365 | same |
| Storage cap per device | 500 MB | 50–4000 | same |
| Photos per field | 10 | 1–50 (not more than per record) | same |
| Photos per record | 20 | 1–100 | same |
| Photo size (long side) | 1600 px | 800–3000 | same |
| Clear offline data after | 30 days | 1–365 | same |

Which registers work offline, and which record location, are set per organisation by the PMO admin.

## Pages that stay online

Risks, issues, changes, the Daily Log, defects, forms, documents and reports are not offline-capable. When the device is offline they say **"You are offline. This page needs a connection to save."** and Save is disabled. The four old background-sync rules that replayed saves blindly were removed (F10). The ordinary register form also stays online. When it is offline it shows a **Capture offline instead** link to Offline & sync.

## Simulator

The same engine works on practice registers and practice tasks (`sim` schema). **Practise offline** makes the app behave as if there were no signal: saves queue up and the list fills. Turning it off syncs. **Try a clash** changes a field of a queued practice record on the server, so the learner can practise resolving a clash.

## Technical notes

- Tables: `field_capture_settings`, `field_capture_register_settings`, `field_capture_offline_projects`, `field_capture_changes`, `field_capture_meta`, `field_capture_device_status`, `task_progress_notes` (public, plus the sim equivalents). All have tenant-scoped RLS (rule 81) and are on the tenant probe.
- Server functions: `public.field_capture_*` / `sim.field_capture_*` (SQL v1713). Each queued change carries a client id, so a repeat send is saved once. Each edited field carries the value the device started from, which is what the clash check compares against.
- On the device: IndexedDB stores the pack, the queue and the photos (`packages/shared/src/fieldCapture/`). The shared UI lives in `packages/ui/src/fieldCapture/`.
- SQL run order: see the plan §6.
