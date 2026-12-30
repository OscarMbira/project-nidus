# v1367 — Lessons that seed the next risk register (module 2, `lessons_to_risks`) — PRD

Status: **Agreed with the owner 2026-12-30 (L1–L11, testing, scope). Next: implementation plan v1367.** (programme v1363, module 2, D2).
Programme: `projectprd/v1363_differentiator_modules_programme_PRD.md` · Step 0: `Documentation/Module_Access_Foundation_Guide.md` · Module 1: `projectprd/v1365_early_warning_project_health_PRD.md`

## a) Problem statement

Organisations write lessons learned at stage ends and at closure, then the next project starts with an empty risk register and repeats the same mistakes. Lessons sit in a log nobody reads at the moment it matters: when the next similar project is set up and its risks are first identified. Nidus already holds the lessons, the risks and the project details needed to connect them, but nothing brings the right lessons to the project manager at that moment, and nothing turns a lesson into a risk on the new project.

What exists today (facts from the codebase and the test database, 2026-12-30):

| Existing piece | What it does | Gap for this module |
|---|---|---|
| Lessons (`lessons_learned`, SQL v30 + v169; Simulator `sim.practice_lesson_entries`, v235) | Per-project lessons: title, category, type (success / challenge / improvement / best practice), phase, methodology, situation, what happened, why, impact level, recommendations, tags | Lessons stay inside their project; most rows have no category, project type or tags filled in |
| Corporate lessons (`corporate_lessons_repository`, v169; `corporateLessonsService.promoteToCorporate`) | A lesson can be "promoted" for the organisation with project-type and industry tags, view count and rating | Little used (no rows in the test database); promotion is manual |
| Relevant corporate lessons (`get_relevant_corporate_lessons`, v885; shown on `LessonsLogView.jsx`) | Lists up to 20 promoted lessons for a project, scored on project type only (1.0 / 0.5 / 0.3) | Only promoted lessons, only project type, only on the Lessons page, no action to take |
| Meaning search (`search_index` with embeddings, `ai_hybrid_search`, v1283; job `ai.embed`) | Keyword + meaning search over risks, issues, lessons, decisions, tasks, Platform and Simulator | Lessons are indexed (550 rows) but not yet embedded in the test database; risks 436 of 1,000 embedded — the queue is still working through them |
| Risks (`risks`, v26 + v172; Simulator `sim.practice_risks`) | Title, description, category, threat / opportunity, probability × impact, owner, response strategy | No record of which lesson a risk came from |
| Project details (`projects.project_type_id`, `industry_category_id` (v1010), `delivery_methodology`) | Classify a project | Often empty in the test database; matching cannot rely on them alone |
| Module access (Step 0, `module_available('lessons_to_risks')`) | Plan / early-access switch per organisation | Ready for this module |

## b) Solution (summary)

The risk register gets a "Suggested from past lessons" panel, and a one-time prompt after a project is created points to it (L4). The panel lists lessons from the organisation's other projects that fit this project (L1). Matching uses meaning search over the lesson text, raised for the same industry, project type or methodology and for promoted lessons, and each suggestion says why it matched (L2). Challenge lessons are offered as candidate threats; success lessons appear as tips (L3). A person reviews every candidate:
- **Accept** opens the normal risk create page filled in from the lesson, with optional AI wording; the saved risk keeps a link to its lesson (L5, L6).
- **Dismiss** takes a reason and hides the suggestion for this project (L7).

Lessons show how often they were used or dismissed, and a PMO page lists reuse and flags lessons worth promoting (L8). Only people who can create risks act on suggestions; lessons from other projects show only their summary (L9). The Simulator works the same way on practice projects, using the learner's own lessons plus a library of example lessons (L10). Admin sets defaults and each organisation can change them (L11).

## c) User stories

1. As a project manager who has just created a project, I am prompted once to look at risks suggested from similar earlier projects in my organisation.
2. As a project manager, I see on the risk register a short list of risks suggested from past lessons, each showing the lesson it came from and why it was matched.
3. As a project manager, I accept a suggestion and the normal risk create page opens filled in from the lesson (title, description, cause, effect, suggested response, category); I set probability, impact and owner, and save.
3a. As a project manager, I can press "Improve wording with AI" on that page, knowing it uses AI credits.
3b. As a project manager, I see success lessons from similar projects as tips, separate from candidate risks.
4. As a project manager, I dismiss a suggestion with a reason, and it is not suggested again for this project; "Show dismissed" brings it back.
5. As a project manager, nothing is added to my register without my confirmation.
6. As a risk owner, I open a risk that came from a lesson and see the lesson summary and its source project.
6a. As a project member who cannot create risks, I can read the suggestions but not accept or dismiss them.
6b. As a project manager, each suggestion tells me why it matched (e.g. same industry, similar description).
7. As a PMO, I see on a "Lesson reuse" page which lessons are reused or dismissed most and which projects took them up, and lessons used on 3+ projects are flagged for promotion.
7a. As a PMO, I can change the number of suggestions, the minimum match score, the promotion threshold and the after-create prompt for my organisation.
7b. As an Admin, I set the system defaults, with a reason that is audited.
8. As the author of a lesson, I see that my lesson has been used on other projects.
9. As a learner in the Simulator, I get the same suggestions on my practice projects, from my own earlier practice lessons and a library of example lessons, with a learning tip.
10. As an organisation without the module, I see no suggestions and no menu entry; the server refuses its functions.
11. As any user, I never see another organisation's lessons.

## d) Implementation decisions (agreed 2026-12-30)

| # | Decision | Agreed answer |
|---|---|---|
| L1 | Which lessons can be suggested | **Agreed: all lessons from the organisation's other projects.** Any project in the same organisation, open or closed; promoted corporate lessons rank higher. Lessons from the project itself are not suggested back to it. |
| L2 | How a lesson is matched to a project | **Agreed: meaning search plus project details.** The new project's name, description and objectives are compared with each lesson's text by meaning (existing `search_index` embeddings, v1283). The score is raised when industry, project type or methodology match, and for promoted corporate lessons. Lessons not yet embedded are still found by keyword search. Each suggestion shows why it matched (e.g. "same industry", "similar description"). |
| L3 | Which lessons become candidate risks | **Agreed: challenges become threats; successes are tips.** Lessons of type "challenge" or "improvement opportunity", and lessons with no type, are offered as candidate threats. "Success" and "best practice" lessons are shown as tips to read, not turned into risks. |
| L4 | Where and when suggestions appear | **Agreed: a panel on the risk register, plus a prompt after a project is created.** The risk register gets a "Suggested from past lessons" panel, always available, refreshed when the project's details change. Right after a project is created, a one-time prompt links to it. The project create wizard itself is unchanged. |
| L5 | What accepting creates, and the link back | **Agreed: the normal risk create page, filled from the lesson.** "Accept" opens the standard routed risk create page (rule 65), filled in from the lesson: title, description, cause, effect, a suggested response taken from the lesson's recommendations, and category. The PM checks probability, impact and owner, then saves. The saved risk keeps a link to its lesson, shown on the risk. Nothing is saved until the PM saves. |
| L6 | Whether AI writes the risk wording | **Agreed: field mapping, with AI as an option.** The risk is filled by mapping fields: lesson title → risk title, why it happened → cause, impact → effect, recommendations → response. An optional "Improve wording with AI" button on the create page rewrites the risk as "There is a risk that … because …, resulting in …". It uses the organisation's AI credits (v1272) only when pressed. |
| L7 | Dismissed suggestions | **Agreed: dismiss with a reason, for this project only.** Dismiss asks for a short reason: not relevant, already covered, or other with a note. The suggestion is hidden for this project only. A "Show dismissed" toggle brings it back. The reasons let the PMO see which lessons don't carry over to other projects. |
| L8 | Reuse feedback on lessons | **Agreed: counts on each lesson, plus a PMO page.** Each lesson shows "Used on N projects" (risks created from it) and "Dismissed N times", with links. A PMO "Lesson reuse" page lists lessons by reuse and by dismissal, with clickable count cards (rule 64). A lesson accepted on 3 or more projects is flagged "suggest promoting to corporate"; a PMO promotes it by hand. |
| L9 | Who can accept or dismiss | **Agreed: anyone who can create risks on the project.** The PM, the risk manager, and a PMO admin of that organisation can accept and dismiss. Other project members can see suggestions but not act on them. A lesson from a project the reader is not on shows only its title, summary, recommendations and the source project's name. Nothing else from that project is shown. It is served by a server function scoped to the reader's organisation (rule 81). |
| L10 | Simulator behaviour | **Agreed: the learner's own lessons plus a library of example lessons.** Suggestions come from the learner's own earlier practice projects, plus a built-in library of example lessons per industry and scenario (seeded, fictional, rule 77). The panel and the accept / dismiss flow are the same, with a short learning tip on why reusing lessons matters. |
| L11 | Admin settings | **Agreed: Admin defaults that an organisation can change.** Admin sets system defaults, with a reason required and audited: number of suggestions shown (default 10), minimum match score, and the "suggest promoting" threshold (3 projects). An organisation's PMO can change these for their organisation and switch off the after-create prompt. |

## e) Testing decisions (agreed)

- **Database tests (SQL, rolled back, like v1693):** matching returns only lessons from the reader's organisation and never the project's own; challenge lessons become candidates, success lessons are tips; industry / type / methodology / promoted raise the score; keyword fallback finds a lesson with no embedding; dismissal hides a suggestion for one project only; acceptance links the risk to its lesson and counts reuse; module off → functions refuse; a reader on another project sees only the allowed lesson fields; Simulator equivalents.
- **Unit tests:** the lesson → risk field mapping, the service calls, the suggestions panel (accept, dismiss with reason, show dismissed, read-only for non-editors), the reuse page count cards.
- **Tenant isolation:** new tables added to `e2e/tools/tenant-probe.mjs`; `node scripts/check-tenant-rls.mjs` passes.
- **Gate test LR-01 (Chromium, Firefox, Edge, production builds):** a lesson on one project → a new project in the same organisation shows it as a suggestion → accept opens the filled create page → save → the risk shows its lesson and the lesson shows "Used on 1 project" → dismiss another suggestion with a reason → the PMO reuse page lists both. Applies the module 1 lessons: let pages settle before changing page, sign one user out before signing in another.

## f) Out of scope (agreed)

- Lessons from other organisations (never — tenant isolation, rule 81).
- Suggesting issues, actions or plan tasks from lessons (risks only in this module).
- Automatic promotion to the corporate repository (flag only, L8).
- Bulk accept (L5: each risk is reviewed on its own page).
- Changing the project create wizard (L4).
- Backfilling categories, types or tags on existing lessons.
- Planner (lessons and risks are not part of Planner; programme D4).

## g) Further notes

- Module code `lessons_to_risks` is already in the Step 0 catalogue for Platform and Simulator (programme D4).
- Meaning search depends on the existing `ai.embed` background job. In the test database lessons are indexed but not yet embedded, so the gate test must not rely on meaning search alone (keyword fallback, L2).
- The project's text (name, description, objectives) needs an embedding to search by meaning. The plan decides whether to reuse the search edge function at request time or store one embedding per project when its details change.
- Two lessons tables exist: `lessons_learned` (live, used by the Lessons Log) and the older `lessons` (v169, little used). `corporate_lessons_repository.lesson_id` was declared against `lessons` while v885 joins it to `lessons_learned`; the plan must confirm the live foreign key before building on it.
- Rules applied: 16.1/16.2 (no new display IDs expected), 25.1, 28.1, 34.1, 38, 40/41/44, 52, 63.1, 64, 65, 66, 70/75 (placement of the PMO "Lesson reuse" page), 73, 76, 77, 80 (no new job unless the plan needs one), 81. Rule 53 does not apply: a dismiss reason is not an approval decision.
