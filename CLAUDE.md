## Project Control Document Hierarchy

This `CLAUDE.md` is the **authoritative repository operating rulebook** for Claude, Cursor, and other AI-assisted development in Project Nidus.

### Root-level Markdown exceptions

The only Markdown files permitted in the repository root are:

- `CLAUDE.md`
- `ROADMAP.md`
- `REVIEW.md`

All other Markdown files must follow the existing placement rules in this file, including:

- general documentation → `Documentation/`
- feature PRDs → `projectprd/`
- implementation plans → `projectplan/`
- plan guidance → `projectplan/App_Guide.md`

### Control documents

| Document | Location | Purpose | May Override `CLAUDE.md`? |
|---|---|---|---|
| `CLAUDE.md` | Repository root | Mandatory engineering, architecture, repository, UX, database, planning, parity, and coding rules | N/A — authoritative operating rules |
| `ROADMAP.md` | Repository root | Strategic product direction, active priorities, delivery phases, dependencies, risks, and milestone status | **No** |
| `REVIEW.md` | Repository root | Review procedure, evidence requirements, severity model, regression/security/release gates | **No** |
| Feature PRD | `projectprd/v{N}_*_PRD.md` | Approved feature-specific requirements and scope | Only within its approved feature scope; cannot waive `CLAUDE.md` controls |
| Implementation Plan | `projectplan/v{N}_*_plan.md` | Approved implementation steps for one feature/change | No |
| `App_Guide.md` | `projectplan/App_Guide.md` | Rules for preparing implementation plans | No |

### Instruction precedence

When instructions appear to conflict, use this order:

1. The user's explicit current instruction.
2. This `CLAUDE.md`.
3. The approved feature PRD.
4. The approved implementation plan.
5. `ROADMAP.md`.
6. `REVIEW.md`.
7. Existing implementation patterns.

**Do not silently resolve a material conflict.** Stop before implementation and identify the conflicting instructions, affected scope, and recommended resolution.

### Required document workflow

For a **new feature or material functional change**:

1. Read `CLAUDE.md`.
2. Read the relevant sections of `ROADMAP.md`.
3. Read `projectplan/App_Guide.md`.
4. Inspect the codebase/database for facts rather than asking the user for discoverable information.
5. Create the feature PRD under `projectprd/`.
6. Complete the required decision interview described later in this file.
7. Create the versioned implementation plan under `projectplan/`.
8. Obtain user approval before implementation.
9. Implement the smallest safe vertical slices.
10. Review the completed change using `REVIEW.md`.
11. Add the implementation review/result section to the feature plan as already required by the Standard Workflow.
12. Update `ROADMAP.md` only when strategic status, dependency, risk, milestone, or roadmap priority materially changes.

For a **small bug fix or low-risk amendment** that does not require a new PRD/plan under the user's instruction:

1. Read `CLAUDE.md`.
2. Inspect the affected implementation and dependencies.
3. Make the smallest safe change.
4. Run the applicable tests/retest suite.
5. Apply the relevant checks in `REVIEW.md`.
6. Report changed files, validation performed, and remaining risks.

### Anti-duplication rule for project-control documents

Do **not** copy detailed rules from `CLAUDE.md` into `ROADMAP.md` or `REVIEW.md`.

- `CLAUDE.md` owns **how development must be performed**.
- `ROADMAP.md` owns **what Project Nidus is prioritising and where delivery stands**.
- `REVIEW.md` owns **how completed changes are independently verified**.
- Feature PRDs own **what a specific feature must achieve**.
- Feature plans own **how that approved feature will be implemented**.

When `ROADMAP.md` or `REVIEW.md` needs an engineering rule, it should reference `CLAUDE.md` rather than restating the rule.

---

## Repo-scoped SQL & plans

Use the **current repo’s** folders — do not put admin SQL/plans in the monorepo or platform SQL/plans in the admin repo.

| Repo | SQL | Plans |
|------|-----|-------|
| **`E:\project-nidus`** (Platform/Simulator monorepo) | `E:\project-nidus\SQL\` — versioned `v{N}_*.sql` for **`public`** and **`sim`** schemas | `E:\project-nidus\projectplan\` — versioned plan files |
| **`E:\project-nidus-admin`** (Admin app) | `E:\project-nidus-admin\SQL\` — versioned `v{N}_*.sql` for **`admin`** schema | `E:\project-nidus-admin\projectplans\` — versioned plan files |

- **When working in `project-nidus`:** create SQL under `SQL/` and plans under `projectplan/` in this repo only.
- **When working in `project-nidus-admin`:** create SQL under `SQL/` and plans under `projectplans/` in that repo only (see its `CLAUDE.md`).
- **Cross-repo features:** may need SQL and/or plans in **both** repos; each artifact stays in the repo where that work is done. Link paths across repos in the plan text — do not merge into one folder.

## Standard Workflow
0. Read the /projectplan/App_Guide.md file whenever you are creating a new implementation plan(i.e, new feature plan in general) and follow the rules in this markdown file.
1. First think through the problem, read the codebase for relevant files, and write a plan to projectplan.md. Where it is necessary, you can create a new file for the plan in order to maitain different plans for different features/functionality and to avoid the projectplan.md file growing so big or overwriting the previous content. Make a logical judgement to create additional and separate planning files.
2. The plan should have a list of todo items that you can check off as you complete them
3. Before you begin working, check in with me and I will verify the plan.
4. Then, begin working on the todo items, marking them as complete as you go.
5. Please every step of the way just give me a high level explanation of what changes you made
6. Make every task and code change you do as simple as possible. We want to avoid making any massive or complex changes. Every change should impact as little code as possible. Everything is about simplicity.
7. Finally, add a review section to the projectplan.md file with a summary of the changes you made and any other relevant information.
8. When creating a new page/component/form/visualisation items etc, always make them theme aware to toggle between dark and light mode depending on the user preferences. **See rule 28.1 (mandatory theme-aware checklist).**
9. Always create all SQL command files (*.sql) under the SQL folder in the root
10. Always create all documentation files (*.md) under the Documentation folder in the root, except for the three root control files `CLAUDE.md`, `ROADMAP.md`, and `REVIEW.md`, which must remain in the root directory
11. Always create all CSV data files (*.csv) under the "CSV Files" folder in the root
12. Do not insert any sample/dummy data unless I specify *(exception: companion seed SQL files per rule 18.2 when implementing new features)*
13. After creation any new features, always create and attach to the role-based sidebar menu and sublinks
14. When creating any SQL files(*.sql), recall that I am using supabase as the backend and it requires 15. PostgreSQL. So make sure the SQL syntax is aligned accordingly.
15. The countries field on any page(system-wide) should only show the DB table "countries" details where the is_active field is true. This always applies to all dropdown list for the country field.
16. Make sure after successfully creating/updating any application record/table, there is a succesful form displayed to show the user that the update was successful with record specific information like record id, CRUD operation that was performed. **Implementation (mandatory for NEW and AMENDED create/update/delete flows, v861):** use the shared blocking success-confirmation modal — `useSuccessModal()` from `@nidus/shared/hooks/useSuccessModal` (Platform/Simulator; `packages/ui/src/SuccessConfirmationModal.jsx`) or the Admin-app equivalent — not `toast.success()`/`showSuccess()` (Admin toast), not `window.alert()`, not a page-local inline banner component. Call `showSuccess({ recordId, operation: 'created'|'updated'|'deleted', message, onOk? })` after the mutation succeeds and render the returned `modal` in JSX; `recordId` should be the record's display ID (rule 16.1), not the raw UUID. `onOk` is optional and per-flow: pass it only when this specific save is a terminal action that should navigate the user elsewhere (e.g. "Create" → the new record); omit it for iterative multi-save pages (e.g. a template/form builder) so OK just closes the modal and the user keeps working — never assume navigation by default. Toast remains correct for errors, warnings, and non-CRUD info messages; this rule only concerns create/update/delete success. **Adopt opportunistically:** this does not retroactively convert every existing `toast.success()`/`alert()` CRUD confirmation — migrate a page's existing pattern to `useSuccessModal()` whenever you next touch that page's save flow (same adoption pattern as rule 52's unsaved-changes guard), not as a batch backlog. See `projectprd/v861_success_confirmation_modal_PRD.md` / `projectplan/v861_success_confirmation_modal_plan.md`.
16.1 **Display ID in URLs (mandatory when ID Generation exists).** If a table has a human-readable `display_id` (from Admin ID Generation / `admin.generate_display_id`), deep links for view/edit/detail **must put that display ID in the URL** (e.g. `?id=GTL-0001` or path segment), not the UUID primary key. Loaders must resolve by `display_id` **or** UUID (backward compatible). Mutations still use the UUID after the row is loaded. Prefer `display_id` in success toasts. Applies to Platform, Simulator, and Admin. Adopt when creating or next amending a record flow. **Query-param "current entity" scoping (v872):** the same principle applies to context/scoping query params, not just a page's own record id — e.g. `/pm/*` pages carry `?projectId=<uuid-or-project_code>` because that route tree has no project path segment. Any **new** `/pm/*`-style page must resolve its scoping id via `usePlatformProjectId()` (`packages/shared/src/hooks/usePlatformProjectId.js`, also duplicated in `apps/platform`/`apps/simulator` — keep the three copies in sync) rather than reading `useSearchParams()` directly — the hook both resolves the id for API calls **and** self-corrects a raw-UUID `?projectId=` in the address bar to the friendly `project_code` once resolvable. Do not build a page-local query-param resolver for this.
16.2 **Admin ID Generation for new tables and seed/sample data (mandatory).** Every new application table that exposes a human-readable reference/identifier column (e.g. `*_reference`, `*_identifier`, `display_id`, `*_code`) **must** use the Admin ID Generation engine — do not invent local generators, UUID-hex suffixes, or hand-minted `PREFIX-YYYY-<uuid>` values.
   - **Register the table** in `database_tables` (see **Database Table Registration Rule** below).
   - **Ensure an Admin ID Generation rule exists** in `admin.id_generation_rules` for the qualified target (e.g. `public.your_table`, `sim.your_table`). If the table is new and **does not** already have a rule, create a companion seed SQL file under **`E:\project-nidus-admin\SQL\`** (versioned `v{N}_*.sql`) that inserts the rule — follow the pattern in `v156_id_generation_sequential_entity_rules_seed.sql` (abbreviation, description, sequential/date/scope/pad settings). Do **not** put Admin `id_generation_rules` seeds in the monorepo `SQL/` folder.
   - **Wire the column** with the shared AFTER INSERT trigger helper (`public.trg_apply_admin_display_id` / `sim.trg_apply_admin_display_id` from `v756*`) so inserts with a blank reference get `admin.generate_display_id('<schema>.<table>', id)`.
   - **Seed / sample / demo data** (rule 18.2): insert the display-ID column as `''` (or omit it only if a DEFAULT + trigger path exists) and let the admin trigger assign the real ID. **Forbidden in seeds:** concatenating project/record UUIDs, random hex, or any non-rule format into reference columns. Hand-minted non-empty values skip the trigger and violate Admin ID Generation (see v838 governance strategy fix).
   - **RPCs / create helpers** (`create_*_for_project`, etc.): insert `''` for the reference column; never call dropped local `generate_*_reference()` functions. Prefer the v823/v830/v838 pattern (blank insert + admin trigger + optional sequential fallback if no rule is configured).
   - **Platform–Simulator parity:** if the table exists in both schemas, seed **both** `public.*` and `sim.*` ID Generation rules in Admin and wire triggers in both schemas.
16.3 **Friendly URLs even without Admin ID Generation (mandatory, v910).** Rule 16.1 covers
tables with a `display_id` from Admin ID Generation. Plenty of records don't have one and
never will (e.g. a role's internal `role_name` slug, a lookup table's `code` column) but still
have *some* other column that's unique, stable, and human-readable. When one exists, deep
links for view/edit/detail **must use it in the URL** instead of the raw UUID — same principle
as 16.1, just a different source column. Concretely:
   - The loader must resolve by that friendly key **or** the UUID (same backward-compat
     requirement as 16.1) — detect which one arrived (e.g. a UUID-format regex check) rather
     than requiring two different routes.
   - If the friendly column is only unique within a scope narrower than global (e.g. a custom
     role's `role_name` is unique per-organisation, not platform-wide), the loader must resolve
     it within the caller's own scope — do not silently return another tenant's record on a
     name collision.
   - Mutations still use the UUID after the row is loaded, same as 16.1.
   - If genuinely no human-readable unique column exists on a record (rare), the UUID in the
     URL is acceptable — don't invent one just to satisfy this rule.
   - **Adopt when creating or next amending a record flow** — not a mandatory retrofit of every
     existing UUID-in-URL page, same adoption cadence as 16.1.
   - First applied to: Manage Roles / System Role Catalog's view/edit URLs
     (`admin/manage-roles/:id` etc. now carry the role's `role_name`, e.g.
     `admin/manage-roles/qa_test_lead`, not its UUID).
17. All SQL files(*.sql) should be created in the folder SQL for easy access. This SQL folder should be created on the root if it doesn't exist
17.1 Create a corresponding PRD file before creating the implementation plan. Create it in the folder /projectprd
17.2 Break a PRD into independently-grabbable GitHub issues using vertical slices (tracer bullets). Break the PRD into **tracer bullet** issues. Each issue is a thin vertical slice that cuts through ALL integration layers end-to-end, NOT a horizontal slice of one layer.
18. When creating any SQL files, make sure to give some version name that shows the sequence and rpecedence by which the files are created and for future refence.
18.0 **Next SQL version (mandatory, before every new `SQL/v{N}_*.sql`).** Never choose a version number from memory, from an open file, or from earlier in the conversation. Immediately before creating the file, list that repo’s `SQL/` folder and take the highest existing `v{N}` prefix, where `{N}` is the integer between `v` and the first `_` (`v1352_…` is 1352; `v135_…` is 135; numeric order, so `v10` is after `v9`). The new file is **max + 1**. If that number is already used — including when two files already share a number — do not add another file with it; use the next free integer above the highest. One new file, one new number. Applies to `E:\project-nidus\SQL\` and, when working in the Admin repo, to `E:\project-nidus-admin\SQL\` (check the folder you are about to write into). The same check applies to a new versioned plan file under rule 18.1.
18.1 Can you apply the same sequencing logic when creating implementation plans in projectplan folder. Versions for easy of knowing the sequence.
18.2 **Seed data (Platform, Simulator, and Admin):** Whenever a new feature introduces new database tables or demo-worthy reference data, create a **companion seed SQL file** in the **same repo’s** `SQL/` folder as the infrastructure migration — separate from the migration file. **Platform** seeds: `public` schema in `E:\project-nidus\SQL\`. **Simulator** seeds: `sim` schema in `E:\project-nidus\SQL\`. **Admin** seeds: `admin` schema in `E:\project-nidus-admin\SQL\`. Infrastructure migrations may include required system defaults; demo/sample rows belong in seed files. Seed files must be **idempotent** (`ON CONFLICT DO NOTHING/UPDATE`, fixed hex-only UUIDs where practical). When both Platform and Simulator share a feature (rule 34), create seed data for **both** schemas unless app-specific. **Display IDs in seed rows must follow rule 16.2** (blank reference + Admin `generate_display_id` / trigger — never hand-mint UUID-based references). If the new table has no row yet in `admin.id_generation_rules`, also add the Admin rule-seed SQL in `E:\project-nidus-admin\SQL\` before relying on seeded demo data.
19. All documentation files (*.md) should be created under the Documentation folder and the folder should be created on the root if it doesn't exist. The only root-level Markdown exceptions are `CLAUDE.md`, `ROADMAP.md`, and `REVIEW.md`.
20. Always push the code to the github after a major change has been done to the codebase or every 3 days, whichever comes first.
21. I will be creating a massive documentaion of this system and therefore do not override any planning files all planning files should be placed in in root folder "projectplan". Always document in a separate file for any changes you make and and guides for documentation for each topic or functionality/feature.
22. I will be creating a blog for the application features, hence you should always document any change by using a separate file where applicable.
23. For each new feature/functionality, always create unit tests for automated testing purposes
24. Make sure to have a distinct and separate folder strutures for a) Frontend and b) Backend. If they do not exist, created them and be updating/creating project files by following this folder structure religiously for easy future maintainability of the application. Any future updates to any functionality should not have a side effect of affecting any working functionality.
25. All data should be fetched from the DB tables and do not use mock or dummy data until I have confirmed the same.
25.1 **No hardcoding unless I explicitly say so (Platform, Simulator, and shared packages).** User-facing and configuration content must be loaded from the database — not baked into React/JS/config as the live source of truth. This includes (non-exhaustive): sidebar/menu labels and hierarchy (`menu_items` / role grants), page titles tied to menu rows, dropdown/select options and lookup lists, status/type enumerations that exist as tables or reference data, feature flags, organisation/project settings, and any copy or structure that operators may change without a code deploy. Prefer SQL migrations/seeds to create or update that data; the UI/services only query and render it. **Allowed without asking:** true UI chrome (layout, icons as presentation, Tailwind theme classes), route path constants that match registered routes, validation regexes, and temporary empty-shell labels only when a DB label is missing/equals `menu_code` (never override a real DB value). **Forbidden unless I explicitly request it:** hardcoded menu labels, static nav trees used instead of DB menus, client “force label” overrides, mock/dummy rows, and silent fallback datasets when a query fails — show an error/empty state instead. Same rule applies when amending existing code: do not introduce new hardcoding; prefer fixing the DB row or fetch path. **Admin parity:** see `E:\project-nidus-admin\CLAUDE.md` (same policy for `admin.*` data).
26. **NEVER use fallback data, mock data, or default static data unless explicitly requested by the user.** All data must come from the database. If database queries fail, handle the error appropriately but do not substitute with fallback data.
26. For all features that may require to upload bulk data from other existing project management tools or data, create a feature for both a) Single record capture and b) Bulk record upload/capture with all CRUD and user confirmation flows and where applicable, user the multi-step flows. **Downloadable bulk templates must include a legend / data dictionary** — see rule **71**.
26. When creating new and named components/folders always avoid Copyright/Trademark names for compliance with international laws and avoiding lawsuits.
27. Do not use or name any component with the word PRINCE2 due to copyright sensitivity. Use other non-copyright/trademark text, e.g. structured/traditional
28. The default them for all components/pages/forms/tables/dropdowns etc, should be dark during creation and setup.
28.1) **Theme-aware UI (mandatory for all NEW and AMENDED components).** Every page, form, card, table, modal, panel, dropdown, and visualisation must support both light and dark modes via Tailwind `dark:` variants (class strategy). Do **not** ship dark-only shells.
   - **Required pairs (examples):** `bg-white dark:bg-gray-900` · `text-gray-900 dark:text-gray-100` · `border-gray-200 dark:border-gray-700` · `bg-gray-50 dark:bg-gray-800` · `text-gray-500 dark:text-gray-400`
   - **Forbidden (unless intentional always-on brand chrome / solid CTAs):** lone `bg-gray-900`, `bg-gray-950`, `text-gray-100`, `border-gray-700` with no light counterpart on surfaces that sit inside the app chrome
   - **Solid CTAs OK:** `bg-blue-600 text-white` (and similar action buttons) may stay single-tone
   - **Parity:** apply the same theme classes in Platform and Simulator (rule 34.1). When touching Admin UI that mirrors the same pattern, apply there too (rule 34.2)
   - **Amend rule:** when you edit an existing component for any reason, fix any dark-only classes in that component in the same change
   - **Verify:** toggle light/dark in the app header and confirm cards, inputs, labels, and panels remain readable
29. For frontend components, always optimise for progressive web app(PWA) for mobile responsivenes.
30. All created images should be stored under the root folder "Design Images". Create it if it doesn't exist.
31) Provide clear code patches (full files or diffs) and explain changes.
32) Do NOT refactor unrelated modules
33) Always create a todo-list when working on a large or complex features/functionalities.
34) If you create any new features/functionalities/components in the Platform system/folder, always check if the same is applicable to the Simulator System. If applicable, then create the same functionality to cater for the Simulator System, else not. This includes validations rules, tables, fields, modifications etc. This makes sure that the Platform and Simulator systems are at par interms of applicable features/functionalities and components/tables/fields/RLS etc. the intention is to complete the system at the same time and fully deploy at the same time with similar features/functionalities.
34.1) **Platform–Simulator parity (compliance):** Any change to a common functionality that exists in both Platform and Simulator MUST be applied to both systems. When you change, optimise, or fix a feature on one system (e.g. Programme Dashboard, list pages, forms, services), apply the same change—or the equivalent for the Simulator schema and routes—on the other. Do not leave the Simulator behind when updating shared behaviour; both systems must remain at par for that functionality.
34.2) **Three-App Parity (Platform + Simulator + Admin).** The system has three applications:
   - **Platform:** `apps/platform/` in `E:\project-nidus` monorepo (port 5173)
   - **Simulator:** `apps/simulator/` in `E:\project-nidus` monorepo (port 5174)
   - **Admin:** Separate codebase at `E:\project-nidus-admin` (port 5175)

   Platform and Simulator share code automatically via `packages/*` in the monorepo. The Admin app is a separate codebase and must manually sync shared patterns. When creating or modifying shared functionality, apply the change to ALL applicable apps.

34.3) **`packages/*` is the single source of truth for shared code.** All shared UI components, utilities, hooks, and constants live in the monorepo's `packages/` directory and are consumed via `@nidus/*` imports. The Admin app should replicate the same patterns during development, and will consume published `@nidus/*` packages once GitHub Packages publishing is set up for production.
   - **No app-local copies or alias overrides (v1240).** `apps/*/vite.config.js` and `packages/modules/*/vite.config.js` must not alias `@nidus/ui` or `@nidus/shared/{utils,hooks,context,constants}` to app folders, and `apps/*/src/{components/ui,utils,hooks,context,constants}` must not exist. `node scripts/check-shared-drift.mjs --enforce` (run by `.github/workflows/shared.yml`) and the `no-restricted-imports` rule in `eslint.config.js` enforce this. Fix shared code once in `packages/*`.
   - **App-bound code stays in the app, outside those folders.** A hook/component/context that calls an app service (`apps/*/src/services/*`, which bind to `public` vs `sim`) lives in `apps/*/src/lib/` (hooks, contexts, utils) or `apps/*/src/components/shared-app/` (UI) — identical file per app where the only difference is the service binding. Prefer splitting the pure part into `packages/*` (e.g. the context object + reader in `@nidus/shared/hooks/useCurrentProject` / `useBranding`, provider in the app).
   - **Which app is running:** shared code reads `useAppConfig()` (`@nidus/shared/context/AppConfigContext`: `app`, `basePath`, `db`) instead of sniffing the URL. Module source compiled inside an app resolves app-side files via `@shell/…`.
   - See `Documentation/Shared_Package_Consolidation_v1240_Guide.md`.

   **Shared packages and what they contain:**
   - `packages/ui/` (`@nidus/ui`) — Table components (sortable headers, pagination, row numbers, card/table toggle), export menus, form components, modals, badges, search bars, loading/empty states, toast/notifications
   - `packages/shared/` (`@nidus/shared`) — Date/time/currency/number formatters, validation utilities, table row number utilities, pagination utilities, search/filter utilities, amount shorthand conversion (rule 36)
   - `packages/supabase/` (`@nidus/supabase`) — Supabase client configuration (`platformDb`, `simDb`)
   - `packages/config/` (`@nidus/config`) — Menu registries, constants

   **When you modify any `packages/*` component or utility:**
   1. The change is automatically available to Platform and Simulator (monorepo workspace)
   2. Check if the Admin app uses the same pattern — if yes, apply the equivalent change there too
   3. Note in the commit message: "Also applicable to Admin app" if Admin needs the same update

34.4) **Admin app shared patterns.** During development, the Admin app replicates these patterns from `packages/*` rather than importing directly:
   - Same Tailwind theme configuration (colours, fonts, spacing, dark mode via `class` strategy)
   - Same table component behaviour (sortable headers, card/table toggle, row numbers, export)
   - Same form validation patterns and success/error messages
   - Same dark theme default (rule 28)
   - Same export functionality patterns (Excel, CSV, JSON, Word, PowerPoint, XML, Print)
   - Same PWA/mobile responsiveness approach (rule 29, 39)

   **NOT shared with Admin (app-specific):**
   - Auth flows — Admin uses 2FA + invite-only + two-checkpoint activation; Platform/Simulator use standard auth
   - Sidebar menus — each app has its own menu config
   - Route structures — each app has its own routes
   - Business logic and services — domain-specific
   - Database schemas — `public` for Platform, `sim` for Simulator, `admin` for Admin

34.5) **Admin-specific codebase rules (separate mini-monorepo at `E:\project-nidus-admin`):**
   - Admin uses **Module Federation** (same pattern as v731). The shell (`shell/`) is the host app; each admin section is a federated module (`modules/<name>/`).
   - Admin has its own `CLAUDE.md` with admin-specific instructions
   - **Admin SQL** → `E:\project-nidus-admin\SQL\` only. **Platform/Simulator SQL** → `E:\project-nidus\SQL\` only (see **Repo-scoped SQL & plans** above).
   - Admin documentation → `E:\project-nidus-admin\Documentation\`. Monorepo documentation → `E:\project-nidus\Documentation\`.
   - **Admin plans** → `E:\project-nidus-admin\projectplans\`. **Monorepo plans** → `E:\project-nidus\projectplan\`.
   - Admin uses the `admin` Supabase schema — Platform and Simulator must NEVER read/write to `admin` schema (except `admin.feature_flags` via a read-only shared util)
   - **Narrow write exception (v765 / Admin v164):** Admin may call `public.sync_global_template_node` / `sim.sync_global_template_node` (via `admin.publish_global_template`) to upsert system-synced `pm_template_nodes` (+ field links) from `admin.global_template_library`. No other admin→public/sim writes are implied by this exception.
   - **Narrow read exception (v779 / Admin v177):** Admin may call `public.list_form_instances_for_template` / `public.get_form_instance_export_data` and the matching `sim.*` functions (via `admin.list_completed_form_instances` / `admin.get_completed_form_instance`) for **read-only** export of submitted form instance values. No other admin→public/sim reads are implied by this exception.
   - **Narrow write exception (v1241 / Admin v225):** Admin may write `public.site_products` / `public.site_content` (the public brand site's product cards and copy) only through the `public.admin_*site_*` SECURITY DEFINER RPCs in `E:\project-nidus-admin\SQL\v225_site_products_admin_rpc.sql`, gated by `system.public_site.edit` and audited. Admin `v230_site_nav_pages_enquiries_admin_rpc.sql` (v1241 Amendment A) extends the same exception to `public.site_nav_links` / `public.site_pages` (shared header/footer links and the brand site's common pages) and to status updates on `public.site_enquiries` (contact-form messages). Admin `v231_site_sections_admin_rpc.sql` (v1262) extends it to `public.site_sections` (marketing sections: drafts, publish), `public.site_preview_tokens`, and uploads to the public Storage bucket `site-assets` (policy via `public.auth_can_edit_public_site()`). Admin `v232_blog_posts_admin_rpc.sql` (v1263) extends it to `public.site_blog_posts` / `site_blog_attachments` / `site_blog_categories` and the private bucket `site-downloads`. Admin `v233_site_header_settings_admin_rpc.sql` (v1264) extends it to `public.site_header_settings` (each public header's colours and main button). Those tables have no client write policies. Visitors' gated-download leads are written only by `public.site_record_gated_download` (service role, via the `site-download` Edge Function). No other admin→public writes are implied by this exception.
   - **Narrow write exception (v1239 / Admin v227):** Admin may change `public.accounts.product_edition` and `public.planner_menu_allowlist` only through `public.admin_change_account_edition` / `public.admin_set_menu_planner_available` (`E:project-nidus-adminSQL227_planner_edition_admin_rpc.sql`), gated by `accounts.edition.change` / `system.planner_menu.edit` and audited. No other admin→public writes are implied by this exception.
   - **Narrow read/write exception (v1272 AI agents / Admin v235–v240):** Admin may read AI usage and write AI configuration only through the `public.admin_ai_*` and `public.admin_sim_ai_*` SECURITY DEFINER RPCs in `E:\project-nidus-admin\SQL\v236`–`v240` (gated by `ai.*` permissions, reason required, audited): `public.ai_platform_settings`, the admin columns of `public.ai_settings`, top-ups/adjustments in `public.ai_credit_ledger`, monthly AI credits on `subscription_plans` / `planner_plan_limits` / `ai_simulator_plan_credits`, `public|sim.ai_catalogue_*` and `languages.ai_supported`, embedding resets on `public|sim.search_index`, `sim.scenario_rubrics`, the AI columns of `sim.scenarios`, `sim.ai_assessment_calibration`, flag reviews on `sim.ai_assessment_flags` and the persona columns of `sim.npc_characters`. Learner identities and record text are never returned to Admin. No other admin→public/sim reads or writes are implied by this exception.
   - **Narrow write exception (v1311 register custom fields / Admin v242):** Admin may write `public.local_register_custom_field_settings` (default limit) and `public.local_register_custom_field_limit_overrides` (per-organisation limit) only through the `public.admin_register_custom_field_*` SECURITY DEFINER RPCs in `E:\project-nidus-admin\SQL\v242_local_register_custom_field_limit_admin_rpc.sql`, gated by `system.register_custom_fields.view` / `.edit`, reason required, audited. Those tables have no client write policies. No other admin→public writes are implied by this exception.
   - **Narrow write exception (v1341 consolidated role menus / Admin v249, amended v1528):** Admin may write `public.menu_sections`, `public.menu_slots`, `public.menu_item_placements`, `public.menu_items.default_section_code`, `public.account_menu_settings` (legacy sync only), and `public.system_menu_settings` (the **system-wide** consolidated-sidebar switch) only through the `public.admin_*menu*` / `public.admin_set_consolidated_menu_all` / `public.admin_get_system_consolidated_menu` SECURITY DEFINER RPCs (originally Admin `SQL/v249_consolidated_menu_admin_rpc.sql`; system-wide behaviour in monorepo `SQL/v1528_system_consolidated_menu_switch.sql`), gated by `system.menu_placements.view` / `.edit`, reason required, audited. Per-organisation consolidated-menu toggles are retired. Those tables have no client write policies; Platform and Simulator only read them (per-project switch-off goes through `public.set_project_menu_item_disabled` / `sim.set_practice_project_menu_item_disabled`, SQL v1453). No other admin→public writes are implied by this exception.
   - **Narrow read/write exception (v1352 background jobs / Admin v255):** Admin reads `public.background_jobs`, `public.background_job_runs`, `public.background_job_queue` (no payloads) and `public.background_job_settings`, turns jobs on / off, requests runs / re-runs and replays dead queue items only through the `public.admin_background_job_list|runs|set_enabled|run_now|rerun|replay_item` SECURITY DEFINER RPCs in `E:\project-nidus-admin\SQL\v255_background_jobs_admin.sql`, gated by `system.background_jobs.view` / `.run` / `.edit`, reason required, audited. Admin SQL also registers its own catalogue rows (`owner_system = 'admin'`) through `public.background_job_register`, and sets `public.background_job_settings.alert_hook_function` to `admin.background_job_alert`, which the monorepo runner calls (by that configured name, never a hard-coded `admin` reference) once per open alert. **Slice 3 (Admin `v262_background_jobs_housekeeping_admin.sql`)** extends it: Admin reads `public.retention_targets` and `public.storage_cleanup_buckets` / `_references`, and changes only a retention target's keep period / on-off, a Storage clean-up bucket's safety window / deletion switch / on-off and the two run-history keep periods of `public.background_job_settings`, through `public.admin_background_job_housekeeping|set_run_history_retention|set_retention_target|set_storage_bucket` (`.view` / `.edit`, reason required, audited); retention targets and reference columns are added by versioned monorepo SQL only. Those tables have no client policies; Platform and Simulator never read them. No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1358 organisation data / Admin v265):** Admin lists organisation export (later deletion) requests and legal holds, reads one organisation’s owner and ownership candidates, places / lifts a legal hold on `public.accounts` (`legal_hold*` columns) and transfers ownership (through `public.organisation_transfer_owner_apply`, SQL v1602), and opens / approves / rejects / cancels deletion requests (through `public.organisation_deletion_open_apply|decide_apply|cancel_apply`, SQL v1604; Admin `v266_organisation_deletion_admin.sql`, permission `organisations.data.approve`), and reads deletion records and their PDF certificates (Admin `v267_organisation_deletion_records_admin.sql`: `public.admin_organisation_deletion_records`, read-only Storage policy on the private bucket `organisation-deletion-certificates`, `organisations.data.view`) only through the `public.admin_organisation_data_requests|data_overview|set_legal_hold|transfer_owner|deletion_open|deletion_decide|deletion_cancel` SECURITY DEFINER RPCs in `E:\project-nidus-admin\SQL\v265_organisation_data_admin.sql`, gated by `organisations.data.view` / `.hold` / `.transfer`, reason required, audited. No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1356 public API & SCIM / Admin v260):** Admin may list organisation API credentials and usage, set `public.subscription_plans` API/SCIM enablement and rate limits, and emergency-revoke credentials only through the `public.admin_api_list_credentials` / `public.admin_api_usage_summary` / `public.admin_api_set_plan_limits` / `public.admin_api_revoke_credential` SECURITY DEFINER RPCs in `E:\project-nidus-admin\SQL\v260_api_scim_admin.sql`, gated by `system.api.view` / `.edit`, reason required, audited. Admin also seeds ID generation rules for `public.api_credentials`, `public.webhook_endpoints`, and `public.sso_connections`. No other admin→public reads or writes are implied by this exception. Simulator is out of scope for the public API (D11).
   - **Narrow read/write exception (v1363 module access / Admin v280):** Admin reads the add-on module catalogue and writes `public.module_access_plan_settings` (which plans include a module, monthly allowance) and `public.module_access_overrides` (per-organisation early access / switch-off) only through the `public.admin_module_*` SECURITY DEFINER RPCs in `E:\project-nidus-admin\SQL\v280_module_access_admin.sql`, gated by `system.modules.view` / `.edit`, reason required, audited. Those tables have no client policies; Platform, Simulator and Planner only call `public.module_access_for_me` / `public.module_available` / `sim.module_available` (SQL v1684), which read `admin.feature_flags` 'module.<code>' rows read-only. Every new add-on module page sets `menu_items.module_code` and checks `module_available` in its RPCs. No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1365 early warning / Admin v283):** Admin reads `public.early_warning_signals` (and override counts from `public.early_warning_thresholds`) and changes a signal's on / off, default Watch and default At-risk values only through `public.admin_early_warning_signals` / `public.admin_early_warning_set_signal` in `E:\project-nidus-admin\SQL\v283_early_warning_defaults_admin.sql`, gated by `system.early_warning.view` / `.edit`, reason required, audited. The catalogue table has no client policies; Platform, Simulator and Planner read it only through the `early_warning_*` SECURITY DEFINER functions (SQL v1689–v1691). Admin also seeds ID generation rules for `public.early_warning_warnings` / `sim.early_warning_warnings` (Admin v282). No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1367 lessons to risks / Admin v284):** Admin reads and changes only the system defaults row (`account_id IS NULL`) of `public.lessons_to_risks_settings` (number of suggestions, minimum match, promotion threshold, after-create notice) through `public.admin_lessons_to_risks_defaults` / `public.admin_lessons_to_risks_set_defaults` in `E:\project-nidus-admin\SQL\v284_lessons_to_risks_defaults_admin.sql`, gated by `system.lessons_to_risks.view` / `.edit`, reason required, audited. The table has no client policies; Platform and Simulator read and write it only through the `lessons_to_risks_settings_*` SECURITY DEFINER functions (SQL v1700, organisation row, PMO admin). No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1368 benefits after closure / Admin v285):** Admin reads and changes only the system defaults row (`account_id IS NULL`) of `public.benefits_after_closure_settings` (months before tracking is reviewed, days before a measurement owners are reminded, days overdue before the PMO is told) through `public.admin_benefits_after_closure_defaults` / `public.admin_benefits_after_closure_set_defaults` in `E:\project-nidus-admin\SQL\v285_benefits_after_closure_defaults_admin.sql`, gated by `system.benefits_after_closure.view` / `.edit`, reason required, audited. The table has no client policies; Platform and Simulator read and write it only through the `benefits_after_closure_settings_*` SECURITY DEFINER functions (SQL v1706, organisation row, PMO admin). Admin also seeds the ID generation rule for `sim.practice_benefits` (Admin v286). No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1369 offline field capture / Admin v287):** Admin reads and changes only the system defaults row (`account_id IS NULL`) of `public.field_capture_settings` (projects kept offline per person, days of records kept, storage cap, photos per field and per record, photo size, days before synced items are cleared) through `public.admin_field_capture_defaults` / `public.admin_field_capture_set_defaults` in `E:\project-nidus-admin\SQL\v287_field_capture_defaults_admin.sql`, gated by `system.field_capture.view` / `.edit`, reason required, audited. The table has no client policies; Platform, Simulator and Planner read and write it only through the `field_capture_*` SECURITY DEFINER functions (SQL v1713, organisation row, PMO admin). No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1370 approvals on the move / Admin v288):** Admin reads and changes only the system defaults row (`account_id IS NULL`) of `public.mobile_approvals_settings` (reminder working days) and the single row of `public.mobile_approvals_provider` (sender ids, WhatsApp template ids, test mode — no secrets), reads WhatsApp / SMS counts per organisation from `public.mobile_approvals_messages` / `public.mobile_approvals_ledger` (no numbers, no message text) and adds top-up rows to `public.mobile_approvals_ledger`, through `public.admin_mobile_approvals_overview|set_defaults|set_provider|usage|topup` in `E:\project-nidus-admin\SQL\v288_mobile_approvals_admin.sql`, gated by `system.mobile_approvals.view` / `.edit`, reason required, audited. These tables have no client policies; Platform and Simulator use them only through the `mobile_approvals_*` SECURITY DEFINER functions (SQL v1718–v1720). Twilio secrets stay Edge Function secrets. Admin also seeds ID generation rules for `public.project_status_updates` / `sim.practice_project_status_updates` (Admin v288). No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1371 client and donor portal / Admin v289):** Admin reads and changes only the system defaults row (`account_id IS NULL`) of `public.portal_settings` (invitation days and maximum, code minutes and tries, visit hours, guests per portal, reminder working days), and reads how many organisations set their own values, through `public.admin_portal_defaults` / `public.admin_portal_set_defaults` in `E:\project-nidus-admin\SQL\v289_portal_evidence_admin.sql`, gated by `system.portal_evidence.view` / `.edit`, reason required, audited. Guests, evidence, sign-offs and portal content are never returned to Admin. Organisation rows are changed only by each organisation's PMO admin (Portal settings, SQL v1726). Admin also seeds ID generation rules for `public|sim.portal_evidence_items` and `public|sim.portal_signoffs` (Admin v289). No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1372 donor and grant reporting / Admin v290):** Admin reads and changes only the system defaults row (`account_id IS NULL`) of `public.donor_reporting_settings` (reminder days before due, variance threshold, days to submit), and reads how many organisations set their own values, through `public.admin_donor_reporting_defaults` / `public.admin_donor_reporting_set_defaults` in `E:\project-nidus-admin\SQL\v290_donor_reporting_admin.sql`, gated by `system.donor_reporting.view` / `.edit`, reason required, audited. Grants, reports, figures and sign-offs are never returned to Admin. Organisation rows are changed only by each organisation's PMO admin (Donor Reporting Overview, SQL v1733). The donor_* tables have no client grants; Platform and Simulator use them only through the `donor_*` SECURITY DEFINER functions. Admin also seeds ID generation rules for `public|sim.donor_reports` (Admin v290). No other admin→public reads or writes are implied by this exception.
   - **Narrow read/write exception (v1373 Simulator training teams / Admin v291):** Admin reads and changes only the system defaults row (`team_id IS NULL`) of `sim.training_settings`, lists teams from `sim.team_subscriptions` / `sim.team_payments` (team name, owner email, status, seats, dates, payments), extends a team's paid-until date or adds free seats (logged as an `admin_adjust` payment), reads `sim.role_competencies` and sets `sim.scenario_rubrics.competency_key`, only through `public.admin_training_defaults|set_defaults|teams|team_adjust`, `public.admin_sim_competencies` and the extended `public.admin_sim_ai_upsert_criterion` in `E:\project-nidus-admin\SQL\v291_training_teams_admin.sql`, gated by `system.training_teams.view` / `.edit` (rubric: `ai.simulator.author`), reason required, audited. Learner names, cohorts, assignments and results are never returned to Admin. The training tables have no client grants; the Simulator uses them only through the `sim.tb_*` SECURITY DEFINER functions (SQL v1742); certificates are awarded only by the server (`sim.tb_certificate_check`), and the public certificate check `sim.tb_verify_certificate` is the only function granted to `anon`. Admin also seeds ID generation rules for `sim.training_cohorts` / `sim.training_assignments` (Admin v291). No other admin→sim reads or writes are implied by this exception.
   - **Narrow read/write exception (v1374 accounting export / Admin v292):** Admin reads and changes only the system defaults row (`account_id IS NULL`) of `public.accounting_settings` (payment read hours, spend read hour, tries before a record fails), and reads per-organisation counts and read times from `public.ledger_connections` / `public.accounting_records` and Simulator totals from the `sim` equivalents, only through `public.admin_accounting_defaults|set_defaults|health` in `E:\project-nidus-admin\SQL\v292_accounting_export_admin.sql`, gated by `system.accounting_export.view` / `.edit`, reason required, audited. Ledger tokens, client names, documents and amounts are never returned to Admin. Organisation rows are changed only by each organisation's PMO admin or Finance (Accounting › Settings, SQL v1751). The accounting tables have no client grants; Platform and Simulator use them only through the `ae_*` SECURITY DEFINER functions, the ledger worker only through `public.ae_w_*` (service role), and ledger tokens are sealed with the `LEDGER_TOKEN_KEY` Edge Function secret. Admin also seeds ID generation rules for `public|sim.ledger_connections` (LCON / SLCN) and `public|sim.accounting_export_batches` (AEXB / SAEB). No other admin→public/sim reads or writes are implied by this exception.
   - **Narrow read/write exception (v1375 tracker sync / Admin v293):** Admin reads and changes only the single row of `public.tracker_settings` (backup check minutes, token reminder days, tries before a send fails, items read per check), and reads per-organisation counts, statuses and check times from `public.tracker_connections` / `public.tracker_project_links` / `public.tracker_item_links` and Simulator totals from the `sim` equivalents, only through `public.admin_tracker_defaults|set_defaults|health` in `E:\project-nidus-admin\SQL\v293_tracker_sync_admin.sql`, gated by `system.tracker_sync.view` / `.edit`, reason required, audited. Tracker tokens, webhook secrets, task and item names are never returned to Admin. The tracker tables have no client grants; Platform, Simulator and Planner use them only through the `ts_*` SECURITY DEFINER functions, the tracker worker only through `public|sim.ts_w_*` (service role), and tracker tokens are sealed with the `TRACKER_TOKEN_KEY` Edge Function secret. Admin also seeds ID generation rules for `public|sim.tracker_connections` (TCON / STCN). No other admin→public/sim reads or writes are implied by this exception.
   - Platform and Simulator must NEVER import from the Admin codebase and vice versa
   - Admin shell dev server on port 5175; modules on ports 5180-5192. Use `dev-start-all.bat` at `E:\hifo\` to launch all systems
   - **Build commands:** `pnpm turbo build --filter=@nidus-admin/shell` for shell only · `pnpm turbo build --filter=@nidus-admin/<module>` for a single module · `pnpm turbo build` for all. Modules deploy independently — shell does NOT need redeployment when a module changes.
   - **New admin module:** Copy `modules/_template/`, configure `vite.config.js` with Module Federation remote, create CI/CD workflow at `.github/workflows/admin-<name>.yml`, register in `shell/src/moduleConfig.js`, wrap route in `<ModuleErrorBoundary>`

34.6) **Cross-codebase change checklist.** When modifying shared functionality, follow this protocol:
   1. Make the change in the PRIMARY app (where the task originated)
   2. If the change is in `packages/*`, Platform and Simulator get it automatically
   3. Check if Admin uses the same pattern — if yes, apply the equivalent change in the Admin codebase
   4. Note in the commit message which apps were updated: e.g., "fix: table sort — applied to monorepo + Admin"
   5. If Admin app doesn't exist yet (v735 not started), add a TODO comment: `// TODO(v735): Apply to Admin app`

35) Always check and fix the duplicate import errors each time a new feature/functionality is created.
36) Whenever you are creating a new amount/numeric field type, implement a feature/functionality that allows the user to enter some values/figures like 10t/T and convert 10,000(thousand) or 3m/M as 3,000,000(million) etc after pressing the Enter Key. Use any best practice applicable conversions for these amounts.
37) When creating a new feature that involves capturing new record or amend/edit existing record, always simultenously create a feature (or use existing) for the user to be able to put the record on hold and come back later to continue by selecting the record from the hold/draft queue instead of restarting recapturing the record data again.
38) Always add a feature/function(for both Plaform and Simulator systems) for each table/list and record viewing/reading as follows: 1) If it is a table/list, add a features/functionality to export to excel/powerpoint/word/csv/xml/json/print for the list of all the records that satisfied the selection criteria for these table records. If it is powerpoint/word, the default maximum number of exportable fields is 5, however, there should be some flexibility for the user to choose the fields to export upto a maximum of 10 fields/attributes.  2) If it is a record view/read/see mode, add feature/function to export a) Powerpoint and can be multiple pages based on the record data, b) MS Word with each field/attribute being a header, 3) Excel with fields/attribute being the column headers. The user should choose the right button based on the preferences. 4) For numbered or bulletted items, make sure that they are exported as such based on the what document type the user choose(ppt, docx, xls, csv, XML, JSon, Print). This makes it easy for human reading.5) For excel, show the bulleted multivalues one per each line, the same way a user will manually press alt+enter to enter values on a separate line. 6) The export functionality should show as a dropdown the list of export formats(excel/word/powerpoint/csv/xml/JSon/Print). 7) Utilise the existing exporting functionality/features to avoid redundant or duplicated code.
38.1) **Record exports use tables wherever the data is tabular (mandatory for NEW and AMENDED record export / View preview features — Platform + Simulator + Admin).** In the layout exports (PDF, Word, PowerPoint, Print, and the PDF tab of View), do not print tabular data as a run of "Label: value" lines or "A – B – C" text. Reference: Delivery Overview's export, Related section — each linked workstream is shown as a Detail | Value table followed by its own tables.
 - **Single-value fields → one Detail | Value table per section.** Text, number, amount, date, dropdown, yes/no, person, URL/email/phone. Put this table first in the section. Its rows carry no "1.1" numbering. Long text, lists, multi-selects and table fields keep their own headings, numbered in order after the table. In Details, ID/Title/Status sit in the table and Description follows it.
 - **Table fields → a real table** with one column per part (rule 67.1). Never dash-joined lines.
 - **Linked / child records** (e.g. a linked-records field, sub-records shown inside a parent): each record gets its description, a Detail | Value table of its single values, then each list under a bold caption as bullets and each table field under a bold caption as a real table.
 - **Lists stay lists.** One statement per line (objectives, scope, risks, decisions) stays bullets. A dash that is only part of a name ("Legacy core – corporate instance") does not make it a table. Before converting a field, check its saved values: it becomes a table only when every line splits into the same parts.
 - **Flat exports stay flat.** Excel, CSV, XML and JSON keep one value per field (multi-value cells one item per line), so they remain filterable and machine-readable.
 - **Page layout:** headings and caption rows are kept with the start of their content ("keep with next", as in Word), table header rows stay with the first data row and repeat on each new page, and rows never split across pages.
 - **Use the shared engine, don't hand-roll.** For Local Registers, `buildRegisterRecordExport` (`packages/shared/src/utils/registerRecordExport.js`) marks `fact` fields and builds linked `blocks`; `exportUtils.js` draws them (`sectionRenderSteps`, `factsTable`, `fieldBlocks`). Other record pages pass the same section shape (`fact: true`, `table`, `blocks`) to `ExportRecordMenu` / `ExportRecordButtons` rather than building their own table drawing.
 - **Adopt when creating or next amending** a record export. **Platform–Simulator parity** (rule 34.1). **Admin:** apply the same layout with Admin's own export utilities when that surface exists.

39) Always make sure to implement the Progressive Web App (PWA) functionality which will be used by users to access the system, especially through their mobile devices. This has to be done for ALL NEW/Amended/Updated funtionalities/Features added in the system(both Platform and Simulation).
40) For any NEW table/list, add clickable, sortable column headers to every table and list view across the Platform, Simulator, and Admin systems. Clicking a column heading cycles through: **unsorted → ascending → descending → unsorted**. Visual indicators (↑ ↓ ⇅) show the current sort state. This applies consistently to both HTML `<table>` pages and card/list-view pages (via a sort toolbar). The **`#` row-number column is never sortable.**
40.1) **Default list sort (mandatory for NEW and AMENDED tables/lists — Platform, Simulator, and Admin).** Until I explicitly override it for a named table/list, the **initial / default** row order (before the user clicks a column header) must be:
   1. **Alphabetically** (A→Z, case-insensitive) on the primary display label for that list (e.g. name, title, `display_title`, label, or the main human-readable column shown in the first data column — not the `#` row number and not a raw UUID).
   2. **Then by date created** (`created_at` ascending = oldest first) as the tie-breaker when labels match or the primary label is blank.
   - Prefer applying this in the query/`ORDER BY` when possible; otherwise apply the same multi-key sort in the client after fetch (and keep it consistent with Card and Table-List views).
   - User-driven column sorts (rule 40) still override this default for the session; clearing sort (back to unsorted) returns to this alphabet-then-created default — not to an arbitrary insertion or `updated_at`-only order.
   - **Exceptions only when I say so** for a specific table/list (document that exception in the feature plan/PRD). Do not invent alternate defaults (e.g. newest-first only) without that instruction.
   - **Admin parity:** same rule in `E:\project-nidus-admin\CLAUDE.md` (rule 12.1). Adopt opportunistically when amending an existing list.
41) For NEW tables/lists, add a consistent **Card ⊞ / Table-List ≡ view toggle** to every table and list page across the Platform, Simulator, and Admin systems (show all CRUD operation button for each record). Both views always include a **search bar**. **Default to Table-List ≡, not Card ⊞, where applicable** (registers/lists read better as a table on first visit — row-dense, scannable columns beat a stack of cards for most PM data). Card view stays available via the toggle; use `useViewMode(pageId, 'list')` (not `'grid'`) when wiring a new page unless the content is genuinely card-first (e.g. a visual/media-heavy gallery). The user's last-chosen view is remembered per page via `localStorage` and overrides this default on return visits.
42) Do NOT bypass RLS policies as a workaround.
43) Run the retest suite after each fix to confirm no regressions
44) For any **NEW or amended table/list view** (Platform and Simulator), show row numbers in **both** view modes when a Card ⊞ / Table-List ≡ toggle exists (rule 41):
   - **Table-list mode:** `#` as the **first column** via `TableRowNumberHeader`, `TableRowNumberCell`, and `getDisplayRowNumber()` from `src/utils/tableRowNumberUtils.js` — never inline `{index + 1}`. The `#` column is **never sortable** (rule 40).
   - **Card/grid mode:** `#N` badge via `RowNumberBadge` from `src/components/ui/RowNumberBadge.jsx`, using the **same** `getDisplayRowNumber(index, { page, pageSize })` values as the table view on that page.
   - Numbers reflect the **current visible order** (after search, sort, and pagination). For paginated lists, pass `{ page, pageSize }` into `getDisplayRowNumber()`.
   - Include `#` in list exports via `ExportListMenu` / `withExportRowNumbers()` (rule 38).
   - **Platform–Simulator parity applies** (rule 34.1). See `Documentation/Table_Row_Numbers_Guide.md`.

45) **App.jsx / route conventions — follow the active architecture phase.**

   **Phase: Monolith (✔ Complete — pre v729)** — no longer applicable.

   **Phase: Option B (✔ Complete — v729)** — no longer applicable.

   **Phase: Option A (✔ Complete — v730 — Turborepo monorepo)**
   - Each app has its own App.jsx: `apps/platform/src/App.jsx` and `apps/simulator/src/App.jsx`.
   - New Platform pages → add to `apps/platform/src/routes/platformRoutes.jsx`.
   - New Simulator pages → add to `apps/simulator/src/routes/simulatorRoutes.jsx`.

   **Phase: Module Federation (✅ Active — v731)**
   - Shell route files use `lazy(() => import('module_name/routes'))` — a remote import, not a file path.
   - New domain modules are registered in `packages/modules/<module-name>/` and declared in the shell's `moduleConfig.js`.
   - **Never bundle a module's pages into the shell.** All domain code lives in its own remote package.

   **Admin App (v735 — separate codebase)**
   - Admin has its own `src/App.jsx` at `E:\project-nidus-admin/src/App.jsx`.
   - Admin routes in `src/routes/adminRoutes.jsx` with role guards.
   - Admin uses standard `React.lazy()` — no Module Federation (it's a standalone app).

46) **Cross-domain import ban — Platform, Simulator, and Admin code must never import from each other.**
   - **Option A+:** `apps/platform/**` must not import from `apps/simulator/**` and vice versa. Shared code belongs in `packages/*` only.
   - **Module Federation (v731):** Platform modules must not import from Simulator modules and vice versa. Cross-domain shared logic must be promoted to `packages/shared/`.
   - **Admin app:** The Admin codebase (`E:\project-nidus-admin`) must never import from the monorepo and vice versa. Shared patterns are replicated, not imported cross-codebase (see rule 34.4).
   - ESLint `no-restricted-imports` rules enforce this boundary automatically — do not bypass them.

47) **Build script conventions — always use the scope-appropriate build command.**
   - **Option A (v730):** `pnpm turbo build --filter=@nidus/platform-app` · `pnpm turbo build --filter=@nidus/simulator-app` · `pnpm turbo build` for all. Turborepo caches unchanged packages automatically.
   - **Module Federation (v731):** `pnpm turbo build --filter=@nidus/<module-name>` to build and deploy a single module. The shell does NOT need to be rebuilt when a module changes.
   - **Admin app (v735):** `cd "E:\project-nidus-admin" && npm run build` — built independently from the monorepo. Admin builds do NOT trigger Platform or Simulator builds and vice versa.
   - **Never run a broader build than necessary** — it defeats the purpose of independent deployments.

48) **New file placement — always create files in the location matching the active architecture phase.**
   - The active phase is **Module Federation (v731)** in the monorepo + **Admin (v735)** as a separate app.
   - **Option A (v730 — base structure):** Platform pages → `apps/platform/src/pages/` · Simulator pages → `apps/simulator/src/pages/` · Shared components → `packages/ui/src/` · Shared utils → `packages/shared/src/utils/`.
   - **Module Federation (v731):** New domain module → `packages/modules/<module-name>/` with its own `package.json` and `vite.config.js`. Register it in both shell `moduleConfig.js` files and create a dedicated CI/CD workflow file.
   - **Admin app (v735):** All Admin pages → `E:\project-nidus-admin/src/pages/` · Admin services → `src/services/` · Admin components → `src/components/`. Admin files are NEVER created inside the monorepo.
   - **Never create Platform-specific files inside the Simulator app folder or vice versa.** Never create Admin files inside the monorepo or monorepo files inside the Admin codebase.

49) **Shared package import convention — use `@nidus/*` package names in the monorepo.**
   - All imports of shared code within the monorepo must use package names: `import { Button } from '@nidus/ui'` · `import { formatCurrency } from '@nidus/shared/utils/formatCurrency'` · `import { platformDb } from '@nidus/supabase'`. Relative paths that cross app or package boundaries will break builds.
   - **Never use a relative path (`../../../packages/...`) to reach a workspace package.** Always use the registered package name.
   - When adding a new export to a shared package, update that package's `index.js` exports and bump its version if it introduces a breaking change.
   - **Admin app:** During development, Admin uses its own local copies of shared patterns (not `@nidus/*` imports). Once GitHub Packages publishing is set up, Admin will install `@nidus/ui` and `@nidus/shared` as regular npm dependencies.

50) **Module Federation registration — every new domain module must be fully registered.**
   When creating a new domain module under `packages/modules/` (v731+):
   - Copy `packages/modules/_template/` as the starting point.
   - Add the module's remote URL env var to both `apps/platform/.env` and `apps/simulator/.env` (or whichever shell loads it).
   - Register the remote in the relevant shell's `vite.config.js` `remotes` block.
   - Add the lazy remote import to the shell's route file (`platformRoutes.jsx` or `simulatorRoutes.jsx`).
   - Wrap the route in `<ModuleErrorBoundary>` — a broken module must never crash the shell.
   - Create a dedicated CI/CD workflow file: `.github/workflows/module-<name>.yml`.
   - Assign the module a unique local dev server port (see v731 plan for the port registry).
   - If the new module is a Platform module, check rule 34 — create the Simulator equivalent if applicable.

51) **Keep `DEV_MODULES.md` in sync with the module registry.** Each app has a module dev-start reference:
   - Platform: `E:\project-nidus\apps\platform\DEV_MODULES.md`
   - Simulator: `E:\project-nidus\apps\simulator\DEV_MODULES.md`
   - Admin (separate codebase): `E:\project-nidus-admin\DEV_MODULES.md`

   Whenever a module is added to `packages/modules/registry.js` (`PLATFORM_MODULES` or `SIMULATOR_MODULES`), add its row (module, folder, port, `turbo dev --filter` command) to the matching `DEV_MODULES.md`. Whenever a module is completely removed, delete its row and its `registry.js` entry. Do this as part of the same change that adds/removes the module — do not leave it for a follow-up.

52) For any **NEW or amended create/edit form** (Platform and Simulator), wire the shared unsaved-changes guard via `useUnsavedChangesGuard(isDirty, message?)` from `@nidus/shared/context/UnsavedChangesContext`. Mount `UnsavedChangesProvider` once inside `<BrowserRouter>` in each app's `App.jsx` (already done). Each form computes its own `isDirty` (e.g. diff loaded snapshot vs current state) and uses `confirmDiscard()` for Cancel/close actions and `requestNavigation()` for programmatic navigation. **Platform–Simulator parity applies** (rule 34.1). Existing forms adopt opportunistically when next touched — no one-pass retrofit.

53) **Approval justification & field lock (Record Lifecycle, Platform + Simulator).** Every decision surface for a governed record (`AuthorisationRequestModal` in decide mode, or any per-record lifecycle panel) must require a mandatory justification/comments field before Approve or Reject can be confirmed — disable the action buttons while the notes field is empty/whitespace-only; never allow a silent optional-notes decision. While a record's `record_status === 'unauthorised'`, its edit/detail form must render read-only (e.g. wrap the field block in `<fieldset disabled>`) so the approver can review the pending change but not alter the underlying data. **Platform–Simulator parity applies** (rule 34.1) — apply identically to both apps. See `projectplan/v751_approval_justification_and_field_lock_plan.md` and `v752_record_lifecycle_defer_apply_plan.md`.

54) Explore a codebase to find opportunities for architectural improvement, focusing on making the codebase more testable by deepening shallow modules, to improve architecture, find refactoring opportunities, consolidate tightly-coupled modules, or make a codebase more AI-navigable, urface architectural friction, discover opportunities for improving testability, and propose module-deepening refactors as GitHub issue RFCs.

55) What the PRD specification should include:

    a) Problem statement — what is broken or missing, and why it's worth solving, in the project's own vocabulary.
    b) Solution — the shape of the fix at a high level, before any implementation detail.
    c) User stories — an extensive, numbered list of the concrete behaviours the change must support, each one independently checkable.
    d) Implementation decisions — the choices already settled during the conversation, so they aren't relitigated later.
    e) Testing decisions — the seams the feature will be tested at, and what "done" looks like.
    f) Out-of-scope items — what this change deliberately does not cover, to keep the ticket bounded.
    g) Further notes — anything else worth carrying forward that doesn't fit the sections above.

56) When creating a new PRD/Plan Interview me relentlessly about every aspect of this plan until we reach a shared understanding. Walk down each branch of the design tree, resolving dependencies between decisions one-by-one. For each question, provide your recommended answer.

57) Interview me relentlessly about every aspect of this plan until
we reach a shared understanding. Walk down each branch of the
design tree, resolving dependencies between decisions
one-by-one. For each question, provide your recommended answer.

58) Ask the questions one at a time, waiting for feedback on each
question before continuing. Asking multiple questions at once is
bewildering.

59) If a *fact* can be found by exploring the codebase, look it up
rather than asking me. The *decisions*, though, are mine — put
each one to me and wait for my answer.

60) Do not enact the plan until I confirm we have reached a shared
understanding.

61) **Icon-only row/detail-bar actions for View/Edit/Delete (mandatory for NEW and AMENDED list/detail pages).** Every table/card row-actions column and every record-detail top action bar must render View/Edit/Delete as icon-only buttons — no visible text label — via `RowActionButton` from `@nidus/ui` (`variant="view"|"edit"|"delete"`, blue/amber/red respectively, `Eye`/`Pencil`/`Trash2` from `lucide-react`). Each button carries a `title`/`aria-label` (the `label` prop) and shows a themed hover/focus tooltip via the paired `Tooltip` component — never ship an icon button with no accessible name. This does **not** apply to Export format dropdown menus (PDF/Word/Excel/etc. keep icon+text) or to other action types (Assign, Approve, Reject, Duplicate, Archive, Cancel, Print, Hold/Draft — these stay text-labeled unless a future rule says otherwise). Existing pages retrofit opportunistically when next touched, per the batched migration in `projectplan/v840_icon_only_row_actions_plan.md`. **Admin app:** use `AdminIconActionButton`/`AdminTooltip` from the Admin app's own `packages/ui` (see Admin rule 15) — same contract, no cross-repo import.

62) Since this system is going to be a SaaS system where there won't be too much training, hence the system should be simplified. Always make all created components(forms, pages, tables, lists, dropdowns etc) are simplified as much as possible and as user-firendly as possible, do not complicate the UX where it is applicable.

63) **Audit details tab on Template / Form detail surfaces (mandatory for NEW and AMENDED).** Any **new or amended** Template or Form **detail / view / builder** page (Platform and Simulator) that shows a single template definition, form template, or form instance must expose a tabbed chrome:
 - Primary tab: **Details** / **Document details** / **Form details** (content) — **default selected**.
 - Secondary tab: **Audit details** — card layout matching the shared pattern: **Identity**, **Classification**, **Record history**, and optional **content/version history** when a linked row exists.
 - Use shared UI from `@nidus/ui` (`AuditField`, `AuditCard`, `AuditDetailsPanel`, `DetailAuditTabList` or successors) — do not invent a one-off audit layout.
 - **Never** show a Technical reference card (internal UUID, content row id, storage table name) on user-facing Audit details.
 - **Scope reference** (and similar foreign keys): show a **friendly label** (e.g. `project_code`) when resolvable; UUID only as fallback. Prefer `resolveScopeReferenceLabel` from `@nidus/shared/utils/auditDisplayUtils.js`.
 - Form **instances**: keep any existing activity timeline (e.g. `FormAuditTimeline`) on the **Audit details** tab beneath the cards.
 - Form **templates**: include the Audit tab on the builder in **view and edit**.
 - **Platform–Simulator parity** (rule 34.1). When the same surface exists in Admin, apply the equivalent pattern with Admin-local UI copies (rule 34.2).
 - Adopt opportunistically when amending an existing detail page that still lacks the tab. See `projectplan/v866_template_form_audit_details_tab_plan.md` / `Documentation/Template_Form_Audit_Details_Tab_v866_Guide.md`.

63.1) **Audit tab is mandatory on every record-CRUD form, not just Template/Form surfaces (system-wide, Platform + Simulator + Admin — v871).** Rule 63's requirement extends to **any new or amended component that creates, edits, or views a single persisted database record** — Risks, Issues, Changes, Projects, Stakeholders, PID/PRINCE2 documents, resource/appointment records, and simple reference/lookup/config-data admin forms alike. Not just substantive business records — a "manage project statuses"-style admin CRUD form needs the tab too.
 - **Same fixed 3-card structure as rule 63**: Identity / Classification / Record history, with each card's individual fields adapted to whatever that record type actually has — do not invent a per-form-type card layout.
 - **Tab is always visible, even for a brand-new unsaved record** — show "Audit details appear after this record is saved" as a placeholder until the record has been saved once. Never hide the tab entirely between create and edit modes of the same form.
 - **Use `DetailAuditTabList`'s generalised `tabs` prop** (an explicit `{ value, label }[]` array) for any form with more than two content tabs — do not hand-roll a separate tab-switching mechanism just because a form has more sections than a simple Details/Audit pair. The component is fully backward compatible with the simpler `detailsLabel`/`auditLabel`/`extraTab` shape for 2-3 tab forms.
 - **Excluded**: filter/search panels, export/print/download dialogs, confirmation-only prompts with no field data, generic UI utility modals (image viewers, help popups), in-form picker/selector widgets, and bulk-action modals operating on multiple records at once. None of these edit a single record's own fields.
 - **Metadata only** — this rule does not require a field-level change log (old value → new value per edit). That is a deliberately separate, larger effort; do not attempt to backfill it as part of adopting this rule.
 - **Admin parity**: same rule in `E:\project-nidus-admin\CLAUDE.md` (rule 16.1) — use `@nidus-admin/ui`'s equivalent components.
 - **Adopt opportunistically**: existing forms not yet covered are tracked in `projectplan/v871_system_wide_audit_tab_plan.md` (full census by domain) — pick them up progressively as each is next touched, in addition to any dedicated rollout pass. **Every genuinely new record-CRUD form from this point forward must ship with the Audit tab from day one** — this is not an opportunistic-only rule for new forms, only for the existing backlog.

64) **Clickable dashboard summary cards (mandatory for NEW and AMENDED dashboard/summary
cards — Platform, Simulator, and Admin, v893).** Any card on a Dashboard tab or rollup
dashboard whose number is a **COUNT or SUM of individually-identifiable records matching an
expressible filter** (status, category, level, date range, etc.) must be clickable: clicking
navigates to that filtered subset on the record's list/register page, using each register's
own existing filter state where the page's Dashboard and Register views live together
(`setFilters(...)` + switch tab), or a URL query parameter when the card links to a
different page (e.g. `?filter=open`, read on mount via `useInitialFilterFromQuery` from
`@nidus/shared/hooks/` and folded into the target's own filter state). Use `DashboardStatCard`
(`@nidus/ui`, Platform/Simulator) or `AdminCard`'s `onClick`/`to` props (Admin) — do not
hand-roll a new static `<div>` tile. `MetricCard` (`components/analytics/MetricCard.jsx`)
already supports `onClick` for the same purpose where it's the established pattern in a file.
**Do not make a card clickable** when its number is an **average, percentage/ratio, or
blends multiple distinct entity types** into one figure (e.g. "Avg Health Score", "%
realized", a budget sum spanning heterogeneous cost lines) — these have no single coherent
list of records behind them; leave them static, no hover affordance, no tooltip explaining
the exclusion. If a card's implied filter doesn't exist yet on the target list page, add the
filter capability — do not link to an unfiltered list as a substitute, and do not silently
leave the card non-clickable instead. If wiring a card would require building an entirely new
list/register page that doesn't exist anywhere in the codebase (not just adding a filter to
an existing one), leave it static and note the gap in the plan/PRD rather than either building
the new page as a side effect or quietly skipping it. A single-page widget with only one
always-visible list may satisfy this rule via scroll-into-view instead of a tab/filter switch
when there's no separate register view to navigate to. **Platform–Simulator parity applies**
(rule 34.1) — but where Simulator's equivalent dashboard is built on a genuinely different data
model or component tree (not a mirror of the Platform file), do not force-fit a parity change
across that boundary; document the gap and recommend it as separate, scoped work instead (see
`projectplan/v893_clickable_dashboard_summary_cards_plan.md` for a worked example — Simulator's
PM/PMO/Portfolio "Practice" module dashboards). **Adopt opportunistically** for any dashboard
card not yet covered by the v893 rollout when next touched. See `projectprd/v893_clickable_
dashboard_summary_cards_PRD.md` / `projectplan/v893_clickable_dashboard_summary_cards_plan.md`.

65) **Non-modal forms by default (mandatory for NEW pages/forms, Platform + Simulator +
Admin, v910) — until I explicitly say otherwise.** Any new create/edit/view surface for a
record — the kind of thing that would previously have been built as a popup/dialog/modal
form — must be implemented as its own dedicated routed page with its own URL, not a modal
overlay. This matches the pattern most record-detail pages in this codebase already use
(e.g. `risks/:id`, a full page with its own back button, not a popup) and pairs naturally
with rule 16.1's URL/display-ID conventions. Mode (create/view/edit) is expressed by the
route (e.g. `entity/create`, `entity/:id`, `entity/:id/edit`), not by a prop toggling a
modal's `isOpen`/`readOnly` state.
- **Excluded from this rule** — these stay as modals/dialogs, same as before, because they
  aren't a record-CRUD form: confirmation prompts (Approve/Reject/Delete confirm), small
  action dialogs that don't edit a full record's fields, filter/search panels, image/file
  viewers, generic help/info popups, and bulk-action modals operating on multiple records at
  once — same exclusion list as rule 63.1.
- **Adopt opportunistically** for existing modal-based forms — convert one the next time I
  ask you to touch it, not as a mandatory retrofit pass across the whole app.
- **No exceptions remain.** The schedule task form's modal exception (v1265, owner decision
  2026-10-12) was withdrawn by the owner on 2026-11-14. Every schedule view now opens the routed
  task page (`schedule/tasks/new[?parent=…]`, `schedule/tasks/:taskKey`, `…/edit`) via
  `useTaskPage()` (`packages/planning/src/hooks/useTaskPage.js`). Old `?task=…` links redirect
  to that page.
- **Platform–Simulator parity applies** (rule 34.1): build the routed page for both apps in
  the same change. **Admin parity**: see `E:\project-nidus-admin\CLAUDE.md` rule 18.
- First converted under this rule: Manage Roles' Create/View/Edit Role surface
  (`OrgRoleEditorModal` → `OrgRoleDetail.jsx` at `admin/manage-roles/create` ·
  `admin/manage-roles/:id` · `admin/manage-roles/:id/edit`, both apps).

66) **Performance pass on every NEW or AMENDED component (mandatory, Platform + Simulator +
Admin, v914).** Whenever you create a page/component, or touch an existing one for any reason,
check its data-loading path for the specific classes of waste this rule exists because of
(real incidents: Create Role / Create Menu Bundle loading noticeably slowly):
   - **Sequential awaits that don't need to be sequential.** If two fetches don't depend on
     each other's result, fire them together (`Promise.all`) instead of one after another. If a
     third fetch only needs one field from an earlier result (e.g. an account id), chain it off
     that specific promise (`somePromise.then(...)`) so it starts the moment that value is
     ready — not after the entire unrelated batch finishes.
   - **Redundant duplicate resolution.** Don't let two different functions each independently
     resolve the same expensive lookup (e.g. the current user's organisation, which itself can
     be several sequential queries deep on a cold cache) when the result is already available,
     or already in flight, from a sibling call — pass it through instead of re-deriving it.
   - **Repeated fetches of data that barely changes.** If a component reloads the same,
     largely-static reference data on every mount (e.g. a shared picker's option list), add a
     short-lived cache with a sensible invalidation trigger (cleared wherever that data actually
     gets written). Prefer `sessionStorage` over a plain in-memory module variable when the
     value should survive a hard reload — a hard reload wipes all JS module state, and is a
     normal part of how a page gets exercised, not just in-app SPA navigation. Mirror the
     `nidus:acct:*` / `nidus:grantableMenuItems:*` sessionStorage patterns in
     `accountResolution.js` / `organisationCustomRoleService.js` rather than inventing a new
     caching shape.
   - **Don't over-apply this.** A simple page with one query, or a component with no data
     fetching at all, needs none of the above — this rule is about removing waste that's
     actually present in a *waterfall* of dependent-looking-but-independent calls, not about
     adding caching/parallelization ceremony to code that has no such problem (rule 62:
     simplicity still wins over speculative optimization).
   - **Platform–Simulator parity applies** (rule 34.1) — apply the same fix to both apps' copy
     of a file. **Admin parity**: see `E:\project-nidus-admin\CLAUDE.md` rule 19.
   - First applied under this rule: `getManageRolesAccess()` / `getGrantableMenuItems()` /
     `getMenuBundleById()` in `organisationCustomRoleService.js` /
     `organisationMenuBundleService.js`, and the `loadRole()` / `loadBundle()` waterfalls in
     `OrgRoleDetail.jsx` / `MenuBundleDetail.jsx`.

67) **Multi-line list fields (mandatory for NEW and AMENDED — Platform + Simulator, v1061).** Any field that captures multiple text lines as a list (objectives, success criteria, “one per line” values, and similar) must use `@nidus/ui` `MultiLineListInput` with:
   - A stable required `viewModeId` (persisted via `useViewMode`; do not invent keys from labels).
   - Card ⊞ / Table-List ≡ toggle (`ViewToggle`), **default Table-List ≡**.
   - Table mode: `#` row numbers, item column, icon-only Edit/Delete (`RowActionButton`); **inline edit** with Save/Cancel.
   - Confirm-before-delete (and confirm before Clear all).
   - Persist the value as a **newline-joined string** unless a dedicated child table already exists for that data.
   - Optional `itemColumnLabel` for the table header (default `Item`).
   **Adopt opportunistically** when amending a page that still uses a local/stacked-only multi-line control (e.g. `apps/*/components/project/MultiLineListInput.jsx`). First reference adopter: Project Details Objectives / Success Criteria. **Admin parity:** use `@nidus-admin/ui` `AdminMultiLineListInput` — see `E:\project-nidus-admin\CLAUDE.md` rule 20. See `projectprd/v1061_multiline_field_table_list_crud_PRD.md` / `projectplan/v1061_multiline_field_table_list_crud_plan.md`.

67.1) **Splittable multi-value fields are tables (mandatory for NEW and AMENDED — Platform + Simulator).** When each line of a multi-value field splits into two or more stable parts, do **not** store it as `multi_line` (one Item column). Use field type `table` (`@nidus/ui` `TableListInput`) with one named column per part, so the user can search the rows and sort by clicking a column heading.
   - **Splittable** means the label or the saved lines already separate distinct attributes — with a tab, or with a spaced dash (`Deliverable – 2026-03-08 – Olivia Banda`, `Role – Name`, `Term – Definition`, `Risk – Mitigation`, `Version – Date – Author – Change`). Key Deliverables on Workstreams is the reference: columns **Deliverable | Target date | Owner**.
   - A date part uses column type `date`. A short fixed list uses column type `select`. Everything else is text.
   - Define the columns on the field (`dropdown_options`: `{ value, label, type?, options? }`). Keep the stored value as one row per line, tab between cells. Lines already saved as `A – B – C` must still read into those columns.
   - **Not splittable** — stay `multi_line`: one statement per line (objectives, in scope, out of scope, a single decision) and a dash that is only part of a name (`Legacy core – retail instance`) and is not on every line.
   - **Adopt when creating the field, and when next amending** a `multi_line` field whose label or saved values are splittable. **Platform–Simulator parity** (rule 34.1). Admin: the same column split on Admin’s equivalent table control when that surface exists.

68) **Regional & Format Settings (mandatory for NEW and AMENDED format-sensitive surfaces — Platform + Simulator, v1062 / local fields v1065).** Organisation defaults + optional per-field project overrides for Country (ISO code from `countries`), Currency, Date format, Time zone, Amount decimals, Number grouping, First day of week, Display locale, Time format (12h/24h), Fiscal year start month, Negative number style, and Percent decimals live in `organisation_regional_format_settings` / `project_regional_format_settings`. Optional **local** (custom) fields: definitions in `regional_format_local_field_definitions` (org-defined or project-only); values in `local_field_values` JSONB (+ `local_field_overrides` on project rows); types text/number/boolean/date only — no local dropdowns. Resolve core via `resolveRegionalFormatSettings` / `loadResolvedRegionalFormatSettings`; local via `resolveLocalFieldValues` from `@nidus/shared`. When creating or amending UI/export that formats money, dates, or numbers, consume the **resolved** pack for the current organisation (+ project when in project scope) — do not hard-code `$` or a fixed date pattern. Org editors: PMO Admin / Account Owner. Project overrides / project-only locals: Project Manager. Menus: Project Setup → Regional & Format Settings; PMO Configuration and Account/Organisation Settings (same org page). See `projectprd/v1062_regional_and_format_settings_PRD.md` / `projectprd/v1065_regional_format_local_fields_PRD.md`.

69) **Searchable long-list dropdowns (mandatory for NEW and AMENDED single-selects — Platform + Simulator + Admin, v1064).** Any single-select whose option list has **≥ 12** options (or is known-long: IANA time zones, countries, currency catalogs, large user/role pickers) must use `@nidus/ui` **`SelectField`** (Admin: `@nidus-admin/ui` `SelectField`), which renders `SearchableSelect` at that threshold. Short enums stay native. Use `forceSearchable` for async/known-long lists before count is known; `forceNative` only when intentionally short. `allowCustom` stays off unless the field already needs free-text. Multi-select is out of scope (use existing multi components). Do not introduce third-party select libraries. See `projectprd/v1064_searchable_long_list_selects_PRD.md` / `Documentation/Searchable_Long_List_Selects_v1064_Guide.md`.
70) **Keep `Documentation/Core_PM_and_Industry_Menu_Taxonomy.md` in sync with the menu structure (mandatory whenever a menu is created, moved, renamed, or removed).** That file is the functional taxonomy of the Generic/Core PM menu and every industry pack — it must reflect reality, not go stale. Whenever a `menu_items` change ships (new leaf/section, `route_path` change, re-parenting, rename, deactivation) in the **same change**:
   - Add/update/remove the corresponding line(s) in the taxonomy tree (Section 3 for Generic/Core PM, the relevant industry section for a pack-specific item) — same depth convention as the existing tree (Level 1 = sidebar section, Level 2 = expandable menu, Level 3 = route/page, Level 4+ = tabs/sub-nav/workflow steps per Section 17).
   - Note the introducing version in parentheses next to a new leaf (e.g. `Document Signatory (v1067)`), matching the existing style, so the taxonomy doubles as a change history.
   - Do **not** invent menu_codes or hierarchy inline in the tree text (it stays conceptual, per the doc's own header) — just keep the human-readable path accurate.
   - This applies to Platform, Simulator, and any industry pack menu change alike. Admin's own menu structure is out of scope for this specific file (Admin has its own docs per its `CLAUDE.md`).
   - Treat this the same way rule 51 treats `DEV_MODULES.md`: part of the same change that touches the menu, not a follow-up task.
   - **Pair it with rule 75 (consolidated role menus).** The taxonomy is the **catalogue** (what exists, grouped by Core PM and industry). Do not reorganise it into the consolidated sections. In the same change:
     - Add the item's sidebar placement as a tag after the version on new or moved lines, e.g. `Open Banking APIs (v1460) → §5 Deliver & Test`. Use the section numbers and names in `Documentation/Consolidated_Role_Menus_Proposal.md` §2.
     - Update that document's placement tables: §3 for core items, §4 for industry items, plus any role menu in §6 that should show the item.
     - A menu change is not complete until **both** documents are updated.
     - Once the placement table exists in the database, the placement document is generated from it (rule 75), and this step becomes "add the placement rows". The taxonomy update stays.

71) **Bulk upload templates must include a legend / data dictionary (mandatory for NEW and AMENDED bulk-import flows — Platform + Simulator + Admin, v1101).** Whenever a user can **download** a bulk-upload template (CSV, Excel/XLSX, JSON, or any other offered format), **every** downloadable format must embed a **legend / file dictionary** that documents each import column so operators can fill the file without separate training. Do not ship a bare header + sample-only template.

   **Required dictionary content (per field):** field/column name · required Yes/No · data type · max length (or practical limit) · allowed values / enums · format notes · accepted aliases (if the parser accepts alternate headers).

   **How to embed by format (match Contact Directory / Governance Members patterns):**
   - **Excel:** separate **Instructions** and **Legend** sheets (plus a data sheet with headers + optional sample row).
   - **CSV:** a **DATA DICTIONARY** block at the top of the same file using `#` comment lines so parsers that skip comments do not import legend rows as data.
   - **JSON:** a top-level `DATA_DICTIONARY` (or equivalent) array/object alongside the data array (e.g. `CONTACTS` / `MEMBERS` / `rows`) — never data-only JSON without the dictionary.

   **Scope:** applies to Platform, Simulator, and Admin whenever those apps offer bulk template download. **Platform–Simulator parity** (rule 34.1) when the same import exists in both. **Admin parity:** see `E:\project-nidus-admin\CLAUDE.md` rule **22**.

   **Adopt opportunistically** when next amending an existing bulk-upload flow whose templates still lack a legend; every **new** bulk-upload feature must ship with legends in **all** offered download formats from day one.

72) **Organisation branding must never repaint Table/List informational text (mandatory, system-wide — Platform + Simulator, incident fix).** `BrandingContext.jsx`'s `injectBrandOverrides()` (`apps/platform/src/context/BrandingContext.jsx`, `apps/simulator/src/context/BrandingContext.jsx`) injects a global `<style id="nidus-brand-overrides">` tag that remaps common Tailwind utility classes to the organisation's configured brand colours with `!important`. This is the **only** branding mechanism in the codebase and it is **class-based, not component-aware** — it cannot tell a branded CTA link apart from a Log ID or reference-code column in a table. It was found repainting Change Log's `text-blue-600 dark:text-blue-400` Log ID column a customer's brand colour (green), when that text must stay theme-standard.
   - **The fix (already applied):** `injectBrandOverrides()` overrides `bg-*`, `border-*`, and `focus:ring-*` Tailwind classes only. It does **not** touch any `text-*` colour class. Do not re-add a `/* ---------- Text colours ---------- */` block (or any other `.text-{color} { color: ... !important; }` rule) to this function — that is exactly the regression this rule exists to prevent.
   - **Why this is the centralised fix, not a per-page one:** because the override is global and class-based, the only reliable way to keep brand colour off informational text everywhere is to keep text colour out of the override function entirely — not to chase individual table/list components. Do not attempt to "scope" brand text-colour overrides to non-table contexts (e.g. via wrapper classes) as an alternative; that reintroduces per-page maintenance burden for no benefit, since informational text (IDs, codes, statuses, data values, timestamps) should never be brand-coloured anywhere in the app, table or not.
   - **What stays branded:** buttons, primary/CTA backgrounds, active tab indicators, borders, and focus rings — these are legitimate brand touchpoints and are unaffected by this rule.
   - **For new Table/List components:** keep using standard Tailwind text classes for informational content (e.g. `font-mono text-blue-600 dark:text-blue-400` for a reference/ID column, per rule 16.1) exactly as before — no new class, wrapper, or component is required. The fix lives entirely in the branding layer, not in individual tables/lists.
   - **Admin app:** has no `BrandingContext.jsx` / organisation-branding system as of this writing — nothing to change there. If one is added later, apply this same constraint (no text-colour overrides) from day one.

73) **Back button on every secondary page (mandatory for NEW and AMENDED pages — Platform + Simulator + Admin).** Any page that is *not* a direct sidebar/top-nav menu destination — i.e. the user can only reach it by navigating from another in-app page (a drill-down, a "View"/"Open" link, a dashboard quick-link card, a report, a create/edit/detail page, a sub-page of a register) — must render a back control at the top of the page, above the page title.
   - **Pattern (use exactly this, don't invent variants):**
     ```jsx
     <button
       onClick={() => navigate(-1)}
       className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
     >
       <ArrowLeft className="h-4 w-4" />
       Back
     </button>
     ```
     `Back` alone is fine; a more specific label (`Back to Resources`, `Back to engagement planning`) is better when the page has one obvious parent.
   - **Always `navigate(-1)` (browser history), never a hardcoded destination path.** A hardcoded path (`navigate('/platform/resources')`, `navigate('/resources/cross-project')`, etc.) is exactly the bug class that kept resurfacing this session — missing app prefix, pointing at a route that no longer exists, or colliding with an unrelated route of the same name. `navigate(-1)` always returns the user to wherever they actually came from and can't go stale.
   - **Not required** on a page that *is* itself a direct sidebar/menu destination (e.g. the Dashboard, a register's main list page reached from the sidebar) — those already have the sidebar itself as the "way back." Also not required on confirmation/action modals and dialogs (out of scope — these aren't full pages, see rule 65's exclusion list).
   - **Platform–Simulator parity applies** (rule 34.1) — add the identical back button to both apps' copy of a secondary page in the same change. **Admin parity:** apply the same pattern in Admin secondary pages.
   - **Existing pages:** audited and fixed in the v1148 pass (see `projectplan/v1148_back_button_audit_plan.md` for the file list) — adopt opportunistically for any secondary page not yet covered, the next time it's touched, same cadence as rule 65.

74) **Register engine vs hand-built pages (mandatory for NEW record types and AMENDED record pages — Platform + Simulator, owner decision 2026-11-12).** Two ways exist to build a record page: the **Local Register engine** (`local_registers` / `local_register_fields` / `local_register_records`, fields in `field_values` JSONB, configured by SQL) and **hand-built pages** (own table, own React form/list/export). Keep both, each for its own job:
   - **Default to the register engine** for any new record type that is a form plus a list (industry packs, simple core lists, logs, trackers). Fields, tabs, statuses, tables (rule 67.1), calculated fields, documents/sign-off, templates, custom fields, exports and the Audit tab come from the engine, and Platform–Simulator parity is automatic.
   - **Build by hand only when** the record needs at least one of: a real workflow / approval lifecycle (rule 53), heavy relational or numeric logic (planning, cost, resources, earned value), a special visual (Gantt, heat map, matrix), SQL reporting across many records, or an integration. State which of these applies in the PRD.
   - **Do not migrate mature hand-built modules wholesale** (e.g. RAID, Planning, Change Control, Cost Management, Resources). **Thin hand-built forms** (a form and a list with no special logic) move to the engine **when next amended**, same adoption cadence as rules 65/73 — not as a batch retrofit.
   - **Converge, don't drift:** hand-built pages reuse the engine's shared pieces where they fit (field input, tabs, Audit tab, record export, a Custom Fields tab). Engine gaps that block a move (reporting views over `field_values`, stronger record links, indexes on often-queried fields) are fixed in the engine, not worked around per page.
   - First applied to: the Core PM fields audit (`SQL/v1433_core_pm_menu_audit_query.sql`), which triages each Core PM page as thin (move to the engine) or rich (keep hand-built, targeted field additions via PRD).

75) **Menus are added to the catalogue and placed — never added directly to a consolidated role menu (mandatory for every NEW or AMENDED menu item, core and industry alike — Platform + Simulator, owner decision 2026-11-13).** The sidebar is moving to **one consolidated menu per role** (`Documentation/Consolidated_Role_Menus_Proposal.md`): industry items sit inside the same sections as core items, with no separate "Core" or "Industry" blocks. That menu is **generated** from two data layers. It is never a hand-built tree:
   - **Catalogue (what exists):** `menu_items` (label, route, icon), `industry_pack_menu_items` (which industry the item belongs to; core items have no pack link) and `role_menu_items` (which roles may see it). The industry pack link is the only source of truth for an item's industry. Organisation industry availability, project-industry filtering, composite projects and per-project switch-off all depend on it.
   - **Placement (where it appears):** one placement row per role layout or profile, naming the consolidated section and sort order (proposal §2 sections, §3 core map, §4 industry map).
   - **Workflow for every new menu item:**
     1. **Check it is genuinely new** (taxonomy §16). If it is really a tab or filter of an existing core page or shared slot (e.g. a new test type → a Testing filter; a new readiness area → an Operational Readiness tab), add the tab, not a menu item.
     2. **Add it to the catalogue** in a versioned SQL file as usual: `menu_items`, plus `industry_pack_menu_items` for industry items, plus `role_menu_items` grants.
     3. **Place it** for each role layout that should see it: at least the Project Manager placement, plus team-scoped placements where teams work on it.
     4. **Respect the section limit** (about 12 pages per section). If the item would exceed it, that section's industry pages group under one tabbed page (proposal D14). Never add a 10th section or an industry-named section.
     5. **Document it in the same change:** the taxonomy (rule 70) and the placement tables in the proposal doc.
   - **The placement layer is live (v1341, SQL v1449–v1459, Admin v249).** Placements are rows in `public.menu_item_placements` (one per item × placement key: `pm`, `team`, `team_member`, `programme`, `portfolio`, `pmo_oversight`, governance profiles), sections in `public.menu_sections`, shared slots in `public.menu_slots`, and a safety-net `menu_items.default_section_code`. Seed them in the same versioned SQL as the catalogue rows (follow `SQL/v1450`), or set them in Admin › System › Menu Placements. A catalogue row that must not appear in today's (switch-off) sidebar is created with `is_visible = FALSE` and shows only where a placement puts it (e.g. `plat_pm_project_settings`). Before release, run `SQL/v1452_consolidated_menu_audit_query.sql` (no unplaced granted pages) and `node scripts/check-sim-placement-routes.mjs` on its result set E. The engine is `@nidus/config/consolidatedMenu.js`; see `Documentation/Consolidated_Role_Menus_Guide_v1341.md`.
   - **Forbidden:** creating a parallel "Industry" block or industry-named top-level section; re-parenting `menu_items` to fake a placement; hard-coding a consolidated tree or section list in React (rule 25.1); adding an industry item without its `industry_pack_menu_items` link.
   - **Platform–Simulator parity** (rule 34.1): place the Simulator equivalent in the same section. Admin's own menus are out of scope.

76) **Field-level contextual help (mandatory for every NEW user-facing field, and for every field you touch when amending a form or view page — all four systems: Platform + Simulator + Planner + Admin, v1345).** Users get little training, so each capture field (and the same field on its view page) must explain itself.
   - **All four systems, same change (owner decision 2026-11-21):** a field that exists in more than one system gets its help wired in every one of them in the same change — never Platform only.
     - **Platform** (`apps/platform`) and **Simulator** (`apps/simulator`, `sim-*` modules): wire both copies of a screen together. A Simulator copy of a Platform file uses `sim.<table>.<column>` keys aliased to the Platform row.
     - **Planner** (`apps/planner`): shared screens in `packages/planning` / `packages/ui` carry their help automatically (Planner reads `public.field_help` through `platformDb`; the `field_help*` tables are on the Planner table allow-list). Planner's own pages in `apps/planner/src` are wired like Platform pages with `public.*` keys.
     - **Admin** (`E:\project-nidus-admin`): the same contract with Admin's own copies, never a cross-repo import or a read of `public.field_help`. Help lives in `admin.field_help` (key `admin.<table>.<column>`), seeded from `E:\project-nidus-admin\SQL\`, shown through `@nidus-admin/ui`'s field-help label and scope. See Admin `CLAUDE.md` rule 23.
     - **Shared code** (`packages/ui`, `packages/shared`, `packages/planning`, `packages/modules/*`) counts for every app that renders it. Check each consumer (Platform, Simulator, Planner) has the help rows or aliases it needs.
   - **Use the shared control:** label the field with `FieldLabelWithHelp` (`@nidus/ui`, `helpKey` + `htmlFor`) inside a `FieldHelpScope` (`@nidus/shared/context/FieldHelpContext`) that lists the form's keys. No help row → plain label, no ⓘ (never ship placeholder help).
   - **Ship the help in the same change:** a seed row in `public.field_help` (key `public.<table>.<column>`; register fields `register:<register_key>:<field_key>`) with `purpose`, `examples`, `format_notes` when relevant, optional `learn_more_kind` + `learn_more_key` (a help article slug or documentation guide — never a free URL). Simulator fields use `sim.<table>.<column>` keys mapped through `public.field_help_aliases` to the Platform row.
   - **Do not write derivable rules as text:** required, max length, allowed values and min / max are read from the field at runtime. Formats use tokens (`{date_format}`, `{example_date}`, `{currency}`, `{decimals}`) filled from the regional settings (rule 68); mark amount fields `isAmount` (rule 36).
   - **User-created fields need help too (v1345 Amendment A):** every screen where users define a field (organisation / register custom fields, Regional & Format local fields, form template fields, and any new one) must use `FieldHelpInputs` (`@nidus/ui`) with purpose + example required, store it on the definition (`help_purpose`, `help_example`, `help_format`), and show it through `FieldLabelWithHelp`'s `help` prop. The database refuses users' new or edited definitions without it (SQL v1494 / v1496).
   - **Examples follow rule 77:** no real-looking names (role titles, "Example … Ltd"), globally familiar places.
   - **Record / people pickers never list their options in help:** pass `listOptions={false}` on the label of any field whose choices are other records or people (e.g. Reports To, owner, assignee), so live names are never copied into the popover.
   - **Plain text only:** line breaks and `- ` bullets; no HTML. Help text is database content (rule 25.1), never hard-coded in React.
   - **Exclusions:** chrome (Cancel / Close, tab and view toggles, export menus), `#` / pagination, Audit-only technical IDs, transient search / filter boxes, bulk-action confirmations, table column headers. Mark such a label `data-help="exempt"` so `check-field-help` does not count it — an exclusion is always explicit.
   - **Check:** `node scripts/check-field-help.mjs` (scans Platform, Simulator, Planner and every shared package including `packages/modules`; warns now; an adopted module must stay at 100% — `--module <name>`; enforcement for all gaps from v1345 phase 5). Do not grow `scripts/field-help-allowlist.json`. Admin has its own equivalent check in the Admin repo.
   - See `projectprd/v1345_field_level_contextual_help_PRD.md` / `projectplan/v1345_field_level_contextual_help_plan.md`.

77) **No real names, globally familiar examples (mandatory for all NEW and AMENDED example, sample and demo content — Platform + Simulator + Admin, owner decision 2026-11-20).** Applies to field help text, placeholders, hints, documentation and guides, export/template samples, and seed / sample / demo data.
   - **No real names:** never use anything that looks like a real person, real organisation or real brand. Use role titles ("Head of Finance", "Project Sponsor") and obviously fictional organisations ("Example Freight Ltd", "Example Roads Authority"). Avoid realistic full personal names and the names of real companies, government bodies or public figures. This avoids future claims or compensation over names used in the product.
   - **Globally familiar places:** use places users anywhere recognise at once (London, Cairo, Dubai, Singapore, New York) rather than locally specific towns, regions, languages or phone codes. Phone examples use reserved/fictional numbers with familiar codes (e.g. +44 20 7946 0xxx).
   - **Emails and web addresses** use the reserved `.example` domain (e.g. `head.of.finance@company.example`).
   - **Never show live record names as examples:** help for record / people pickers must not list their options (`listOptions={false}`, rule 76).
   - **Adopt when creating or next amending** that content; existing seed data is replaced opportunistically, not in one pass. **Admin parity:** apply the same rule to Admin content.

78) **No unreachable app code (mandatory for every change — Platform + Simulator + Planner, owner decision 2026-11-21, v1349).** Every source file under `apps/*/src` must be reachable from that app's entry point. v1349 removed ~2,400 files that were not: Platform pages copied into Simulator (and Simulator pages into Platform) "for parity" that no route renders, plus lazy page entries nothing renders.
   - **Before editing a file "for parity", check the other app actually renders it** (`node scripts/find-unreachable-app-files.mjs <app> --under <path>`). Rule 34.1 parity means the *live* page in each app — for Simulator usually the `Practice*` / `Sim*` page, not a same-named copy of the Platform file.
   - **Copy a file to the other app only when that app renders the copy** (route + lazy entry in the same change). Shared logic belongs in `packages/*` (rule 34.3), not in a second copy.
   - **A lazy page entry is added together with the route that renders it**, and removed when that route goes: Vite compiles every `lazy(() => import(…))` entry, rendered or not, so an unused entry keeps a dead page and everything it imports in the build.
   - **Delete, don't orphan:** when a page or component stops being used, delete it (and tests that only test it) in the same change.
   - **CI:** `.github/workflows/unreachable-code.yml` runs `find-unreachable-app-files.mjs <app> --fail` for Platform, Simulator and Planner and fails on any new unreachable file. `scripts/unreachable-allowlist.json` lists the known leftovers — do not add to it; remove an entry when its file is deleted.
   - Useful flags: `--list`, `--under <path>`, `--skip-dirty`, `--bundle` (what the bundler compiles), `--unused-lazy`. See `projectplan/v1349_dead_app_code_removal_plan.md` / `Documentation/Unreachable_App_Code_v1349_Guide.md`.

79) **Regional date input for every date and date-time field (mandatory for every NEW field, and for every date field you touch when amending a form — Platform + Simulator + Planner + Admin, owner decision 2026-11-22, v1351).** Browser date pickers (`<input type="date">`, `<input type="datetime-local">`) show dates in the computer's own language and region and ignore the organisation's Regional & Format Settings (rule 68), so the same date looked different on one screen.
   - **Use the shared control:** `RegionalDateInput` from `@nidus/ui` (Platform, Simulator, Planner, shared packages) — add `withTime` for a date and time. Admin uses `AdminDateInput` from `@nidus-admin/ui` (fixed D MMM YYYY / 24-hour; Admin rule 24). Never add a new `type="date"` or `type="datetime-local"` input.
   - **What it does:** shows the value in the organisation's date format (project override in project scope) and, with `withTime`, its time format and time zone; people type the date or pick it from a calendar that starts the week on the organisation's First day of week.
   - **Same value as before:** `YYYY-MM-DD` for a date, the existing ISO value for a date and time — no service, SQL or export change. Pass the same props the native input had (`value`, `onChange`, `required`, `min`, `max`, `disabled`, `id`, `aria-*`); label it with `FieldLabelWithHelp` (rule 76) as usual.
   - **Register engine fields** of type `date` / `datetime` get it through `RegisterFieldInput` — nothing to add per register.
   - **Out of scope:** read-only date display (use `formatRegionalDate` / `formatRegionalDateTime`), month / week pickers, time-only inputs.
   - **Check:** `node scripts/check-native-date-inputs.mjs` (CI `native-date-inputs.yml`) fails on any browser date picker in Platform, Simulator, Planner or `packages/`. `scripts/native-date-input-allowlist.json` lists files still to convert — do not add to it; remove an entry when its file is converted. Codemod for a stray picker: `node scripts/replace-native-date-inputs.mjs --write <file>`. See `Documentation/Regional_Date_Input_v1351_Guide.md`, `projectprd/v1351_regional_date_input_PRD.md` / `projectplan/v1351_regional_date_input_plan.md`.

80) **Background jobs go through the job catalogue and the single tick (mandatory for every NEW feature that needs background work, and when amending an existing scheduled job — Platform + Simulator + Planner + Admin, owner decision 2026-11-22, v1352 D9).** Scheduled, queued or retried work is never given its own pg_cron entry, edge-function schedule or browser poll.
   - **Register the job in the same change** as the feature, in its versioned SQL, with `public.background_job_register(p_code => '<area>.<job>', p_name, p_kind => 'sql' | 'handler', …)`: a `sql` job names a database function (no arguments, or one `jsonb` context argument); a `handler` job has a file `supabase/functions/background-job-worker/handlers/<code>.js` exporting `handle(payload, ctx)` and an entry in `handlers/index.js`.
   - **Schedules are data:** cron text plus `time_basis` `utc` (archive, purge, clean-up, billing checks) or `organisation` (people-facing reminders, reports, digests — rule 68 time zones). Retry policy, back-off, batch size and per-organisation cap are catalogue columns, not code.
   - **Queue from triggers / RPCs** with `public.enqueue_background_job(code, payload, run_after, dedupe_key, organisation_id)` (no client grant; call it from a `SECURITY DEFINER` function). Use a `dedupe_key` so a repeat is ignored.
   - **Idempotent jobs:** running a job twice for the same period must not repeat its effect (period keys, "already sent" markers).
   - **Handlers stay host-neutral:** only `background-job-worker/adapter.ts` imports `@supabase/supabase-js` or reads secrets; handlers use `ctx`.
   - **Never** call `cron.schedule` (the only pg_cron entry is `nidus_background_tick`, SQL v1560), never schedule from the browser.
   - **Platform–Simulator parity** (rule 34.1, PRD D8): a people-facing job covers `public` and `sim`.
   - **Check:** `node scripts/check-background-jobs.mjs` (CI `background-jobs.yml`) fails on any `cron.schedule` in SQL from v1559 on other than the tick, and on a handler job without a handler file. Admin: `E:\project-nidus-admin\CLAUDE.md` rule 25. See `Documentation/Background_Jobs_v1352_Guide.md`, `projectprd/v1352_background_jobs_PRD.md` / `projectplan/v1352_background_jobs_plan.md`.

81) **Tenant isolation in every RLS rule (mandatory for every NEW table, rule and view, and when amending one — Platform + Simulator + Planner, owner decisions 2026-11-30, v1362).** An organisation sees and changes only its own rows. The v1360 gate found that anyone who signed up could read every organisation's risks, issues, mandates, invitations and more.
   - **Never check a role "held anywhere".** `is_pmo_admin_user()`, `is_user_pmo_admin(…)`, `user_has_pmo_role(…)`, `user_has_pm_role(…)` and inline `user_roles … role_name = 'pmo_admin'` lookups are true for an admin of ANY organisation. Use the organisation-scoped set helpers instead, as `col IN (SELECT helper())` (computed once per query, fast): `public.auth_user_accessible_project_ids()` (anyone on the project or a PMO admin of its organisation), `public.auth_user_account_ids()` (organisations the reader belongs to), `public.auth_user_pmo_admin_project_ids()` / `public.auth_user_pmo_admin_account_ids()` (admin-only actions), `public.auth_user_colleague_ids()` (people in the reader's organisations), `sim.auth_user_visible_practice_project_ids()` / `sim.auth_pmo_admin_practice_project_ids()` (Simulator).
   - **Every rule asks who the reader is.** No `USING (true)`, `USING (is_deleted = false)` or "is signed in" alone on a table holding an organisation's rows. Child tables scope through their parent (`EXISTS (SELECT 1 FROM parent x WHERE x.id = child.parent_id AND x.project_id IN (SELECT public.auth_user_accessible_project_ids()))`). System rows (no organisation) may be shared for reading; only the Admin app changes them. A genuine shared lookup is marked `-- tenant-rls: allow <reason>` on the line before its CREATE POLICY.
   - **Every new public / sim table has row-level security switched on** in the same file, and its rules; a table nobody but the server uses gets no client grants. **Every new view** is `WITH (security_invoker = true)`.
   - **Do not call per-row SECURITY DEFINER helpers in rules** (`auth_user_can_access_project(project_id)` etc.); they are never inlined and slow every list across projects. Use the set helpers above.
   - **Check:** `node scripts/check-tenant-rls.mjs` (CI `tenant-rls.yml`) fails on new SQL (v1654 on) that breaks these; `node e2e/tools/tenant-probe.mjs` signs in as a user of another organisation and must read 0 rows of every listed table. See `Documentation/Tenant_Isolation_RLS_v1362_Guide.md`, `projectprd/v1362_tenant_isolation_rls_remediation_PRD.md` / `projectplan/v1362_tenant_isolation_rls_remediation_plan.md`.


## Simulator Module Architecture Rules

The platform contains ONE unified application with TWO major domains that must be kept strictly separate. **The folder paths below reflect the current active phase — see the Architecture Roadmap section for how these paths evolve.**

### Domain Separation
1. **Platform (Project Management Application)**
   - Real projects, tasks, and schedules
   - Uses **Supabase `public` schema**
   - Uses **`platformDb` client** (legacy: `appDb` for backward compatibility)
   - UI routes start with: `/app/...`
   - **Monolith/Option B:** Components in `src/components/app/` · Modules in `src/modules/platform/`
   - **Option A+:** Components in `apps/platform/src/components/` · Modules in `apps/platform/src/modules/`

2. **Simulator (Project Management Simulator)**
   - Simulation scenarios, runs, and AI events
   - Uses **Supabase `sim` schema**
   - Uses **`simDb` client**
   - UI routes start with: `/simulator/...`
   - **Monolith/Option B:** Components in `src/components/sim/` · Modules in `src/modules/sim/`
   - **Option A+:** Components in `apps/simulator/src/components/` · Modules in `apps/simulator/src/modules/`

### Critical Rules for Simulator Development
- **NEVER mix Platform and Simulator components, modules, or database calls**
- **NEVER write simulation data to `public` schema**
- **NEVER write real project data to `sim` schema**
- Always use `simDb` for simulation operations
- Always use `platformDb` for real project operations
- Always place simulation logic in `modules/sim`
- Always generate RLS-enabled SQL for new sim tables

### Folder Structure by Phase

**Phase: Monolith / Option B (current — pre v730)**
```
src/
  routes/
    lazyImports.js          # All lazy page imports
    platformRoutes.jsx      # Platform-only routes  [Option B: extracted here]
    simulatorRoutes.jsx     # Simulator-only routes [Option B: extracted here]
    authRoutes.jsx          # Auth/onboarding routes
    publicRoutes.jsx        # Public/homepage routes
  pages/
    platform-app/           # Platform pages
    app/                    # Platform app pages
    simulator/              # Simulator pages
    sim/                    # Simulator pages
  components/
    ui/                     # Shared UI components
    app/                    # Platform-specific components
    sim/                    # Simulator-specific components
  modules/
    platform/               # Platform logic (public schema)
    sim/                    # Simulator logic (sim schema)
  services/
    supabase/
      supabaseClient.js     # Exports platformDb and simDb
    sim/                    # Simulator-specific services
```

**Phase: Option A — Turborepo Monorepo (v730+)**
```
apps/
  platform/                 # Deployable: platform.nidus.com
    src/
      App.jsx               # Platform router only
      moduleConfig.js       # Remote module URL registry [v731]
      pages/                # Platform-only pages
      components/           # Platform-only components
      modules/              # Platform-only modules
      routes/
        platformRoutes.jsx
      services/             # Platform-only services
  simulator/                # Deployable: simulator.nidus.com
    src/
      App.jsx               # Simulator router only
      moduleConfig.js       # Remote module URL registry [v731]
      pages/                # Simulator-only pages
      components/           # Simulator-only components
      modules/              # Simulator-only modules
      routes/
        simulatorRoutes.jsx
      services/             # Simulator-only services
packages/
  supabase/                 # @nidus/supabase — platformDb + simDb clients
  ui/                       # @nidus/ui — shared UI components
  shared/                   # @nidus/shared — utils, hooks, contexts, constants
  config/                   # @nidus/config — menu registries
  modules/                  # Domain modules [v731 Module Federation]
    _template/              # Scaffold template for new modules
    planning-hub/           # @nidus/planning-hub
    risk-module/            # @nidus/risk-module
    quality-module/         # @nidus/quality-module
    financial-module/       # @nidus/financial-module
    change-module/          # @nidus/change-module
    stakeholder-module/     # @nidus/stakeholder-module
    delays-module/          # @nidus/delays-module
    stage-gates-module/     # @nidus/stage-gates-module
    pmo-module/             # @nidus/pmo-module
    portfolio-module/       # @nidus/portfolio-module
    programme-module/       # @nidus/programme-module
    sim-planning-module/    # @nidus/sim-planning-module
    sim-risk-module/        # @nidus/sim-risk-module
    sim-pmo-module/         # @nidus/sim-pmo-module
    sim-scenarios-module/   # @nidus/sim-scenarios-module
    ... (all domain modules follow this pattern)
```

### Supabase Client Configuration
```typescript
// platformDb — public schema (Platform)
export const platformDb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  db: { schema: 'public' },
});

// Legacy export for backward compatibility
export const appDb = platformDb;

// simDb — sim schema (Simulator)
export const simDb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  db: { schema: 'sim' },
});
```

### Simulator Database Tables (sim schema)
All simulation tables MUST live inside the `sim` schema:
- `sim.scenarios` - Pre-built and custom scenarios
- `sim.simulation_runs` - User simulation sessions
- `sim.module_scores` - Scoring per module
- `sim.user_progress` - Learning progress tracking
- `sim.ai_events` - Dynamic AI-generated events
- `sim.certificates` - Completion certificates
- `sim.leaderboards` - User rankings

### Simulator Routing Conventions
```
/simulator                    # Simulator dashboard
/simulator/scenarios          # Scenario library
/simulator/runs               # Active/completed runs
/simulator/modules            # Module-specific simulations
/simulator/custom-scenarios   # User-uploaded scenarios
/simulator/certificates       # User certificates
/simulator/leaderboard        # Rankings
```

### Monetization Integration
The SIM module integrates with existing PM monetization and must support:
- Free Tier (limited access)
- Premium subscriptions (monthly/yearly)
- Lifetime Access (one-time payment)
- Scenario Packs (industry-specific)
- Certificate sales
- Corporate licensing

## Architecture Roadmap & Active Phase

The codebase is migrating from a monolith to a modular architecture in three sequential phases. **Always check which phase is currently active before creating new files, imports, or build commands.** Each phase's plan file is in `projectplan/`.

### Phase Status

| Phase | Plan | Status | Description |
|-------|------|--------|-------------|
| **Monolith** | (pre-v729) | ✔ Complete | Single `src/`, single build, single deploy |
| **Option B** | v729 | ✔ Complete | Multi-entry Vite + CI/CD pipelines. Zero file moves. |
| **Option A** | v730 | ✔ Complete | Turborepo monorepo. `apps/` + `packages/`. Independent builds. |
| **Module Federation** | v731 | ✅ Active | `packages/modules/*` federation remotes; independent module CI/CD |
| **Admin System** | v735 | ✅ Active | Separate admin app at `E:\project-nidus-admin` |

> **Update this table** when a phase completes — change ⏳ Pending to ✅ Active or ✔ Complete.
> **Current active phase is Module Federation (v731).** All new file placement, imports, and build commands must follow v731 conventions.

### What Each Phase Unlocks

- **Option B (v729):** `npm run build:platform` and `npm run build:simulator` build independently. CI/CD deploys Platform without touching Simulator and vice versa.
- **Option A (v730):** `pnpm turbo build --filter=@nidus/platform-app` builds Platform only. All shared code lives in `packages/*` and is imported via `@nidus/*` package names. No relative imports across app boundaries.
- **Module Federation (v731):** `pnpm turbo build --filter=@nidus/planning-hub` deploys only the Planning Hub module. Shell picks up the new version at runtime — no shell redeploy needed. Roll back any module in under 60 seconds by updating its CDN URL.

### Rules That Change Per Phase

| Rule | v731 (Active — Monorepo) | Admin (v735 — Separate) |
|------|--------------------------|-------------------------|
| New Platform page | `packages/modules/<name>/src/pages/` | N/A |
| New Simulator page | `packages/modules/sim-<name>/src/pages/` | N/A |
| New Admin page | N/A | `src/pages/` in Admin codebase |
| Lazy imports | `lazy(() => import('module_name/routes'))` | Standard `React.lazy()` |
| Shared code location | `packages/shared/`, `packages/ui/` | Local `src/components/ui/`, `src/utils/` (replicate from packages) |
| Import style | `@nidus/shared`, `@nidus/ui` | Local relative imports (future: `@nidus/*` via npm) |
| Build command | `pnpm turbo build --filter=@nidus/<module>` | `npm run build` in Admin project |
| Dev server | `pnpm run dev` → ports 5173, 5174 | `npm run dev` → port 5175 |
| DB schema | `public` (Platform), `sim` (Simulator) | `admin` |

## Database Table Registration Rule
Whenever a new database table is created in the system, you MUST register it in the database_tables table for the ID Generation Rules system:

1. Add an entry to the `database_tables` table with:
   - table_name: The actual table name (must be unique)
   - table_description: A clear, human-readable description of what the table stores
   - is_system_table: TRUE if it's a system/audit table, FALSE for application tables
   - is_active: TRUE by default

2. SQL Template for new table registration (add at the end of your table creation SQL file):
```sql
-- Register new table in database_tables registry
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('your_new_table_name', 'Clear description of what this table stores', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();
```

3. Always include this INSERT statement at the end of any SQL file that creates new tables.

4. Examples:
   - Application table: `('customer_orders', 'Customer purchase orders and transaction history', false, true)`
   - System table: `('audit_trail', 'System-wide audit log for all table changes', true, true)`

5. **Admin `id_generation_rules` (mandatory when the table has a human-readable reference column — rule 16.2):**
   - Check whether `admin.id_generation_rules` already has an active rule for the qualified target table (`public.<table>` and/or `sim.<table>`).
   - If **missing**, create a versioned seed in **`E:\project-nidus-admin\SQL\`** (not the monorepo) that inserts the rule — mirror `v156_id_generation_sequential_entity_rules_seed.sql` (abbreviation ≤ 4 chars where sequential family expects it, description, `include_date` / `date_format`, `scope_column`, `num_digits`, `separator`, `generation_mode`).
   - In the monorepo migration, attach `trg_apply_admin_display_id` (or `sim.trg_apply_admin_display_id`) on the reference column; seed/demo inserts must leave that column blank so Admin assigns the ID.
   - Checklist for a new identifiable table: (a) table DDL + RLS, (b) `database_tables` registry row, (c) Admin `id_generation_rules` seed if absent, (d) display-ID trigger wiring, (e) companion demo seed with blank references (rule 18.2), (f) URLs/toasts use display ID (rule 16.1).
6. **Project Planner database wall (v1239, mandatory for every new `public` table):** after creating the table, re-run `SQL/v1251_planner_table_wall.sql` so the new table is walled for Planner-edition sessions (fail-closed). If a Planner screen should use it, run `node scripts/generate-planner-table-allowlist.mjs --write` first (CI's `app-planner.yml` fails while the allow-list is stale). Enable RLS on the table — the wall cannot cover a table without RLS.

- The **Admin application** is a separate codebase at `E:\project-nidus-admin` (see v735 plan). It is NOT part of the monorepo at `E:\project-nidus`. It connects to the same Supabase instance but uses the `admin` schema. See rules 34.2–34.6 for three-app parity and cross-codebase change protocol.

## Registration Flow Revamp Conventions

### Organisation-First Registration
31. **Organisation Creation is Mandatory**: All users must create an organisation before accessing the platform. This is enforced at the database level (one email = one organisation).
32. **Organisation Verification Required**: Organisations must be verified via email before users can create projects. The verification link expires in 24 hours.
33. **Protected Routes Check**: All protected routes for Platform (`requiredPlatform === 'platform'`) must check for organisation existence and verification. Users without organisations are redirected to `/onboarding/organisation-setup`. Users with unverified organisations are redirected to `/onboarding/organisation-verification-notice`.
34. **Trial Eligibility**: Each organisation can only create ONE free trial project. This is enforced by the `check_trial_eligibility` database function. Subsequent projects must be paid subscriptions.
35a. **Project Planner exception (v1239 D4).** For **Project Planner edition** accounts only (`accounts.product_edition = 'planner'`), conventions 31–35 work differently: sign-up asks for email + name, the system creates a renameable organisation server-side (`planner_create_account`, SQL v1247) after the user confirms their email, and the trial is **account-level** (14 days, from `planner_plan_limits`, read-only afterwards), not per project. Invited planner users never get their own workspace. Platform-edition accounts keep conventions 31–35 unchanged. See `projectplan/v1239_dual_mode_planning_product_plan.md`.

### Trial Management
35. **Trial Duration**: Free trials last 14 days from project creation date. This is tracked in the `trial_project_tracking` table.
36. **Trial Limitations**: Trial projects have a 5-member limit and access to basic features only. Advanced features are locked.
37. **Trial Expiry**: Expired trials are automatically locked (read-only). Users can upgrade at any time to unlock. All trial data is preserved during upgrade.
38. **Trial Automation**: The system runs daily cron jobs to check for expiring trials, send reminders (3 days, 1 day), and lock expired projects.

### Payment Integration (Paynow)
39. **Payment Gateway**: The system uses Paynow (not Stripe) for all payment processing. All payment-related code should reference Paynow.
40. **Payment Flow**: Payment initiation → Paynow redirect → Payment verification → Subscription creation → Project unlock.
41. **Webhook Processing**: Paynow webhooks are handled by Supabase Edge Functions. All webhooks must verify hash before processing.
42. **Payment Transactions**: All payments are logged in the `payment_transactions` table for audit and tracking.

### Service Conventions
43. **Organisation Service**: Use `organisationService.js` for all organisation-related operations (create, verify, get, check eligibility).
44. **Trial Service**: Use `trialService.js` for all trial-related operations (create trial project, get status, upgrade, lock expired).
45. **Subscription Plan Service**: Use `subscriptionPlanService.js` for plan retrieval and pricing calculations.
46. **Database Functions**: Use database functions for complex operations (e.g., `check_trial_eligibility`, `get_expiring_trials`) to ensure consistency and performance.

### Testing Conventions
47. **Unit Tests**: All new services must have unit tests in `src/services/__tests__/`.
48. **Integration Tests**: Integration tests for complete flows should be in `src/test/integration/`.
49. **Test Structure**: Use Vitest with React Testing Library. Mock Supabase client in test setup.
50. **Test Coverage**: Target 70%+ overall coverage, 100% for critical paths (registration, payment, trial expiry).

### Documentation Conventions
51. **User Guides**: All user-facing documentation goes in `Documentation/` folder (e.g., `Registration_Flow_User_Guide.md`).
52. **API Documentation**: Document all API endpoints, Edge Functions, and database functions.
53. **Setup Guides**: Create setup guides for external services (Paynow, email service, cron jobs).
54. **Deployment Documentation**: Always include deployment checklists and rollback procedures.