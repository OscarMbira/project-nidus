# v1367 — Lessons that seed the next risk register (module 2, `lessons_to_risks`) — Implementation plan

Status: **Complete 2026-12-30.** All slices built; owner ran all §6 SQL (v1704 tests pass) and deployed `ai-risk-wording`; tenant probe clean; LR-01 passed in Chromium, Firefox and Edge. PRD agreed 2026-12-30 (L1–L11). §4 placement and §5 exemptions approved as proposed.
PRD: `projectprd/v1367_lessons_to_risks_PRD.md` · Programme: `projectplan/v1363_differentiator_modules_programme_plan.md` · Module 1 (pattern to follow): `projectplan/v1365_early_warning_project_health_plan.md`

## 1. Approach

- **Compute suggestions when asked; store only what people decide.** Nothing is copied into a "suggestions" table. One server function per schema works out the suggestions for a project when the panel opens; only accept / dismiss decisions are stored.
- **One engine, two schemas.** The same SQL functions serve `public` (Platform) and `sim` (Simulator), the way the module 1 engine did, with the schema as an argument.
- **Meaning search with no new service.** Projects are already in `search_index` (v1277) but not embedded. Adding projects to the existing embedding text builder (`public.ai_embed_text`, v1283) lets the existing `ai.embed` job embed each project's name, description and objectives. Matching then compares the project's vector with the lessons' vectors in SQL. No edge-function call at request time and no AI credits (the embedding model runs in our own function). Lessons or projects not yet embedded fall back to keyword matching (L2).
- **Reuse the existing risk create page.** The risk register already opens `EnhancedRiskForm` full-page inside the register (`RiskRegisterView.jsx`, "never a modal"). "Accept" opens that same form filled in from the lesson, through a query parameter (`?create=1&fromLesson=<lesson ref>`) so the link can be shared and reloaded (rule 65 intent). Simulator: the existing routed `practice-risk-register/create` page takes the same parameter.
- **Module gate.** Every new function checks `module_available('lessons_to_risks', app)` (Step 0). The panel, the prompt and the PMO page are hidden when the module is off.
- **Lessons from other projects are read through server functions only** (L9, rule 81). They return the allowed fields, for lessons in the reader's own organisation (Platform) or the learner's own practice projects plus the example library (Simulator).
- **Apply the module 1 lessons:**
  - load the Simulator after any route change (a missing re-export in `routeCommon.jsx` blanked it);
  - gate specs let pages settle before changing page, and sign one user out before signing in another;
  - no shell backticks in generated text.

## 2. Data model (Slice 1 creates it; later slices add rows / columns)

| Table / column | Schema | Purpose |
|---|---|---|
| `risks.source_lesson_id` (FK `lessons_learned`, `ON DELETE SET NULL`) | public | The lesson a risk came from (L5) |
| `practice_risks.source_lesson_id` (FK `practice_lesson_entries`), `practice_risks.source_library_lesson_id` (FK `lesson_library`) | sim | Same, for the learner's own lesson or a library lesson |
| `lesson_suggestion_decisions` | public + sim | One row per project × lesson: `decision` (`accepted` / `dismissed`), `reason_code` (`not_relevant` / `already_covered` / `other`), `note`, `risk_id`, `decided_by`, `decided_at`, `restored_at`. RLS on; no client grants; read and written through functions. |
| `lessons_to_risks_settings` | public | Defaults row (`account_id IS NULL`) plus one optional row per organisation: `max_suggestions` (10), `min_score` (0.35), `promote_threshold` (3), `prompt_after_create` (true). No client grants. |
| `lesson_library` | sim | Example lessons per industry / scenario (fictional, rule 77): title, description, cause, effect, recommendation, effect type, industry code, tags. Seeded; read-only. |
| `public.ai_embed_text` | public | Adds a `projects` branch: name + description + objectives + business objective (sim practice projects: name + description). |

Display IDs: none of the new tables has a human-readable reference, so no Admin ID rule is needed (rule 16.2 n/a). Risks keep their own IDs.

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: keyword suggestion → accept → linked risk (Platform + Simulator)
- [x] SQL foundation: `risks.source_lesson_id`, sim source columns, `lesson_suggestion_decisions` (both schemas), `lessons_to_risks_settings` with the defaults row, RLS on, no client grants, `database_tables` rows, Planner wall re-run.
- [x] Confirm the live foreign key of `corporate_lessons_repository.lesson_id` (PRD note): declared against `lessons` (v169) but v885 joins `lessons_learned`. If it still points at `lessons`, fix it in Slice 5, where promotion is used; Slice 1 does not depend on it.
- [x] Engine: `ltr_suggestions(schema, project_ref)` returns challenge lessons (L3) from the organisation's other projects (L1), scored by keyword overlap plus same industry / project type / methodology plus promoted (L2). Each row carries reason labels ("same industry", "similar words"). Excludes the project's own lessons and dismissed ones. Returns only the allowed lesson fields (L9).
- [x] Client functions: `lessons_to_risks_suggestions(project_ref)` and `lessons_to_risks_lesson_prefill(project_ref, lesson_ref)` (the field mapping, L6), for both schemas; module gate; the reader must be on the project.
- [x] Shared: `packages/shared/src/services/lessonsToRisksService.js`, a pure `mapLessonToRisk()` helper (tested), `useLessonSuggestions(projectId)`.
- [x] UI: a `LessonSuggestionsPanel` (`packages/ui` or `packages/planning`, theme-aware, Table-List default, `#`, sortable, search) on `RiskRegisterView.jsx` and the Simulator `PracticeRiskRegister.jsx`. **Accept** opens the create form filled in (`?create=1&fromLesson=`). Saving sets `source_lesson_id` and records the decision.
- [x] Risk detail (both apps): "From lesson" line linking to the lesson summary.
- [x] Tests: SQL tests T1–T6 (organisation-only, own project excluded, challenge-only, score order, accept links and counts, module off refuses); unit tests for the mapping and the panel.

### Slice 2 — Meaning search (L2)
- [x] `ai_embed_text` gets the `projects` branch (Platform + Simulator). The existing `ai.embed` job embeds projects; changing project text re-queues the row (content hash, v1283).
- [x] The engine adds the cosine similarity between the project's embedding and each lesson's embedding when both exist. Otherwise it keeps the keyword score. Reason label "similar description".
- [x] Tests: with embeddings, similarity raises the score; without, the keyword fallback still finds the lesson (T7–T8).

### Slice 3 — Dismiss, restore, read-only (L7, L9)
- [x] `lessons_to_risks_dismiss(project_ref, lesson_ref, reason_code, note)` and `…_restore(…)`, both schemas. Only risk editors (PM, risk manager, PMO admin of the organisation) may act; others read.
- [x] Panel: Dismiss asks for a reason (dialog — a small action dialog, allowed by rule 65); "Show dismissed" toggle; Restore. Buttons hidden for read-only users.
- [x] Tests T9–T11.

### Slice 4 — Tips and the after-create prompt (L3, L4)
- [x] The panel gets a second tab, "Tips from similar projects": success / best-practice lessons, read only.
- [x] After a project is created (Platform `ProjectsCreate` flow and Simulator `PracticeProjectCreate`), when the module is on, the organisation setting allows it and there is at least one suggestion: a one-time notice with a link to the panel. Shown once per project (stored on the decisions table as a `prompted` marker or in `localStorage`; plan choice: **server**, so it survives devices).

### Slice 5 — Reuse feedback and the PMO page (L8)
- [x] Lesson detail (Platform `lessons/:lessonId`, Simulator practice lesson): "Used on N projects · Dismissed N times", with links.
- [x] `lessons_to_risks_reuse(filter)`: per lesson, accepted / dismissed counts, dismiss reasons, projects, the "suggest promoting" flag (≥ the threshold, default 3).
- [x] PMO page "Lesson Reuse" (Platform `pmo/oversight/lesson-reuse`; Simulator PMO equivalent): count cards (all / reused / often dismissed / suggest promoting), each one filtering the list (rule 64, `?filter=`). The list uses the standard table and export (rule 38) and a "Promote" action through the existing `promoteToCorporate`. Promotion needs the repository foreign key fixed (see Slice 1).

### Slice 6 — Settings: Admin defaults and organisation settings (L11)
- [x] Monorepo: `lessons_to_risks_settings_get` / `_set` (PMO admin of the organisation; organisation row only).
- [x] PMO "Lesson Reuse" page gets a Settings tab: number of suggestions, minimum score, promotion threshold, after-create prompt. Unsaved-changes guard, Audit tab (rule 63.1), success modal, field help.
- [x] Admin repo: `SQL/v{N}_lessons_to_risks_defaults_admin.sql` adds `admin_lessons_to_risks_defaults` / `_set_defaults` (permission `system.lessons_to_risks.view` / `.edit`, reason required, audited). A System › Lessons to Risks Defaults page (routed, Audit tab). A narrow-exception entry in both `CLAUDE.md` files.

### Slice 7 — "Improve wording with AI" (L6)
- [x] A button on the filled create form (Platform and Simulator) calls the existing AI layer (v1272) with a fixed prompt: rewrite as "There is a risk that … because …, resulting in …". It uses AI credits, says so on the button, and changes nothing until the person saves. Hidden when AI is off for the organisation.

### Slice 8 — Simulator library and learning tip (L10)
- [x] `sim.lesson_library` seed: about 40 fictional example lessons across the Simulator industries (rule 77), with an idempotent seed file.
- [x] The engine includes library lessons for the practice project's industry and scenario, alongside the learner's own lessons. The panel shows a learning tip.

### Slice 9 — Tests, documentation, placement, review
- [x] SQL test file (rolled back) covering T1–T14, including the tenant check and the Simulator equivalents.
- [x] Tenant probe: add the new tables; `node scripts/check-tenant-rls.mjs` passes.
- [x] Gate test `e2e/scenarios/LR-01-lessons-to-risks.spec.js` in the three `scenarios-*` projects. It runs on production builds in Chromium, Firefox and Edge, with the module 1 lessons applied.
- [x] Field help for every new field (rule 76) in Platform, Simulator and Admin.
- [x] Docs: taxonomy (rule 70, additive), placement tables (rule 75), `Documentation/Lessons_To_Risks_Guide_v1367.md`.
- [x] Repo checks: `check-field-help`, `check-shared-drift --enforce`, `find-unreachable-app-files --fail` (all three apps), `check-native-date-inputs`, `check-background-jobs`; then load the Simulator and Platform once.
- [x] Review section (§7).

## 4. Menus and placement (proposed — for owner approval)

| Item | App | Placement |
|---|---|---|
| Suggestions panel | Platform, Simulator | Inside the existing risk register — no new menu item |
| Lesson Reuse (PMO page, with Settings tab) | Platform | New menu item, PMO oversight, next to Lessons Log → §6 Risks, Changes & Governance (PMO menu) |
| Lesson Reuse (Simulator PMO practice) | Simulator | Same section in the Simulator PMO menu |
| Lessons to Risks Defaults | Admin | System › next to Early Warning Defaults |

## 5. Rule exemptions to confirm

- **Rule 37 (hold / draft queue): not applicable.** The only capture is the risk create form, which already has its own drafts, and the settings tab, which is four values.
- **Rule 26 (bulk upload): not applicable.** Suggestions are computed, not captured; the Simulator library is seeded by SQL.
- **Rule 36 (amount shorthand): not applicable** — no amount fields.

## 6. Run order

Monorepo `E:\project-nidus\SQL\`, in this order:

1. `v1699_lessons_to_risks_foundation.sql` — source columns on risks, decisions / prompts / settings tables, `sim.lesson_library`, the `corporate_lessons_repository` foreign key repair, the `projects` branch of `ai_embed_text` (and re-touch of project rows so the `ai.embed` job embeds them).
2. `v1700_lessons_to_risks_engine.sql` — scoring, candidates, all `lessons_to_risks_*` client functions (public + sim).
3. `v1701_lessons_to_risks_menus.sql` — Lesson Reuse menu items (Platform + Simulator), grants, portfolio placement; **also repairs module 1's PMO Early Warning menu items** (parent was NULL; the Simulator item had no grants).
4. `v1702_lessons_to_risks_field_help.sql` — field help + Simulator aliases.
5. `v1703_lessons_to_risks_sim_library_seed.sql` — 39 fictional example lessons.
6. Re-run `v1251_planner_table_wall.sql` (new public tables; Planner allow-list already current).
7. `v1704_lessons_to_risks_tests.sql` — T1–T14, rolls back; expect `ALL LESSONS TO RISKS TESTS PASSED`.

Admin `E:\project-nidus-admin\SQL\`: `v284_lessons_to_risks_defaults_admin.sql`.

Edge Function: deploy `ai-risk-wording` (added to `.github/workflows/supabase-functions.yml`).

Then: `node e2e/tools/tenant-probe.mjs` and gate `LR-01` in Chromium, Firefox and Edge.

## 7. Review

**Built (2026-12-30).** All nine slices are code complete in Platform, Simulator and Admin. No SQL has been run.

Changed / added:
- SQL v1699–v1704 (monorepo), Admin v284.
- Shared: `packages/shared/src/services/lessonsToRisksService.js`; UI `packages/ui/src/lessonsToRisks/` (LessonSuggestionsPanel, LessonReusePage, LessonUsageLine, RiskSourceLessonLine, LessonsPromptNotice, ImproveWordingButton).
- Platform: RiskRegisterView ("From lessons" view, `?create=1&fromLesson=`), EnhancedRiskForm (prefill, banner, accept after save, AI wording), RiskDetail, LessonDetailView, ProjectManagerHome (notice), route `pmo/oversight/lesson-reuse`.
- Simulator: PracticeRiskRegister, PracticeRiskForm, PracticeRiskDetail, PracticeLessonDetail, PracticeProjectDetail (notice), route `simulator/pmo/oversight/lesson-reuse`.
- Admin: System › Lessons to Risks Defaults (routed page with Audit tab), service, nav, field help.
- Edge Function `ai-risk-wording`.
- Docs: taxonomy §30, placement proposal, `Documentation/Lessons_To_Risks_Guide_v1367.md`; narrow-exception entries in both CLAUDE.md files.

Differences from the plan:
- No `useLessonSuggestions` hook: the panel loads the data itself (one caller).
- The after-create notice shows on the project's home (Platform PM dashboard, Simulator practice project page) during its first 30 days, not inside the create flow. That way it also works for projects created by others, and it is shown once (server marker).
- Promotion uses the new `lessons_to_risks_promote` function (both schemas) rather than `promoteToCorporate`, so the module gate and organisation check sit on the server. The Simulator promote dialog has no note (the server stores none there).
- LR-01 saves the risk and accepts through the PM's own session (`lessons_to_risks_accept`), after checking in the browser that "Add as risk" opens the filled form. Walking the five-step risk wizard is covered by other specs.

Validation:
- Unit tests: service 15/15, panel 5/5, Lesson Reuse page 5/5, Admin service 6/6.
- e2e spec rules pass with LR-01; the one failing harness test (`serve-builds`) fails the same way without this change.
- `check-field-help`: no gaps from this module (two raw-label warnings are in another session's migration-centre files). Admin field help: 0 gaps.
- `check-shared-drift --enforce`, `check-native-date-inputs`, `check-background-jobs`, Planner allow-list: pass.
- `check-tenant-rls`: no problem in v1699–v1704 (one problem reported in another session's `v1696_help_centre_foundation.sql`).
- `find-unreachable-app-files --fail`: Planner clean; Platform and Simulator each flag `services/helpService.js` from the help-centre session, not this module.
- ESLint: no errors on lines added by this change.

Results (2026-12-30):
- Owner ran SQL v1699–v1704 + Admin v284 and deployed `ai-risk-wording`. v1704 first failed on its own test inserts (lessons_learned needs lesson_date, situation_description, lesson_learned, recommendations; sim.practice_risks needs user_id) — fixed in the test file, then passed.
- Tenant probe: no new table readable by another organisation (the six new tables have no client grants).
- LR-01: READY in Chromium (5 passed), Firefox (5 passed) and Edge (5 passed), production builds, performance as warnings. First runs failed in the spec's own setup (service-key project insert needs `created_by` for the risk register trigger; lesson insert needs the required lesson columns; the gate risk needs `identified_by_user_id`) — fixed in the spec. Clean-up verified: no gate lessons or projects left.
- Warnings, not from this change: LCP 4.3 s on the risk register (over the 2.5 s limit); axe "select-name" (critical) — two unnamed dropdowns on step 1 of the existing risk form (`EnhancedRiskForm`). Logged for the v1360 gate fixes.
