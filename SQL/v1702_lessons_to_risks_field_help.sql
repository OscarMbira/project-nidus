-- =============================================================================
-- v1702 — v1367 Lessons to risks — field help (rule 76) for the dismiss form and the settings form.
-- Simulator keys map to the Platform rows through field_help_aliases. Planner reads the public rows.
-- Also the promote note (public.corporate_lessons_repository.applicability_notes, Platform only).
-- Idempotent.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  ('public.lesson_suggestion_decisions.reason_code', 'Reason',
   'Say why this lesson does not become a risk on this project. The PMO sees how often each lesson is dismissed, which shows lessons that need rewording or retiring.',
   '- Not relevant to this project: the lesson is about offshore suppliers and this project has none
- Already covered by a risk: the register already has a risk for late supplier delivery',
   NULL, 'A dismissed lesson leaves the list. Use Show dismissed to bring it back.', 'lessons_to_risks'),
  ('public.lesson_suggestion_decisions.note', 'Note',
   'Add a short explanation. A note is needed when the reason is Other.',
   '- Covered by the contract penalty clause
- Lesson applies to the second phase, not this one',
   NULL, NULL, 'lessons_to_risks'),
  ('public.lessons_to_risks_settings.max_suggestions', 'Number of suggestions',
   'The most lessons suggested on one project at a time. The best matches are shown first.',
   '- 10 for most organisations
- 5 when project managers want a short list',
   'A whole number from 1 to 50.', NULL, 'lessons_to_risks'),
  ('public.lessons_to_risks_settings.min_score', 'Minimum match',
   'How close a lesson must be to this project before it is suggested. Raise it to see fewer, closer lessons; lower it to see more.',
   '- 0.35 (the default)
- 0.5 for fewer, closer suggestions',
   'A number from 0 to 1.', NULL, 'lessons_to_risks'),
  ('public.lessons_to_risks_settings.promote_threshold', 'Suggest promoting after',
   'When a lesson has become a risk on this many projects, the Lesson reuse page suggests promoting it to an organisation lesson.',
   '- 3 (the default)
- 5 in a large organisation with many projects',
   'A whole number from 1 to 100.', NULL, 'lessons_to_risks'),
  ('public.lessons_to_risks_settings.prompt_after_create', 'Notice after a project is created',
   'Show a notice on a new project''s home page when earlier lessons match it, so the project manager reviews them early.',
   '- On for most organisations
- Off when the PMO reviews lessons with each project manager in person',
   NULL, 'The notice shows once per project, during its first 30 days.', 'lessons_to_risks'),
  ('public.corporate_lessons_repository.applicability_notes', 'When this lesson applies',
   'Say which projects this organisation lesson applies to, so project managers can judge it quickly when it is suggested.',
   '- Any project that relies on an outside courier or supplier
- Construction projects in the wet season',
   NULL, NULL, 'lessons_to_risks')
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title,
  purpose = EXCLUDED.purpose,
  examples = EXCLUDED.examples,
  format_notes = EXCLUDED.format_notes,
  extra_notes = EXCLUDED.extra_notes,
  module_code = EXCLUDED.module_code,
  is_active = TRUE,
  updated_at = NOW();

INSERT INTO public.field_help_aliases (alias_key, help_key)
VALUES
  ('sim.lesson_suggestion_decisions.reason_code', 'public.lesson_suggestion_decisions.reason_code'),
  ('sim.lesson_suggestion_decisions.note', 'public.lesson_suggestion_decisions.note'),
  ('sim.lessons_to_risks_settings.max_suggestions', 'public.lessons_to_risks_settings.max_suggestions'),
  ('sim.lessons_to_risks_settings.min_score', 'public.lessons_to_risks_settings.min_score'),
  ('sim.lessons_to_risks_settings.promote_threshold', 'public.lessons_to_risks_settings.promote_threshold'),
  ('sim.lessons_to_risks_settings.prompt_after_create', 'public.lessons_to_risks_settings.prompt_after_create')
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

DO $$ BEGIN RAISE NOTICE 'v1702_lessons_to_risks_field_help.sql completed'; END $$;
