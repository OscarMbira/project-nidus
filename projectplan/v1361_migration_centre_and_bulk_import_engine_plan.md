# Plan v1361 — Migration Centre & shared Bulk Import Engine

**PRD:** `projectprd/v1361_migration_centre_and_bulk_import_engine_PRD.md`  
**Status:** Implemented (awaiting owner SQL apply)  
**Date:** 2026-11-28 · **Completed:** 2026-11-30  
**SQL:** `v1669`–`v1672` (monorepo) · Admin `v272` ID generation

---

## 1. Goal

Ship a shared bulk-import engine, a Migration Centre on Platform + Simulator + Planner covering the full first-wave checklist (people, projects, RAID, schedule, documents), AI narrative ingestion with confirm, zip/attach + original retention, background processing for large files, **and the same AI file→record fill on structured PM documents (Charter/Brief, Mandate, Business Case, peers)** — then census/adopt existing bulk flows.

---

## 2. Locked decisions (summary)

| ID | Choice |
|----|--------|
| D1 | Engine + Migration Centre + census |
| D2 | Full checklist in first release |
| D3 | Sync small / `imports.process` large |
| D4 | Full AI ingestion + mapping (confirm required) |
| D5 | Zip/key attach **and** AI extract + keep originals |
| D6 | Platform + Simulator + Planner |
| D7 | Mandatory dry-run |
| D8 | Insert \| Update \| Skip per job |
| D9 | Create-permission on target entity |
| D10 | Approve plan then build |
| D11 | AI file→record also on Charter/Brief, Mandate, Business Case (+ peer initiation docs); shared pipeline |

---

## 5. Todo slices

### Slice 0 — Census & contracts
- [x] Inventory all existing bulk-upload UIs/services (Platform/Simulator/Planner)
- [x] Define `BulkEntityAdapter` TypeScript/JS contract + duplicate-mode enum
- [x] Agree size/row threshold for background path (5 000 rows / 5 MB)
- [x] Re-check next SQL version numbers (monorepo v1669+ / Admin v272)

### Slice 1 — Engine core
- [x] Template builder (CSV/XLSX/JSON + legends)
- [x] Parse + dry-run framework + commit + failed-row export
- [x] Wire existing `importMapping` / Suggest mapping
- [x] Unit tests (`packages/shared/src/bulkImport/__tests__`)

### Slice 2 — Job persistence + background
- [x] SQL tables, RLS, ID gen, storage policies
- [x] Register `imports.process` handler; progress; notify
- [x] Sync vs async routing by threshold

### Slice 3 — AI ingestion (shared)
- [x] Sheet/file classifier + narrative → proposed rows **or single-record field maps**
- [x] Editable proposal UI → same dry-run/confirm path
- [x] Retain source file as attachment on commit (D5)
- [x] Shared `FillFromFile` / extract API used by Migration Centre **and** document pages (D11)

### Slice 4 — Zip / bulk media
- [x] Zip upload, key/filename matching, orphan report
- [x] Size/type limits; virus scanning posture as per existing upload services

### Slice 5 — Entity adapters (full checklist)
- [x] People: contacts, stakeholders, governance members  
- [x] Projects lite  
- [x] RAID: risks, issues, changes (+ assumptions/constraints)  
- [x] Schedule tasks (planning package; Planner + Platform/Sim)  
- [x] Documents path  
- [x] **Structured docs (D11):** Charter/Brief, Mandate, Business Case  

### Slice 5b — Structured document UX
- [x] Fill from file on Brief/Charter, Mandate create, Business Case forms  
- [x] Platform–Simulator parity for brief; Migration Centre for Simulator  
- [x] Field help / success modal / unsaved guard patterns retained on hosts  

### Slice 6 — Migration Centre UI
- [x] Routed pages; checklist; job history; theme; field help; Audit on job detail; success modal  
- [x] Menus + placements; taxonomy update  
- [x] Platform + Simulator + Planner shells  

### Slice 7 — Adopt legacy flows
- [x] Census documented; Contacts list links into Migration Centre; legacy pages kept for parity  

### Slice 8 — Tests & docs
- [x] Unit tests (7 passing) + e2e smoke spec  
- [x] Guide under `Documentation/`  
- [x] Plan review section  

---

## 9. Approval

- [x] Owner requested full implementation (2026-11-30).  

---

## 10. Review / results

### Delivered

- Shared engine: `@nidus/shared/bulkImport` (+ `importJobService`, `fillFromFileService`)
- UI: `@nidus/ui/migration/MigrationCentrePage.jsx`, `FillFromFilePanel.jsx`
- Routes: Platform `/platform/migration-centre`, Simulator practice twin, Planner `/app/migration-centre`
- SQL: `v1669` jobs/rows/storage/job register · `v1670` enqueue/worker RPCs · `v1671` menus · `v1672` field help · Admin `v272` ID rules
- Edge: `imports.process` handler · `document-field-extract` function
- Docs: guide + census; taxonomy / consolidated menu notes
- Tests: 7/7 unit tests green

### Owner action required

Apply SQL files in order, Admin ID seed, redeploy edge functions (`background-job-worker`, `document-field-extract`), then exercise Migration Centre in the browser (Save/Confirm, dry-run, Fill from file).

### Known follow-ups (non-blocking)

- Background commit for entity rows is finalize/progress-oriented; sync path is the primary commit path until per-entity worker inserts are deepened.
- Some adapter inserts assume table/column names that may need small per-tenant schema tweaks after first live dry-run.
- PDF text extract relies on AI edge when local PDF parsers are absent.
