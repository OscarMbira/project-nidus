# Migration Centre & Bulk Import Engine (v1361)

## Purpose

One shared engine for bulk loading project data (people, projects, RAID, schedule, documents) and **Fill from file** on structured PM documents (Charter/Brief, Mandate, Business Case), with mandatory dry-run confirmation.

## Apps

| App | Route |
|-----|--------|
| Platform | `/platform/migration-centre` |
| Simulator | `/simulator/practice-projects/migration-centre` |
| Planner | `/app/migration-centre` |

## SQL to apply (owner)

1. `SQL/v1669_import_jobs_and_imports_process.sql`
2. `SQL/v1670_import_job_worker_rpcs_and_enqueue.sql`
3. `SQL/v1671_migration_centre_menu.sql`
4. `SQL/v1672_migration_centre_field_help.sql`
5. Admin: `E:\project-nidus-admin\SQL\v272_import_jobs_id_generation_seed.sql`
6. Redeploy `background-job-worker` and `document-field-extract` edge functions
7. Re-run `SQL/v1251_planner_table_wall.sql` if Planner table wall is in use

## Flow

1. Open Migration Centre checklist → choose entity  
2. Download template (Excel / CSV / JSON — each has a rule 71 legend)  
3. Upload file → optional AI column mapping → **dry-run**  
4. Confirm → commit (Insert / Update / Skip)  
5. Large files (≥ 5 000 rows or ≥ 5 MB) enqueue `imports.process`  
6. Structured docs: **Fill from file** on the form or via Migration Centre  

## Shared packages

- `@nidus/shared/bulkImport` — engine, catalog, templates, zip match, fill heuristics  
- `@nidus/shared/services/importJobService` — jobs / storage / enqueue  
- `@nidus/shared/services/fillFromFileService` — AI + local extract  
- `@nidus/ui/migration/MigrationCentrePage.jsx`  
- `@nidus/ui/migration/FillFromFilePanel.jsx`  

## Legacy adoption

Existing Contacts / Stakeholders / Governance / Tests / Schedule exchange pages remain; Migration Centre is the unified entry. Contacts bulk already has legends — keep using that page or Migration Centre Contacts step.

## Census

See `Documentation/Bulk_Import_Census_v1361.md`.
