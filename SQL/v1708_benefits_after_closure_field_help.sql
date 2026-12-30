-- =============================================================================
-- v1708 — v1368 Benefits after closure — field help (rule 76)
--   Handover step, record-a-measurement page, end / extend / send-back dialogs, reassign owner,
--   the Settings tab, and the Simulator practice benefit form.
--   Simulator keys map to the Platform rows through field_help_aliases. Planner reads the public rows.
--   The practice benefit form reuses public.benefits.* rows (new here; the Platform benefits form can
--   adopt them when next amended).
--   Examples follow rule 77 (role titles, no real names). Idempotent.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  -- ── Handover (closure form / Practice "Closing a project") ──────────────────
  ('public.benefit_aftercare.owner_user_id', 'Owner after closure',
   'The person who measures this benefit once the project has closed. They get reminders when a measurement is due and record it on My benefits. Pick someone who stays in the business after the project team leaves.',
   '- Head of Operations for a reduction in processing time
- Finance Manager for a saving in running costs',
   NULL, 'Owners do not need access to the closed project.', 'benefits_after_closure'),
  ('public.benefit_aftercare.tracking_frequency', 'Measure every',
   'How often the owner measures this benefit after closure. Each measurement sets the next due date this far ahead.',
   '- Monthly for a cost saving shown in the monthly accounts
- Quarterly for customer satisfaction surveys
- Only when asked, for a benefit measured once at a review',
   NULL, '"Only when asked" sends no reminders.', 'benefits_after_closure'),
  ('public.benefit_aftercare.next_due_date', 'First measurement due',
   'The date the owner should record the first measurement after closure. A reminder is sent before this date and on the day.',
   '- {example_date}
- The first month-end after go-live',
   'Shown as {date_format}. Not needed when the benefit is measured only when asked.', NULL, 'benefits_after_closure'),
  ('public.benefit_aftercare.review_by_date', 'Review tracking by',
   'The date by which the owner decides whether tracking can end. The owner is reminded on this date to end tracking or extend it.',
   '- 12 months after closure (the usual default)
- {example_date}',
   'Shown as {date_format}. Cannot be in the past or before the first measurement.', NULL, 'benefits_after_closure'),

  -- ── Record a measurement ────────────────────────────────────────────────────
  ('public.benefit_measurements.measurement_date', 'Measured on',
   'The date the figure applies to, not the date you type it in.',
   '- The last day of the month the figure covers
- {example_date}',
   'Shown as {date_format}. Cannot be in the future.', NULL, 'benefits_after_closure'),
  ('public.benefit_measurements.measurement_value', 'Value',
   'The figure measured for this benefit, in the benefit''s unit. It becomes the benefit''s current value.',
   '- 12500 for a monthly saving in {currency}
- 4.2 for an average customer rating out of 5',
   'Amounts accept shorthand: 10t becomes 10,000 and 3m becomes 3,000,000 when you press Enter.', NULL, 'benefits_after_closure'),
  ('public.benefit_measurements.data_quality', 'Data quality',
   'How far the figure can be trusted. The PMO uses it when judging whether a benefit was realised.',
   '- Good: taken from the finance system
- Fair: estimated from a sample',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefit_measurements.notes', 'Notes',
   'Anything that explains the figure: where it came from, or why it moved.',
   '- Taken from the month-end operations report
- Lower this month because of the public holiday',
   NULL, NULL, 'benefits_after_closure'),

  -- ── End / extend / send back ────────────────────────────────────────────────
  ('public.benefit_aftercare.proposed_status', 'Outcome',
   'Your view of how far the benefit was achieved. The PMO confirms it or sends it back.',
   '- Realised: the target was met
- Partly realised: some of the target was met
- Not realised: the benefit did not come',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefit_aftercare.closing_note', 'Closing note',
   'Explain the outcome so the PMO can confirm it without asking you.',
   '- Saving held at the target for six months in a row
- Demand fell, so the planned saving could not be reached',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefit_aftercare.decision_comment', 'Comment',
   'Say why you confirm the outcome or send it back. The owner sees this comment.',
   '- Confirmed: figures match the finance report
- Sent back: please add the last quarter''s measurement first',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefit_aftercare_events.reason', 'Reason for extending',
   'Say why tracking needs more time. The PMO sees the reason in the benefit''s history.',
   '- The saving only starts after the second phase goes live
- Two more quarters are needed to show the trend',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefit_aftercare.new_review_by_date', 'New review-by date',
   'The new date by which tracking should be reviewed. It must be later than the current one.',
   '- Six months after the current date
- {example_date}',
   'Shown as {date_format}.', NULL, 'benefits_after_closure'),

  -- ── Settings tab ────────────────────────────────────────────────────────────
  ('public.benefits_after_closure_settings.review_by_months', 'Review tracking after (months)',
   'How many months after closure the review-by date is set by default when benefits are handed over.',
   '- 12 (the default)
- 24 for benefits that build up slowly',
   'A whole number from 1 to 120.', NULL, 'benefits_after_closure'),
  ('public.benefits_after_closure_settings.lead_days', 'Remind owners before (days)',
   'How many days before a measurement is due the owner gets a reminder. A second reminder is sent on the day.',
   '- 7 (the default)
- 14 when figures take time to collect',
   'A whole number from 0 to 60. 0 sends only the reminder on the day.', NULL, 'benefits_after_closure'),
  ('public.benefits_after_closure_settings.escalation_days', 'Tell the PMO after (days)',
   'How many days after a missed due date the PMO is told the measurement is overdue.',
   '- 14 (the default)
- 30 for benefits measured quarterly',
   'A whole number from 1 to 120.', NULL, 'benefits_after_closure'),

  -- ── Benefit fields (Simulator practice benefit form) ────────────────────────
  ('public.benefits.benefit_name', 'Benefit name',
   'A short name for the improvement the project should bring.',
   '- Faster invoice processing
- Lower office running costs',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefits.benefit_description', 'Description',
   'What will improve, for whom, and how you will know.',
   '- Invoices are paid in 5 days instead of 12, measured from the finance system',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefits.benefit_category', 'Category',
   'The kind of value the benefit brings. Used to group benefits in reports.',
   '- Financial for a cost saving
- Customer for higher satisfaction scores',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefits.benefit_type', 'Type',
   'Whether the benefit can be counted. Quantifiable benefits have a baseline, target and measurements.',
   '- Quantifiable: hours saved per month
- Qualitative: staff feel better supported',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefits.measurement_unit', 'Unit',
   'The unit the benefit is measured in.',
   '- {currency} per month
- Days
- Percent',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefits.baseline_value', 'Baseline',
   'The figure before the project, to compare measurements against.',
   '- 12 days to pay an invoice
- 40000 in {currency} per month',
   'Amounts accept shorthand: 10t becomes 10,000 and 3m becomes 3,000,000.', NULL, 'benefits_after_closure'),
  ('public.benefits.target_value', 'Target',
   'The figure the benefit should reach.',
   '- 5 days to pay an invoice
- 30000 in {currency} per month',
   'Amounts accept shorthand: 10t becomes 10,000 and 3m becomes 3,000,000.', NULL, 'benefits_after_closure'),
  ('public.benefits.benefit_status', 'Status',
   'Where the benefit stands. Realised, Partly realised and Not realised are set when tracking ends.',
   '- Planned before the project delivers
- In progress while it is being measured',
   NULL, NULL, 'benefits_after_closure'),
  ('public.benefits.expected_realization_date', 'Expected by',
   'When the benefit should reach its target.',
   '- {example_date}
- Six months after go-live',
   'Shown as {date_format}.', NULL, 'benefits_after_closure')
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
  ('sim.benefit_aftercare.owner_user_id',       'public.benefit_aftercare.owner_user_id'),
  ('sim.benefit_aftercare.tracking_frequency',  'public.benefit_aftercare.tracking_frequency'),
  ('sim.benefit_aftercare.next_due_date',       'public.benefit_aftercare.next_due_date'),
  ('sim.benefit_aftercare.review_by_date',      'public.benefit_aftercare.review_by_date'),
  ('sim.benefit_aftercare.proposed_status',     'public.benefit_aftercare.proposed_status'),
  ('sim.benefit_aftercare.closing_note',        'public.benefit_aftercare.closing_note'),
  ('sim.benefit_aftercare.decision_comment',    'public.benefit_aftercare.decision_comment'),
  ('sim.benefit_aftercare.new_review_by_date',  'public.benefit_aftercare.new_review_by_date'),
  ('sim.benefit_aftercare_events.reason',       'public.benefit_aftercare_events.reason'),
  ('sim.practice_benefit_measurements.measurement_date',  'public.benefit_measurements.measurement_date'),
  ('sim.practice_benefit_measurements.measurement_value', 'public.benefit_measurements.measurement_value'),
  ('sim.practice_benefit_measurements.data_quality',      'public.benefit_measurements.data_quality'),
  ('sim.practice_benefit_measurements.notes',             'public.benefit_measurements.notes'),
  ('sim.practice_benefits.benefit_name',               'public.benefits.benefit_name'),
  ('sim.practice_benefits.benefit_description',        'public.benefits.benefit_description'),
  ('sim.practice_benefits.benefit_category',           'public.benefits.benefit_category'),
  ('sim.practice_benefits.benefit_type',               'public.benefits.benefit_type'),
  ('sim.practice_benefits.measurement_unit',           'public.benefits.measurement_unit'),
  ('sim.practice_benefits.baseline_value',             'public.benefits.baseline_value'),
  ('sim.practice_benefits.target_value',               'public.benefits.target_value'),
  ('sim.practice_benefits.benefit_status',             'public.benefits.benefit_status'),
  ('sim.practice_benefits.expected_realization_date',  'public.benefits.expected_realization_date'),
  ('sim.practice_benefits.owner_user_id',              'public.benefit_aftercare.owner_user_id'),
  ('sim.practice_benefits.tracking_frequency',         'public.benefit_aftercare.tracking_frequency'),
  ('sim.practice_benefits.practice_project_id',        'public.benefits.project_id')
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

DO $$ BEGIN RAISE NOTICE 'v1708_benefits_after_closure_field_help.sql completed'; END $$;
