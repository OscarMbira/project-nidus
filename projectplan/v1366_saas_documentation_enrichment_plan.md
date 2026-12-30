# v1366 — SaaS documentation enrichment (plan)

**PRD:** `projectprd/v1366_saas_documentation_enrichment_PRD.md`  
**Status:** Implemented 2026-12-30 · SQL v1696–v1698 and Planner table wall applied by owner · **Date:** 2026-12-30  
PRD decisions D1–D16 and this plan were approved by the owner on 2026-12-30.

SQL numbers are **not** reserved here. Immediately before each new `SQL/v{N}_*.sql`, list `SQL/` and take max+1 (rule 18.0). The same check applies in the Admin repo. Current highest monorepo SQL at planning time: v1695.

---

## 1. Goal

Give Platform, Simulator, Planner, and Admin a knowledge base customers and operators can use to finish real tasks, so first-line questions are answered in the product.

Recommended architecture (PRD D1–D16): customer Help centre reads `help_articles`; longer guides stay markdown indexed by `documentation_guides`; engineering files stay in `Documentation/` and stay off the customer catalogue; Help button links only to live routes; Planner and Admin are included.

---

## 2. Current files

| Surface | Live today | Gap |
|---|---|---|
| Public docs | `apps/platform/src/pages/Documentation.jsx`, `documentationService.js` hardcoded 13+3 guides | Title-only search; stale Getting started; Planner absent |
| Guide index table | `public.documentation_guides` (v100) | App does not read it |
| Help button | `apps/platform/src/components/help/HelpButton.jsx`, Simulator copy | Links `/help`, `/help/faq`, `/help/tutorials`, `/help/contact` — not routed |
| Articles | `help_articles` (v58), `HelpArticlePage` | Categories only; no articles; no index page |
| Field help | `public.field_help` (v1345) | Learn more almost unused |
| Planner | Field help; Ask Nidus | No Help button or Help route |
| Admin | `modules/docs-centre` | Placeholder Getting started and role overview |
| Engineering docs | `Documentation/` 421 files | Keep; do not list to customers |

---

## 3. Approach

- Vertical slices (rule 17.2). Slice 1 is the tracer bullet: signed-in Help centre + working Help button + a small published article set a user can search.
- Tests first for search, routes, and seed idempotency.
- Platform and Simulator in the same slice. Planner in the same slice when the Help centre shell is shared.
- Article bodies and categories live in the database (rule 25.1). React renders; it does not own the copy.
- Customer steps use current menu labels from the live taxonomy, not the January 2025 Getting started menus.
- Smallest safe change: reuse `help_articles`, `help_categories`, `help_feedback`, `HelpArticlePage`, field-help Learn more, and Admin docs centre. Do not invent a second CMS.

---

## 4. Slices and to-do list

### Slice 1 — Tracer bullet: Help centre search finds a real article

Platform + Simulator + Planner.

- [x] Tests first: Help centre route renders; search hits article body; unpublished article hidden; Help button links resolve; Planner Help route is allowed for a signed-in member.
- [x] SQL: seed wave-1 categories if needed; seed a first published set (Getting started Platform, Getting started Simulator, Getting started Planner, “Invite a member”, “I cannot sign in”). Idempotent. Re-run Planner table wall if Planner must read new tables.
- [x] Shared Help centre page in `@nidus/ui` (or the existing article page plus an index): search, category list, article view, no-results → Contact.
- [x] Routes: `/platform/help`, `/platform/help/articles/:slug`, Simulator equivalents, `/app/help` on Planner. FAQ and Contact as Help centre views, not dead URLs.
- [x] Help button: Platform, Simulator, and Planner. Remove Video Tutorials until videos exist (D9). Point User Guides at the Help centre (or public docs for logged-out).
- [x] Page sits in Layout; inherit theme grey; back button on the article page (rule 73).
- [ ] Browser-check all three apps.

### Slice 2 — Getting started and role journeys

- [x] Rewrite Getting started for Platform, Simulator, Planner against current signup, organisation, menus, and first project / first scenario / first schedule.
- [x] Role journeys: Account Owner, PMO Admin, Project Manager, Team Lead, Team Member, Simulator learner, Planner user.
- [x] Point public `/documentation/...` at the rewritten guides. Replace the Simulator PRD file as the customer scenario guide.
- [x] Update `documentation_guides` rows (and Storage/public markdown) so the index matches what customers should see.
- [x] Tests: each listed guide file loads; Getting started contains current primary actions (invite, create project, open Help).

### Slice 3 — How-to wave for first-week tasks

Each article: who, when, numbered steps, success, related articles. Rule 77 examples.

- [x] Organisation: invite, accept invite, switch organisation, roles, module switched off.
- [x] Delivery: create project, schedule and baseline, assign work, RAID, approvals, time, export.
- [x] Commercial: trial, upgrade, billing owner tasks.
- [x] Early warning: read a level, acknowledge, thresholds (module on).
- [x] Simulator: start, resume, score. Planner: import schedule, trial limits.
- [x] Seed SQL + Help centre category placement.
- [ ] Owner samples a subset before the rest of the wave is treated as done.

### Slice 4 — Troubleshooting and FAQ

- [x] Customer troubleshooting: cannot sign in, invite not received, missing menu, empty list, permission denied, import failed, module not available, trial ended.
- [x] FAQ: plans, seats, data export, who can approve, Planner vs Platform.
- [x] Rewrite customer-facing steps so they do not tell a user to inspect the browser console or change session settings.
- [x] Help centre FAQ view reads published FAQ articles.

### Slice 5 — Answers where the user is stuck

- [x] Page-level “How to use this page” on wave-1 main screens (dashboard, projects, schedule, RAID, members, Planner home/schedule). Mapping table or menu-linked slug, not hardcoded article bodies.
- [x] Field-help Learn more for the fields that belong to slice 3 tasks.
- [x] Empty states and the common permission errors link to the matching article.
- [x] Failed-search rows; article helpful / not helpful.
- [x] Coverage check script: every wave-1 screen slug exists and is published.

### Slice 6 — Admin operator docs

Admin repo only for Admin files.

- [x] Replace placeholder `Getting_Started.md` and `Role_Guides_Overview.md` with real operator tasks.
- [x] Add operator how-tos for the support jobs that otherwise come back to the owner: module early access, organisation data request, publish site sections, documentation CMS.
- [x] Admin field help already exists; Learn more may point at these operator guides.
- [x] Admin plan file under `E:\project-nidus-admin\projectplans\` if Admin SQL or CMS seeds are required (rule: Admin plans stay in the Admin repo). Content-only docs needed no Admin SQL, so no Admin plan file.

### Slice 7 — Maintenance and review

- [x] Short operator note: how to add an article, how to read failed searches, how a new feature ships its how-to (D14).
- [x] `Documentation/SaaS_Documentation_v1366_Guide.md` for builders.
- [x] REVIEW.md pass; plan review section; ROADMAP only if strategic support/docs status changes.

---

## 5. Wave-1 screen list (page help)

Confirm against live menus at implementation time. Starting set:

| App | Screens |
|---|---|
| Platform | Dashboard, Projects, Schedule, Risks, Issues, Members / invitations, Organisation settings |
| Simulator | Home, Scenarios, Practice project schedule, Help |
| Planner | Home, Projects, Schedule, Members, Settings / billing |
| Admin | Home, Modules, Organisation data, Site sections, Docs centre |

---

## 6. Out of scope (same as PRD)

Engineering-folder rewrite, videos, new ticket product, Ask Nidus as the docs system, translation, publishing runbooks, full guided-tour engine.

---

## 7. Approval

- [x] Owner confirms PRD D1–D16 (or records changes).
- [x] Owner approves this plan.
- [x] Implementation starts only after that approval.

---

## 8. Review (REVIEW.md STANDARD)

**Result:** PASS WITH CONDITIONS

The signed-in Help centre, search, page-help links, rewritten public guides, and Admin operator docs are in the repo. Customer article bodies live in `SQL/v1697_help_centre_articles_seed.sql`. React renders that copy.

### Tests executed

- `packages/shared`: helpSearch, fieldHelp Learn more, helpCentrePaths — 16 passed
- `packages/ui`: HelpArticlePage, HelpCentrePage — 4 passed
- `apps/planner`: route guard including `/app/help` — 13 passed
- `node scripts/check-help-centre.mjs` — 17 page-help screens
- `node scripts/generate-planner-table-allowlist.mjs --write` — Help tables on the Planner allow-list
- Browser: public `/documentation/platform/getting-started`, `/documentation/platform/project-manager-guide`, `/documentation/planner/getting-started`, `/documentation/simulator/getting-started`, `/documentation/simulator/scenario-guide` loaded the rewritten guides. `/platform/help` redirected to Platform sign-in.

### Not executed

- Signed-in Help centre search, article vote, and page-help links on Platform, Simulator, and Planner (no signed-in session in this pass)

### Owner confirmation

On 2026-12-30 the owner reported that the Help centre SQL files completed successfully, including the v1698 checks.

### Remaining condition

Sample a subset of the wave-1 articles in the live Help centre while signed in: search “cannot sign in”, open Getting started, and confirm a page-help link on a main screen.

### Remaining risks

- Signed-in Help search and page-help links were not browser-checked in this pass.
- ROADMAP was not changed: this is a support-content feature, not a strategic milestone change.
