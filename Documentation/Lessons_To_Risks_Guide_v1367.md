# Lessons to Risks — Guide (v1367)

Add-on module `lessons_to_risks` (module 2 of the v1363 programme). PRD: `projectprd/v1367_lessons_to_risks_PRD.md`. Plan: `projectplan/v1367_lessons_to_risks_plan.md`.

## What it does

When a project manager builds a risk register, the system suggests problems that other projects in the same organisation already recorded as lessons. One click turns a lesson into a risk with the form already filled in. The PMO sees which lessons are reused, which are dismissed and why, and which are worth promoting to organisation lessons.

## Where people find it

| Who | Where | What they see |
|---|---|---|
| Project manager, risk manager, PMO admin | Risk Register › **From lessons** (Platform `/pm/controls/risk-register?view=lessons`; Simulator Practice Risk Register › From lessons) | Suggested risks (challenge lessons) with the reasons each matched; Tips from similar projects (success lessons). Add as risk, Dismiss (reason required), Show dismissed, Restore |
| Other project members | Same view | Read only, no actions |
| Project manager of a new project | Project home (Platform PM dashboard; Simulator practice project page) | A one-time notice during the project's first 30 days when lessons match |
| Anyone who opens a risk | Risk detail | "From lesson …" line when the risk came from a lesson |
| Anyone who opens a lesson | Lesson detail | "Used on N projects · Dismissed N times" with the projects they can see |
| PMO admin, portfolio manager | PMO › **Lesson Reuse** (`/pmo/oversight/lesson-reuse`; Simulator `/simulator/pmo/oversight/lesson-reuse`) | Count cards (all, used, often dismissed, suggest promoting) that filter the list; Promote (PMO admin only); Settings tab |
| Admin | System › **Lessons to Risks Defaults** (`/system/lessons-to-risks`) | System defaults for every organisation without its own values |

## How a lesson is matched

Each lesson from the organisation's other projects (Simulator: the learner's other practice projects plus the example lessons library) gets a score from 0 to 1:

- **Words or meaning (60%)**: shared words between the project (name, description, objectives) and the lesson, or the similarity of their meaning when both have been read by the AI search (v1272/v1283 `search_index`). The higher of the two counts.
- **Same industry** +15%, **same project type** +10%, **same methodology** +5%, **promoted organisation lesson** +10%.
- Simulator example lessons for the project's industry (or for any industry) get +20%, so a learner always has examples.

Lessons below the minimum match, the project's own lessons and dismissed lessons are not suggested. The number of suggestions and the minimum match come from the settings.

## Filling the risk

| Lesson | Platform risk form | Simulator form |
|---|---|---|
| Title | Risk title | Risk title |
| What happened / event | Event | Description |
| Cause | Cause | — |
| Impact | Effect | — |
| Recommendations | Response strategy | — |

Nothing is saved until the person saves the form. **Improve wording with AI** (shown when AI is on for the organisation, uses AI credits) rewrites the text as "There is a risk that … because …, resulting in …". Saving links the risk to the lesson and records the decision.

## Settings

| Setting | Default | Range | Set by |
|---|---|---|---|
| Number of suggestions | 10 | 1–50 | PMO admin (organisation), Admin (system default) |
| Minimum match | 0.35 | 0–1 | same |
| Suggest promoting after | 3 projects | 1–100 | same |
| Notice after a project is created | On | On / Off | same |

An organisation can return to the system defaults with "Use the default values" on the Settings tab.

## Data

| Table | Purpose | Client access |
|---|---|---|
| `public.risks.source_lesson_id`, `sim.practice_risks.source_lesson_id` / `source_library_lesson_id` | Which lesson a risk came from | Existing risk RLS |
| `public.lesson_suggestion_decisions`, `sim.lesson_suggestion_decisions` | Accepted / dismissed / restored, per project and lesson | None (functions only) |
| `public.lessons_to_risks_prompts`, `sim.lessons_to_risks_prompts` | The notice was shown once | None |
| `public.lessons_to_risks_settings` | Defaults row (account NULL) and organisation rows | None |
| `sim.lesson_library` | 39 fictional example lessons (SQL v1703) | None |

All reads and changes go through the `lessons_to_risks_*` SECURITY DEFINER functions (SQL v1700) in `public` and `sim`, which check the module, the reader's access to the project (rule 81) and who may act.

## SQL run order

Monorepo: v1699 → v1700 → v1701 → v1702 → v1703 → re-run v1251 (Planner wall) → v1704 (tests, rolls back). Admin: v284. Deploy the Edge Function `ai-risk-wording`.

## Checks

- SQL tests: `SQL/v1704_lessons_to_risks_tests.sql` (T1–T14; rolls back).
- Unit tests: `packages/shared/src/services/__tests__/lessonsToRisksService.test.js`, `packages/ui/src/lessonsToRisks/__tests__/*.test.jsx`, Admin `packages/shared/src/__tests__/lessonsToRisksAdminServices.test.js`.
- Gate: `e2e/scenarios/LR-01-lessons-to-risks.spec.js` in Chromium, Firefox and Edge.
- Tenant probe: the new tables are listed in `e2e/tools/tenant-probe.mjs`.
