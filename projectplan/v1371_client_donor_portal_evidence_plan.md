# v1371 — Client and donor portal with evidence (module 6, `portal_evidence`) — Implementation plan

**PRD:** `projectprd/v1371_client_donor_portal_evidence_PRD.md` (decisions P1–P15) · **Programme:** v1363, module 6
Status: **Approved 2026-12-31 (incl. §4 placement and §5 exemptions). Build complete 2026-12-31; SQL run, deployed, tenant probe clean, PE-01 passed in three browsers 2026-12-31 (v1734 menu path to run).**

---

## 1. Approach

- **Finish the v963 portal, don't replace it (P1).** The tables `client_portal_configs`, `client_portal_sections`, `client_portal_guests` and `client_portal_sessions` (public, SQL v644; sim mirrors keyed on `practice_project_id`, v963h) and the set-up pages in `apps/*/src/modules/pmis-gaps/pages/ClientPortal*.jsx` are kept and extended. Both apps render these pages today (routes `pm/settings/client-portal…` and `pmo/admin/client-portals…`). The PM's work on evidence, sign-off, reports, shared items and activity goes on **new tabs of the portal detail page**, built once in `packages/ui/src/portalEvidence/` and used by both apps. There are no extra menu items for these tabs.
- **Which milestones (fact checked 2026-12-31).** Both apps' Milestones register uses `public.milestones` / `sim.milestones` (statuses `planned`, `at_risk`, `achieved`, `missed`, `slipped`, plus `actual_date`), not `project_milestones` (that one is the Gantt's). **"Completed" = status `achieved`** (P5). Reject sets the status back to `planned` and clears `actual_date`. The PRD §g fact is corrected to match.
- **Guests never use Supabase sign-in (P2).** The guest page calls a small set of `public.portal_guest_*` SECURITY DEFINER functions granted to `anon`. Each call carries either the invite token (from the link) or a visit token (after the code), and the function checks it first. Tokens and codes are stored hashed, and guests get no table grants (rule 81).
  - **Invite:** the server creates the token (`gen_random_bytes`) and emails the link `/portal/<slug>?invite=<token>`. The token is never returned to the browser. The v963 client-side token code in `clientPortalService.js` is removed.
  - **Code:** `portal_guest_start(slug, invite)` checks that the invite is active and not expired, then emails a 6-digit code (10 minutes, 5 tries, at most 5 codes per hour per guest) through the existing `public.queue_email` outbox (rule 80; no new handler). `portal_guest_verify` returns a visit token valid for 8 hours. Revoking a guest or reaching the expiry ends every open visit.
- **One implementation per team function with a schema argument** (`public` / `sim`), as in modules 1–5. Every function checks `module_available('portal_evidence', app)` and the caller's role (P10). PM and PMO admin of the project's organisation use `auth_user_pmo_admin_project_ids()`, plus the project manager. Any member uses `auth_user_accessible_project_ids()`.
- **Files (P6).** Uploads go to a new private bucket `portal-evidence` (path `<schema>/<project_id>/<item_id>/<file>`). Storage policies allow project members to upload and read their project's files through the set helpers. Picked files (field-capture photos, register record attachments) are referenced by bucket and path and are not copied. Guests get files through a new Edge Function `portal-file` (no JWT check). It checks the visit token with a `portal_guest_file_location` function (service role only), creates a 5-minute signed link and logs the activity. The team's own "open file" uses the same function with their JWT.
- **Sign-off (P4, P5).** `portal_send_for_signoff(milestone)` refuses unless the milestone is `achieved` and has published evidence. It creates a `portal_signoffs` row (waiting) and emails every active guest. The first guest decision wins: accept or reject, comment required. The decision stores a snapshot of the evidence items and file names shown (P4). Reject reopens the milestone. The PM is told in-app (notification) and by email. Later guests see the decision and cannot decide again (PRD story 21).
- **Sections from data (rule 25.1).** The hard-coded `DEFAULT_SECTIONS` list in `ClientPortalDetailPage.jsx` (both apps) moves to a seeded catalogue table: overview, milestones, evidence, invoices, risks_issues, reports. The wording per audience (Client / Donor, P7) lives in that table too.
- **Reports (P7).** The PM publishes either a highlight report or a PDF file:
  - **Highlight report:** a snapshot of its fields as JSON at publish time. The guest page shows it and offers a PDF made in the browser with the shared record-export engine (rule 38.1).
  - **PDF file:** uploaded to `portal-evidence`. This is how module 7 will publish donor packs.
  - Guests are emailed on each publish (P9).
- **Overview (PRD story 22).** Project name, stage, dates, the latest `project_status_updates` row (module 5) and milestone progress.
- **Invoices.** `client_invoices` for the project: reference, dates, currency amounts and paid status. The PDF uses the existing invoice document if the project has one, otherwise the table only.
- **Shared risks / issues (P3).** A `portal_shared_items` row (item, client summary) chosen from the portal's Risks & issues tab. The risk and issue pages themselves are not changed.
- **Guest page (P12).** `packages/ui/src/portalEvidence/GuestPortalPage.jsx`, mounted on the public route `/portal/:slug` in `apps/platform/src/routes/publicRoutes.jsx`, outside the app shell.
  - A `portal_guest_branding(slug)` function returns only the logo and colours from `organisation_branding`.
  - Brand colours go on the header and buttons only, never on text (rule 72).
  - It is phone-first and supports light and dark mode. The footer reads "powered by Nidus" and shows the PM's name and email (P14).
- **Guest picker (P15).** Stakeholders of the project plus the client's contacts (`client_contacts` of the project's client), or name and email typed in. A warning appears when the email matches a user of the organisation.
- **Limits (P8).** A `portal_settings` table: a system row (Admin) and an optional organisation row (PMO admin) with invite days (default 90, maximum 365), code minutes and tries, visit hours, maximum active guests and reminder working days (5). The server enforces every limit.
- **Jobs (rule 80).**
  - `portal.remind`: sql, daily, organisation time. One reminder per waiting sign-off after N working days, with a marker in `background_job_markers`, using the shared working-day function from module 5.
  - `portal.activity_cleanup`: sql, daily, UTC. Deletes activity older than 12 months; sign-offs are untouched (P13).
  - Emails go through `queue_email`.
- **Simulator (P11).** The same team functions on `sim`; nothing emails.
  - "View as client" opens the guest page in the app through `sim.portal_preview(portal_id)`, which uses the learner's own sign-in and returns the same data shape as the guest view.
  - Sending a milestone is decided at once by the practice client: accept when the milestone is `achieved` and has published evidence, otherwise reject with the reason.
  - Two new `sim.npc_characters` rows act as the practice client and donor, named by role title only (rule 77).
  - Simulator has no codes, visits or activity tables.

## 2. Data model

**Changed tables**

| Table | Schema | Change |
|---|---|---|
| `client_portal_configs` | public + sim | `audience` (`client` \| `donor`, default client) |
| `client_portal_guests` | public + sim | `status` (active / revoked), `revoked_at`, `revoked_by`, `stakeholder_id` / `contact_id` (nullable source), `last_visit_at`; `access_token_hash` kept as the invite token hash |
| `client_portal_sessions` | public | `visit_token_hash`, `expires_at`, `ended_at` reason (revoked / expired / signed out) |

**New tables**

| Table | Schema | Purpose |
|---|---|---|
| `portal_section_catalogue` | public | Section keys, labels and Donor labels, sort order (seeded; read by both apps; system data) |
| `portal_settings` | public | System row (`account_id IS NULL`, Admin) + organisation rows: invite days, max invite days, code minutes, code tries, visit hours, max guests, reminder working days |
| `portal_guest_codes` | public | Hashed 6-digit codes, expiry, tries; server only |
| `portal_evidence_items` | public + sim | `evidence_reference` (Admin ID generation), portal, milestone, title, note, status draft / published, published_by / at, audit columns, soft delete |
| `portal_evidence_files` | public + sim | Item, source (`upload` \| `field_capture` \| `register_attachment`), source id, bucket, path, file name, mime, size |
| `portal_signoffs` | public + sim | `signoff_reference` (Admin ID generation), portal, milestone, sent_by / at, status waiting / accepted / rejected, decided guest id + name + email, decided_at, comment, `evidence_snapshot` JSONB |
| `portal_shared_items` | public + sim | Portal, item type (risk / issue), item id, client summary, shared_by / at |
| `portal_reports` | public + sim | Portal, kind (`highlight` \| `file`), source id, title, snapshot JSONB or bucket / path, published_by / at, unpublished_at |
| `portal_activity` | public | Guest, kind (sign_in / file / report / decision), item, at; server only |

All tables have RLS switched on with the rule 81 set helpers. Guests read only through functions; server-only tables have no client grants. Each table gets a `database_tables` row, and the Planner wall is re-run. Display-ID triggers go on the two reference columns, with Admin rules (codes checked free in Slice 8; proposed **PEV** / **SPEV** and **PSO** / **SPSO**).

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: a guest signs in and sees the Overview (Platform)
- [x] SQL test first: invite → start → wrong code ×5 refused → new code → verify → visit token reads the Overview; revoke ends the visit; another portal's slug refused; module off refused.
- [x] SQL: column changes, `portal_section_catalogue`, `portal_settings`, `portal_guest_codes`, RLS, registry rows.
- [x] Functions: `portal_invite_guest` (server token + invite email), `portal_revoke_guest`, `portal_guest_branding`, `portal_guest_start`, `portal_guest_verify`, `portal_guest_view` (Overview only at first), `portal_guest_sign_out`.
- [x] Shared service `packages/shared/src/portalEvidence/portalService.js` (team, through `useAppConfig().db`) and `guestPortalService.js` (anon client, visit token in `sessionStorage`).
- [x] UI: `GuestPortalPage` (code step, Overview), route `/portal/:slug` in Platform `publicRoutes.jsx`.
- [x] The guests page of both apps calls `portal_invite_guest` / `portal_revoke_guest` (the client-side token code is removed).
- [x] The three existing Platform menu items get `module_code = 'portal_evidence'`. Set-up pages check `module_available` (step 0 hook).

### Slice 2 — Milestones, invoices, shared risks / issues (P3)
- [x] SQL test: only switched-on sections are returned; only shared risks / issues, with the client summary and no other columns; invoices for this project only.
- [x] `portal_shared_items` (public + sim); functions `portal_share_item` / `portal_unshare_item`; `portal_guest_view` extended.
- [x] Portal detail page: sections read from the catalogue (rule 25.1, both apps); new **Risks & issues** tab (pick from the register, write the summary).
- [x] Guest page: Milestones, Invoices, Risks & issues sections.

### Slice 3 — Evidence (P6, P10)
- [x] SQL test: a member creates a draft; a member cannot publish; the PM publishes; guests see published items only; unpublish hides an item; a picked file from another project is refused.
- [x] Evidence tables (public + sim), bucket `portal-evidence` and its policies, display-ID trigger.
- [x] Functions `portal_evidence_save` / `publish` / `unpublish` / `delete`, `portal_pickable_files(project)` (field-capture photos and register attachments of that project), `portal_guest_file_location`.
- [x] Edge Function `supabase/functions/portal-file/` (visit token or JWT → signed link, 5 minutes; activity logged for guests). Unit tests.
- [x] UI: **Evidence** tab (Table-List default, `#`, search, sort, exports), routed evidence item page `…/client-portal/:id/evidence/new|:ref|:ref/edit` (upload + picker, audit tab, field help, unsaved-changes guard, success modal, hold / draft = the item's draft status). Guest page: Evidence section grouped by milestone.

### Slice 4 — Sign-off (P4, P5, P9)
- [x] SQL test: sending a milestone that is not `achieved` is refused; sending without published evidence is refused; the first decision wins; a comment is required; accept stamps; reject reopens (`planned`, `actual_date` cleared) and the reasons show; the snapshot is kept; the PM is notified.
- [x] `portal_signoffs` (public + sim), display-ID trigger; functions `portal_send_for_signoff`, `portal_withdraw_signoff`, `portal_guest_decide`, `portal_signoffs_for_milestone`.
- [x] Emails: request to every active guest; outcome to the PM (+ in-app notification).
- [x] UI: **Sign-off** tab (send / withdraw, history). Guest page: sign-off panel (comment required, Accept / Reject, confirm dialog).
- [x] Milestone detail page of both apps: a read-only badge, "Client accepted" / "Client rejected" (Donor wording on donor portals), with who and when.

### Slice 5 — Reports and audience (P7, P9)
- [x] SQL test: publish a highlight report (snapshot) and a PDF file; unpublish; guests are emailed once per publish; Donor wording comes from the catalogue.
- [x] `portal_reports` (public + sim); functions `portal_publish_report` / `portal_unpublish_report`.
- [x] UI: **Reports** tab; audience field on the portal form (both apps). Guest page: Reports section; the highlight report rendered with the shared export (PDF download).

### Slice 6 — Guests, limits, activity, reminders (P8, P9, P13, P15)
- [x] SQL test: maximum active guests enforced; invite days within bounds; renew; the organisation row overrides the system row; staff-email warning flag; reminder once after N working days; clean-up removes activity older than 12 months but keeps sign-offs.
- [x] `portal_activity`; functions `portal_guest_candidates(project)` (stakeholders + client contacts), `portal_renew_guest`, `portal_settings_get` / `set` (PMO admin, bounds from the system row), `portal_activity_list`; `run_portal_reminders` and `run_portal_activity_cleanup` registered as `portal.remind` / `portal.activity_cleanup`.
- [x] UI: guests page amended in both apps (picker, staff warning, expiry date with `RegionalDateInput`, renew, revoke, limit message). New **Activity** tab. PMO portal settings page `pmo/admin/client-portals/settings` (linked from the PMO portals list).

### Slice 7 — Simulator (P11)
- [x] SQL test: a sim send is decided at once by the practice client (accept when achieved + evidence, else reject with the reason); reject reopens `sim.milestones`; `sim.portal_preview` returns only the learner's practice project; nothing is queued for email.
- [x] Sim functions, two `sim.npc_characters` rows (practice client / donor; role titles only, rule 77), practice wording.
- [x] UI: "View as client" button on the portal detail page (Simulator), opening `GuestPortalPage` in preview mode inside the app shell. The Simulator gets a Client Portal menu item (it has routes today but no menu item).

### Slice 8 — Admin (P8)
- [x] Admin SQL: permissions `system.portal_evidence.view` / `.edit`; `admin_portal_defaults` / `admin_portal_set_defaults` (reason required, audited); ID generation rules (codes checked free first); nav item System › Portal Defaults; field help.
- [x] Admin page `modules/system/src/pages/PortalDefaultsPage.jsx` (Defaults + Audit details tabs), service + validators + unit tests.
- [x] CLAUDE.md narrow-exception entry in both repos.

### Slice 9 — Tests, documentation, placement, review
- [x] SQL test file (rolled back) covering Slices 1–7.
- [x] Tenant probe: all new tables (public + sim); `check-tenant-rls`, `check-background-jobs`, `check-field-help --module portalEvidence`, `check-native-date-inputs`, `check-shared-drift`, unreachable check.
- [x] Gate `e2e/scenarios/PE-01-client-donor-portal.spec.js` in `scenarios-chromium`, `-firefox` and `-edge` on production builds (PRD §e). The guest's code is read with the service role, and the guest uses a separate window (lessons from MA-01).
- [x] Field help rows (public + sim aliases, Admin), menus + placements + taxonomy + placement doc (rules 70, 75), guide `Documentation/Client_Donor_Portal_Guide_v1371.md`, review section (§7).

## 4. Menus and placement (proposed — for owner approval)

| Item | App | Placement |
|---|---|---|
| Client Portal (`pm_client_portal`, existing) | Platform | Unchanged place; now gated by `module_code = 'portal_evidence'` |
| Client Portals (`pmo_client_portals`, existing) | Platform | Unchanged place (PMO admin); gated |
| Client Portal (`platform_client_portal`, existing) | Platform | Unchanged; gated |
| Client Portal (practice) — new | Simulator | Same consolidated section as Platform's `pm_client_portal` |
| Evidence, Sign-off, Reports, Risks & issues, Activity | Both | Tabs on the portal detail page — no menu items |
| Portal settings (PMO limits) | Platform | No menu item; a button on the PMO Client Portals list |
| Guest page `/portal/<name>` | Platform | Public page, no menu |
| Portal Defaults | Admin | System › next to Messaging & Approvals |

## 5. Rule exemptions to confirm

- **Guest page and app chrome:** the guest page is a stand-alone public page. It has no sidebar, no audit tab and no back button: a guest has nowhere in Nidus to go back to. It is still theme-aware, phone-first, and uses regional dates with the organisation's formats.
- **Rule 65 (no modal forms):** evidence items and portals are routed pages. The code entry, Accept / Reject confirmation, share-summary and publish-report choices are small action dialogs, which rule 65 allows.
- **Rule 26 / 71 (bulk upload):** not applicable. Evidence is uploaded file by file, and a multi-file upload in one item is allowed.
- **Rule 37 (hold / draft):** an evidence item's draft status is its hold queue. Sign-offs, reports and shared items are single actions.
- **Rule 38 (exports):** list exports on the Evidence, Sign-off, Reports and Activity tabs; the evidence item page has a record export. The guest page has the highlight report PDF only.
- **Rule 74 (register engine):** hand-built, because the module needs a workflow (sign-off), outside access and a special guest page.

## 6. Run order (numbers checked against `ls SQL` on 2026-12-31: monorepo max v1723, Admin max v288 — re-checked before each file is created)

| # | Repo | File | What it does |
|---|---|---|---|
| 1 | monorepo | `SQL/v1724_portal_evidence_foundation.sql` | Column changes, new tables (public + sim), RLS, bucket + policies, catalogue seed, `database_tables` |
| 2 | monorepo | `SQL/v1725_portal_evidence_guest.sql` | Invite, code, visit, branding, guest view / file / decide / sign-out (anon grants) |
| 3 | monorepo | `SQL/v1726_portal_evidence_team.sql` | Team functions: sections, shared items, evidence, sign-off, reports, guests, settings, activity, Simulator practice client + preview, NPC rows |
| 4 | monorepo | `SQL/v1727_portal_evidence_jobs.sql` | Reminders, activity clean-up, job catalogue rows, display-ID triggers |
| 5 | monorepo | `SQL/v1728_portal_evidence_menus.sql` | Module code on existing items, Simulator item, grants, placements; check query |
| 6 | monorepo | `SQL/v1729_portal_evidence_field_help.sql` | Field help rows and Simulator aliases |
| 7 | Admin | `E:\project-nidus-admin\SQL\v289_portal_evidence_admin.sql` | Permissions, defaults RPCs, ID rules, nav, field help |
| 8 | monorepo | re-run `SQL/v1251_planner_table_wall.sql` | Walls the new public tables for Planner |
| 9 | monorepo | `SQL/v1730_portal_evidence_tests.sql` | All SQL tests in one rolled-back block |
| 10 | — | Deploy Edge Functions `portal-file --no-verify-jwt` and `background-job-worker` (new handler `portal.email`; uses the existing `SITE_URL` secret) | Owner |
| 11 | — | `node e2e/tools/tenant-probe.mjs` | 0 rows from every new table |
| 12 | — | PE-01 in Chromium, Firefox and Edge on production builds | |

## 7. Review

Build completed 2026-12-31. All nine slices are code-complete. Nothing has been run against the database yet: the owner runs §6 rows 1–9, deploys row 10, and then rows 11–12 (tenant probe, PE-01 in three browsers) are run.

**What was built**

- **SQL:** v1724 foundation (column changes, new public + sim tables, RLS, private bucket `portal-evidence`, catalogue seed, registry), v1725 guest functions (anon), v1726 team functions and the Simulator practice client, v1727 jobs `portal.remind` / `portal.activity_cleanup` / handler `portal.email` and display-ID triggers, v1728 menus / grants / placements, v1729 field help, v1730 rolled-back tests T1–T19. Admin v289: permissions, `admin_portal_defaults` / `admin_portal_set_defaults`, ID rules, nav, field help.
- **Edge:** `portal-file` (guest visit token or team JWT → 5-minute signed link), `background-job-worker/handlers/portal.email.js`, both with unit tests.
- **Shared:** `packages/shared/src/portalEvidence/` (team and guest services, 10 tests); `packages/ui/src/portalEvidence/` (portal workspace with Evidence / Sign-off / Reports / Risks & issues / Activity / Audit tabs, evidence item page, guests page, guest portal page and Simulator preview, PMO portal settings page, milestone badge; 11 tests).
- **Apps:** both apps' portal detail and guests pages now wrap the shared pages; the portal form has the Client / Donor audience; the list opens portals by name (rule 16.3); evidence, settings and preview routes; the public route `/portal/:slug` in Platform; the sign-off badge on both milestone detail pages. The old client-side token code was removed from both `clientPortalService.js` files.
- **Admin:** System › Portal Defaults page, service, validators and tests.
- **Docs:** taxonomy §34, placement proposal (§3 row and §6.1 tree), guide `Documentation/Client_Donor_Portal_Guide_v1371.md`, CLAUDE.md narrow-exception entries in both repos, tenant probe updated, gate spec `e2e/scenarios/PE-01-client-donor-portal.spec.js` added to the three scenario projects.

**Checks run**

- Vitest: shared 10/10, Edge 8/8, UI 11/11, Admin tests (earlier in the build).
- Builds: Platform and Simulator production builds pass.
- ESLint: no errors in the new or changed files. The only errors come from `e2e/tools/tenant-probe.mjs`, which ESLint isn't set up to treat as a Node file; they were there before this change. The unused-import warnings come from the repo's ESLint setup not counting JSX use.
- `check-field-help`: no new gaps. The only gaps are the other session's migration files.
- `check-native-date-inputs`, `check-shared-drift --enforce` and `check-background-jobs`: pass.
- `check-tenant-rls`: no findings for v1724–v1730. The only finding is in the other session's `v1696_help_centre_foundation.sql`.
- Unreachable-code check: no portal files are flagged. Both apps flag `services/helpService.js`, which is the other session's untracked help-centre work.

**Deviations from the plan**

1. The section catalogue table is `portal_text_catalogue`, holding section labels and the Client / Donor wording together, instead of `portal_section_catalogue`.
2. The milestone badge reads `portal_milestone_signoff`, not `portal_signoffs_for_milestone`.
3. Invoices on the guest page show the invoice lines only, with no PDF download.
4. Only the invitation email carries the personal link. Later emails (sign-off requests, reports, reminders) link to `/portal/<name>` and rely on the link saved on that device. A guest on a new device needs the original email or a re-invite.
5. When a team member types a guest's email, the staff warning comes after the invite, from the server's `is_staff` flag. When they pick a person from the list, it comes before, as a confirmation.
6. Simulator "View as client" shows file names only, with no download.
7. The Activity tab lists newest first. This is a deliberate exception to rule 40.1, because a log is read from the latest entry.
8. **Menu placement fix (found while building):** with the system-wide consolidated sidebar on, `pm_client_portal` and `pmo_client_portals` had no placement and no default section, so they showed nowhere. v1728 now places `pm_client_portal` under Project Settings in §2 Project Setup (same keys as Regional & Format), puts `sim_client_portal` at the top of §2, and sets `pmo_client_portals` to the organisation zone. The Simulator item no longer depends on an Intake Forms item, because the Simulator has none. `platform_client_portal` (`/platform/client-portal`) is left as it was, unplaced.
9. Background-job-worker must be redeployed (new handler), which the original run order did not expect.

**Remaining risks**

- PE-01 has not been run. It needs the SQL and the deploy first. Expect a first pass to adjust selectors, as with MA-01.
- Guest emails depend on the `send-email` function and `SITE_URL`. The first real invitation should be checked by hand.
- The consolidated-menu audit (`SQL/v1452`) should be re-run after v1728 to confirm there are no unplaced granted pages.

**Gate run (2026-12-31, in progress).** Owner ran all SQL (v1725 had been skipped at first and was run after v1726; v1726's nested dollar quotes and a v1730 test that read the first milestone were fixed). Tenant probe: an outsider reads 0 rows of every new table (sim tables without client grants answer 403, as intended). PE-01 runs with `E2E_PERF_MODE=warn` as for modules 1–5 (an 8-byte Storage upload took 17.5 s). The gate found and fixed:
- G1 — the Simulator route file used the evidence and preview pages without importing them, so the whole Simulator crashed on load (build and ESLint do not check JSX names here). Lazy imports added; every changed file checked for undefined JSX names.
- G2 — the evidence page showed its form before the team state loaded, then cleared chosen files when it arrived. The form now waits for the load, and loading no longer clears files.
- G3 — a guest with a waiting sign-off landed on Overview, which does not show it. The guest page now opens on Milestones when a sign-off is waiting (unit test added).
- Spec fixes: exact "OK" (it also matched "Revoke"), 60 s for success messages after slow saves.
- G4 — the Simulator Client Portal menu was granted to too few learner roles; SQL v1731 grants it to the same five Simulator roles as other practice pages (owner ran it).
- G5 — the Simulator pages lived under `/simulator/pm/…`, which the role-scope gate closes to a learner who also holds a PMO role, and the detail / create pages had no routes there. They moved to `/simulator/practice-client-portal` (create, view, edit, guests, evidence, preview); the old address redirects. SQL v1734 points the menu at the new address (**owner to run**).
- Firefox logs an `[accountResolution] getAccessibleWorkspaces` console error during sign-in; it is allowed in the spec, as in FC-01.

**Gate result (2026-12-31): PE-01 passed in Chromium (5/5, 4.6 min), Firefox (5/5, 8.8 min) and Edge (5/5, 5.8 min) on production builds.** Remaining: owner runs `SQL/v1734_portal_evidence_sim_practice_route.sql`.
