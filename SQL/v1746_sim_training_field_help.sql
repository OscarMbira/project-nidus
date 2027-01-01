-- =============================================================================
-- v1746 — v1373 Simulator for training buyers — field help (rule 76)
--   Training team (name, seats, payment cycle), learner and instructor invitations, cohorts and assignments.
--   Simulator only, so the rows use sim.* keys directly (no Platform row to alias). Pages: packages/ui/src/simTraining.
--   Examples follow rule 77 (role titles, fictional organisations, .example addresses). Idempotent. Run after v1745.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  -- ── Team ────────────────────────────────────────────────────────────────────
  ('sim.team_subscriptions.team_name', 'Team name',
   'The name learners and instructors see on invitations, on My training and on certificates.',
   '- Example Training Academy spring programme
- Project Office graduate scheme',
   NULL,
   'Leave it empty to use "Training team". You can rename the team later.', 'sim_training_buyers'),
  ('sim.team_subscriptions.seat_limit', 'Seats',
   'How many learners can hold a seat at the same time. Each invitation uses a seat until you revoke it.',
   '- 25 for one class
- 5 more seats for late joiners',
   'Whole number. A new team needs the minimum shown on the page.',
   'Added seats are charged for the days left in the current period.', 'sim_training_buyers'),
  ('sim.team_subscriptions.billing_cycle', 'Pay',
   'Whether the team is paid every month or every year. Renewals use the same cycle.',
   '- Monthly for a short course
- Yearly for an ongoing programme',
   NULL, NULL, 'sim_training_buyers'),

  -- ── Invitations ─────────────────────────────────────────────────────────────
  ('sim.team_subscription_seats.invited_email', 'Learner email',
   'Where the invitation to join the team is sent. The learner joins with the link in it.',
   '- trainee.analyst@company.example',
   NULL,
   'The learner can join with any Simulator account; the email is only where the link is sent.', 'sim_training_buyers'),
  ('sim.team_subscription_seats.invited_name', 'Learner name',
   'The name instructors see until the learner signs in and their own profile name is used.',
   '- Trainee Analyst',
   NULL, NULL, 'sim_training_buyers'),
  ('sim.training_instructors.email', 'Instructor email',
   'Where the invitation to instruct this team is sent.',
   '- course.tutor@company.example',
   NULL,
   'Instructors see only the cohorts you give them. They do not use a seat.', 'sim_training_buyers'),
  ('sim.training_instructors.display_name', 'Instructor name',
   'The name shown on the team until the instructor accepts the invitation.',
   '- Course Tutor',
   NULL, NULL, 'sim_training_buyers'),

  -- ── Cohorts ─────────────────────────────────────────────────────────────────
  ('sim.training_cohorts.name', 'Cohort name',
   'A short name for a group of learners who train together, such as one intake or class.',
   '- Spring intake
- Graduate scheme, London',
   NULL,
   'Each cohort on a team needs its own name. A learner can be in more than one cohort.', 'sim_training_buyers'),
  ('sim.training_cohorts.description', 'Description',
   'What this cohort is for, so other instructors know.',
   '- New project coordinators starting in March',
   NULL, NULL, 'sim_training_buyers'),
  ('sim.training_cohorts.start_date', 'Starts',
   'The first day of the cohort''s training.',
   '- {example_date}',
   NULL, 'Shown on the cohort; it does not limit when learners can practise.', 'sim_training_buyers'),
  ('sim.training_cohorts.end_date', 'Ends',
   'The last day of the cohort''s training.',
   '- {example_date}',
   NULL, 'Cannot be before the start.', 'sim_training_buyers'),
  ('sim.training_cohorts.requires_confirmation', 'Instructor confirms certificates',
   'When ticked, a learner who qualifies for a certificate waits until an instructor confirms it with a comment. When not ticked, the Simulator issues it straight away.',
   '- Ticked for an assessed course
- Not ticked for self-paced practice',
   NULL, NULL, 'sim_training_buyers'),

  -- ── Assignments ─────────────────────────────────────────────────────────────
  ('sim.training_assignments.cohort_id', 'Cohort',
   'The cohort whose learners get this assignment. They are told when it is set.',
   '- Spring intake',
   NULL, 'Cannot be changed after the assignment is set.', 'sim_training_buyers'),
  ('sim.training_assignments.title', 'Title',
   'What learners see in their list of assignments.',
   '- Complete the risk management path
- Run the budget overrun scenario',
   NULL, NULL, 'sim_training_buyers'),
  ('sim.training_assignments.instructions', 'Instructions',
   'Anything learners should know before they start, such as what to focus on.',
   '- Play as Project Manager and log every risk you find.',
   NULL, NULL, 'sim_training_buyers'),
  ('sim.training_assignments.kind', 'Type',
   'A learning path is done when every module of it is completed. A scenario is done when the learner finishes a run of it scoring at least the pass mark.',
   '- Learning path
- Scenario',
   NULL, NULL, 'sim_training_buyers'),
  ('sim.training_assignments.path_id', 'Learning path',
   'The learning path learners must complete.',
   '- Foundations of project control',
   NULL, NULL, 'sim_training_buyers'),
  ('sim.training_assignments.scenario_id', 'Scenario',
   'The practice scenario learners must finish.',
   '- Budget overrun on a construction project',
   NULL, 'Only runs finished after the assignment is set count.', 'sim_training_buyers'),
  ('sim.training_assignments.role_id', 'Role to play',
   'The role learners should take in the scenario. Leave it as Any role to let them choose.',
   '- Project Manager',
   NULL, NULL, 'sim_training_buyers'),
  ('sim.training_assignments.due_date', 'Due',
   'The day the assignment should be done by. Learners are reminded before it and told when it is overdue.',
   '- {example_date}',
   NULL, 'A new due date cannot be in the past. Leave it empty for no due date.', 'sim_training_buyers'),
  ('sim.training_assignments.pass_mark', 'Pass mark (%)',
   'The run score a learner needs for the scenario to count as done.',
   '- 70',
   'Whole number, 1 to 100. Empty uses the Simulator''s default.', NULL, 'sim_training_buyers')
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title,
  purpose = EXCLUDED.purpose,
  examples = EXCLUDED.examples,
  format_notes = EXCLUDED.format_notes,
  extra_notes = EXCLUDED.extra_notes,
  module_code = EXCLUDED.module_code,
  is_active = TRUE,
  updated_at = NOW();

DO $$ BEGIN RAISE NOTICE 'v1746_sim_training_field_help.sql completed'; END $$;
