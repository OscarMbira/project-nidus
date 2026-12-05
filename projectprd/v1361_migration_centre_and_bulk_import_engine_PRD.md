# PRD v1361 — Migration Centre & shared Bulk Import Engine

**Status:** Interview complete — awaiting plan approval  
**Date:** 2026-11-28  
**Apps:** Platform + Simulator + Planner  
**Related:** CLAUDE.md rules 26, 71, 16, 34.1, 80 (background jobs); v1272 AI import mapper; v1352 M.4 deferred large imports; existing ~20 bulk-upload flows

---

## a) Problem statement

Customers join Nidus already holding project data in other PM tools, Excel, and Word. They need a trustworthy way to **bulk-load** that data (including documents and photos) without:

- Re-keying thousands of rows  
- Twenty different upload wizards that drift apart  
- Silent AI writes that bypass validation, RLS, or display-ID rules  

Today the product has many one-off bulk uploads, AI column mapping on some pilots, and a banking “Data Migration” *project* module that is **not** a SaaS onboarding Migration Centre. Large async import processing (v1352 M.4) was deferred.

---

## b) Solution

1. **Shared Bulk Import Engine** in `packages/*` — one pipeline for every entity: template (+ rule 71 legend) → upload → map → **mandatory dry-run** → confirm → commit → results/failed-row export → audit job.  
2. **Migration Centre** — guided checklist UI that orchestrates the full first-wave entity set (people, projects, RAID, schedule, documents) on Platform, Simulator, and Planner.  
3. **AI ingestion (v1)** — classify sheets/files, suggest mappings, and extract proposed records from Word/PDF/Excel narrative; **never auto-commit**.  
4. **Same AI “file → record” logic on structured PM documents** — Project Charter / Brief, Mandate, Business Case, and equivalent initiation/governance documents (PID-style structured docs where they exist): user uploads Word/PDF/Excel on the create/edit (or Migration Centre) flow; AI proposes field values; user confirms; original file kept as an attachment.  
5. **Files** — zip/bulk attach by key/filename **and** store AI source originals as attachments when extracting fields.  
6. **Scale** — small files in-browser; over threshold → background job `imports.process`.  
7. **Census** — inventory existing bulk flows and migrate them onto the engine; add missing entities via the engine (not new one-off wizards).

---

## c) User stories

1. As a PM who can create Risks, I open Migration Centre and import a risk spreadsheet through the shared engine.  
2. As a user, I download a template that includes a full data dictionary in Excel, CSV, and JSON.  
3. As a user, I upload a non-matching Excel file; AI suggests column mappings; I confirm before validation.  
4. As a user, I upload a Word RAID dump; AI proposes rows; I see a dry-run with per-row pass/fail and must confirm.  
5. As a user, I choose Insert only, Update existing, or Skip duplicates for the job.  
6. As a user, failed rows download as a file I can fix and re-import.  
7. As a user, I upload a zip of documents/photos keyed to record ids/names after (or with) tabular import.  
8. As a user, when AI extracts from a PDF, the original file is stored as an attachment on the created/updated records.  
9. As a user with a 50k-row file, the job runs in the background with progress; I am notified when done.  
10. As the same org on Simulator, I get the equivalent Migration Centre and engine behaviour.  
11. As a Planner user, I get a Migration Centre covering Planner-applicable entities (especially schedule and related).  
12. As compliance, every import job is audited (who, when, entity, counts, mode, file refs).  
13. As engineering, existing Stakeholder/Contacts/Test/Schedule uploads can adopt the engine without losing legends or validation.  
14. As a user, nothing is written without dry-run confirmation (D7).  
15. As a user without create permission on an entity, that Migration Centre step is unavailable (D9).  
16. As a PM creating a **Project Charter / Brief**, I upload an existing Word/PDF/Excel charter; AI fills the form fields; I edit and save; the file is attached.  
17. As a PM, I do the same for **Mandate**, **Business Case**, and other initiation/governance structured documents in scope (same engine, document-type adapters).  
18. As a user, “Fill from file” on those document pages uses the **same** extract → preview → confirm pipeline as Migration Centre AI ingestion (no second AI stack).

---

## d) Implementation decisions (locked)

| ID | Topic | Choice |
|----|--------|--------|
| D1 | Shape | **A** — Shared engine + Migration Centre + gap census |
| D2 | First wave scope | **C** — Full checklist: people, projects, RAID, schedule, documents |
| D3 | Large files | **A** — Browser below threshold; background `imports.process` above |
| D4 | AI depth | **C** — Full AI ingestion (narrative → proposed records) + mapping; confirm required |
| D5 | Documents/images | **A+C** — Zip/bulk attach by key **and** AI extract + keep originals as attachments |
| D6 | Apps | **C** — Platform + Simulator + full Planner Migration Centre |
| D7 | Commit control | **A** — Mandatory dry-run/preview + confirm; export failures |
| D8 | Duplicates | **A** — Per job: Insert only \| Update existing \| Skip duplicates |
| D9 | Access | **B** — Allowed if user can create that record type |
| D10 | Process | **A** — PRD + plan → approve → implement |
| D11 | Structured PM docs | **Added (owner 2026-11-28)** — Same AI file→record logic for **Charter/Brief, Mandate, Business Case**, and peer initiation/governance structured documents; shared extract pipeline; confirm before save; original attached |

### Best practices (mandatory)

- Validate with the **same rules** as single-record create (no bypass path).  
- Dry-run before write; human confirm; partial success with failed-row export.  
- Idempotent keys (display id / natural key) and explicit duplicate mode.  
- Legends on every downloadable template (rule 71).  
- RLS / project scope respected; no service-role client shortcuts.  
- Large work via catalogue background jobs (rule 80); progress + audit.  
- AI proposes; system never silent-commits.  
- Virus/size limits on uploads; private storage; signed URLs.  
- Platform–Simulator parity (34.1); Planner covered per D6.  
- Distinguish product Migration Centre from FIN banking Data Migration *runbook* menus.

---

## e) Testing decisions

| Seam | Done means |
|------|------------|
| Engine unit | Parse, map, validate, duplicate modes, legend templates |
| Dry-run | Zero DB inserts until confirm |
| Background | File over threshold enqueues `imports.process`; results match sync path |
| AI path | Proposed rows editable; reject blocks commit |
| Structured docs | Charter/Brief, Mandate, Business Case: upload → proposed fields → confirm → save + attachment |
| Zip attach | Files match keys; orphans reported |
| Permissions | Missing create → step hidden/denied |
| E2E | Migration Centre smoke: template → upload → dry-run → confirm on one entity per app |
| Census | Documented inventory of old bulk flows + adoption status |

---

## f) Out of scope (v1)

- Live sync connectors (Jira/Azure DevOps/MS Project continuous sync) — import/file based only.  
- Replacing FIN CBS Migration Runbook product features.  
- Admin-app tenant migration (separate if needed).  
- Auto-commit on AI confidence threshold.  
- Guaranteed pixel-perfect Word layout reconstruction (extract structured fields + keep file).

---

## g) Further notes

- Reuse `@nidus/shared` `importMapping` / v1272 mapper; deepen for multi-sheet and document AI.  
- Register engine entities should prefer register bulk APIs; hand-built modules plug adapters.  
- Seed menu: Migration Centre under Project Setup / org onboarding (DB menus + placements, rules 25.1 / 75).  
- Success confirmation: import **job** summary via `useSuccessModal` where CRUD-shaped; progress toast OK for async.  
- Field help on Migration Centre capture fields (rule 76).

---

## Approval

- [x] Owner locked D1–D10 (2026-11-28).  
- [ ] Owner approves `projectplan/v1361_migration_centre_and_bulk_import_engine_plan.md`.  
- [ ] Implementation starts only after that approval.
