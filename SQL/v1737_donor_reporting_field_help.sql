-- =============================================================================
-- v1737 — v1372 Donor and grant reporting pack — field help (rule 76)
--   Grant set-up (grant, template, currencies, people, dates, indicators), report capture (indicator values, spend,
--   exchange rate, beneficiaries, narratives, risks, annexes), sign-off and correction, report templates, and the
--   organisation's donor reporting settings. The pages are shared (packages/ui/src/donorReporting) and use public.*
--   keys in Platform and sim.* keys in the Simulator; the sim.* keys are aliases of the public rows. Settings are
--   Platform only. Examples follow rule 77 (role titles, fictional organisations). Idempotent. Run after v1736.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  -- ── Grant set-up ────────────────────────────────────────────────────────────
  ('public.donor_grant_setups.grant_record_id', 'Grant',
   'The grant from this project''s Grants register that the reports are for. Its donor, title, reference and amount awarded come from that record.',
   '- The education grant from Example Foundation',
   NULL,
   'Each grant has one set-up. Add the grant to the Grants register first if it is not listed.', 'donor_reporting'),
  ('public.donor_grant_setups.template_id', 'Report template',
   'The donor''s report layout: which sections appear, in which order, how often reports are due and how many days after the period ends.',
   '- Quarterly narrative and financial report
- Six-monthly results report',
   NULL,
   'Your PMO keeps the templates. Changing the template affects reports started after the change.', 'donor_reporting'),
  ('public.donor_grant_setups.grant_currency', 'Grant currency',
   'The currency the donor awarded the grant in. Budgets and the financial tables in the report are shown in it.',
   '- EUR for a grant awarded in euros',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_grant_setups.spending_currency', 'Spending currency',
   'The currency the project spends in. When it differs from the grant currency, each report asks for the exchange rate used.',
   '- USD when the project pays its staff in dollars',
   NULL,
   'Use the same currency as the grant when there is no conversion.', 'donor_reporting'),
  ('public.donor_grant_setups.finance_approver', 'Finance approver',
   'The person who signs off the financial part of each report before it is approved.',
   '- Head of Finance',
   NULL,
   'Must be a member of the project. The same person cannot sign off both results and finance.', 'donor_reporting'),
  ('public.donor_grant_setups.grant_manager', 'Grant manager',
   'The person who receives the due and overdue reminders with the project manager.',
   '- Grants Officer',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_grant_setups.start_date', 'Grant start',
   'The first day of the grant agreement.',
   '- {example_date}',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_grant_setups.end_date', 'Grant end',
   'The last day of the grant agreement. Reporting periods stop here.',
   '- {example_date}',
   'On or after the grant start.', NULL, 'donor_reporting'),
  ('public.donor_grant_setups.first_period_start', 'First period starts',
   'The first day of the first reporting period. Later periods follow on at the template''s frequency.',
   '- The grant start date
- The first day of the next quarter',
   'Between the grant start and end.',
   'Each period''s due date is the period end plus the template''s days to submit; you can move a single due date later on the calendar.', 'donor_reporting'),
  ('public.donor_grant_indicators.indicator_record_id', 'Indicators reported',
   'The indicators from this project''s results framework that this donor wants in the report.',
   '- Children enrolled in school
- Teachers trained',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_grant_indicators.rollup', 'How periods add up',
   'How each period''s figure makes the to-date figure: added up each period (counts such as people trained), or the latest value (a rate or level).',
   '- Add up each period for "Teachers trained"
- Latest value for "Attendance rate"',
   NULL, NULL, 'donor_reporting'),

  -- ── Report capture ─────────────────────────────────────────────────────────
  ('public.donor_report_indicator_values.period_value', 'This period',
   'What was achieved for this indicator during the reporting period only. The to-date figure is worked out for you.',
   '- 120 teachers trained this quarter',
   'A number. Leave empty if nothing was measured this period.', NULL, 'donor_reporting'),
  ('public.donor_report_indicator_values.comment', 'Comment',
   'A short explanation for the donor, for example why progress is behind or ahead of plan.',
   '- Training moved to next quarter because of school holidays',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_report_spend_lines.period_spend', 'Spent this period',
   'What was spent on this budget line during the period, in the spending currency. It is converted to the grant currency with the report''s exchange rate.',
   '- 45,000 for staff costs',
   'An amount. You can type 45t for 45,000 or 1.2m for 1,200,000.', NULL, 'donor_reporting'),
  ('public.donor_report_spend_lines.variance_note', 'Variance note',
   'Why spending on this line is ahead of or behind the time elapsed. Required when the gap is larger than your organisation''s variance threshold.',
   '- Vehicle bought early to start field visits in the first quarter',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_reports.rate', 'Exchange rate',
   'How many units of the spending currency make one unit of the grant currency for this period.',
   '- 1.10 USD for 1 EUR',
   'A positive number. Set to 1 when both currencies are the same.', NULL, 'donor_reporting'),
  ('public.donor_reports.rate_reason', 'Rate source',
   'Where the exchange rate comes from, so the donor and auditors can check it.',
   '- Average bank rate for the quarter
- Rate on the day the donor''s payment was received',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_reports.beneficiaries', 'Beneficiaries',
   'The number of people reached during the period, split by women, men, girls and boys, and how many of them have a disability.',
   '- 300 women, 250 men, 410 girls, 390 boys; 35 with a disability',
   'Whole numbers. The total is added up for you.', NULL, 'donor_reporting'),
  ('public.donor_reports.narratives', 'Narrative',
   'The written part of the section, in your own words, for the donor.',
   '- Summary: enrolment rose in both districts; teacher training is one month behind plan',
   NULL,
   'The Simulator''s practice donor returns reports whose narratives are too short to be useful.', 'donor_reporting'),
  ('public.donor_reports.risk_notes', 'Risk note',
   'What the donor should know about this risk and what is being done about it. High risks from the project''s risk register are listed for you.',
   '- Rainy season may close roads to two schools; materials delivered in advance',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_reports.correction_reason', 'Reason for correction',
   'Why an approved report needs a corrected version. The donor sees the new version; the old one is kept and marked replaced.',
   '- Staff costs for March were posted to the wrong budget line',
   'Required.', NULL, 'donor_reporting'),
  ('public.donor_report_annexes.file_name', 'Annexes',
   'Supporting files sent with the report, such as photos, attendance lists or audited statements.',
   '- Training attendance list (PDF)
- Photos of the new classrooms',
   'Up to 20 files, each up to 25 MB.', NULL, 'donor_reporting'),
  ('public.donor_report_approvals.justification', 'Comment',
   'Why you approve or return this part of the report. The preparer reads it with your decision.',
   '- Approved: figures match the finance system for the quarter
- Returned: the variance note for travel is missing',
   'Required.', NULL, 'donor_reporting'),

  -- ── Templates ──────────────────────────────────────────────────────────────
  ('public.donor_report_templates.name', 'Template name',
   'A name that tells project managers which donor or format this template is for.',
   '- Example Foundation quarterly report',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_report_templates.description', 'Description',
   'When to use this template and anything special the donor asks for.',
   '- Use for all Example Foundation education grants; the donor wants beneficiaries split by age',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_report_templates.frequency_months', 'Report every (months)',
   'How long each reporting period is.',
   '- 3 for quarterly
- 6 for six-monthly',
   'Whole months, 1 to 12.', NULL, 'donor_reporting'),
  ('public.donor_report_templates.due_days', 'Days to submit',
   'How many days after a period ends the report is due.',
   '- 30',
   'Whole days, 1 to 120. Leave empty to use your organisation''s default.', NULL, 'donor_reporting'),
  ('public.donor_report_template_sections.label', 'Section heading',
   'The heading the donor sees for this section of the report.',
   '- Progress against results
- Financial summary',
   NULL, NULL, 'donor_reporting'),
  ('public.donor_report_template_sections.kind', 'Section type',
   'What the section holds: a written narrative, the results table, the financial table, beneficiaries, risks or annexes.',
   '- Narrative for "Lessons learned"
- Results for "Progress against results"',
   NULL,
   'Each type except narrative can appear only once in a template.', 'donor_reporting'),

  -- ── Organisation settings (Platform) ───────────────────────────────────────
  ('public.donor_reporting_settings.reminder_days_before', 'Remind before due (days)',
   'How many days before a report is due the project manager and grant manager are reminded.',
   '- 7',
   'Whole days, 1 to 60.', NULL, 'donor_reporting'),
  ('public.donor_reporting_settings.variance_threshold_pct', 'Variance threshold (%)',
   'How far a budget line''s spending may be from the time elapsed before a variance note is required.',
   '- 15: a line 40% spent when 25% of the time has passed needs a note',
   'Whole percent, 1 to 100.', NULL, 'donor_reporting'),
  ('public.donor_reporting_settings.due_days_after_period', 'Default days to submit',
   'The days to submit that new templates start with.',
   '- 30',
   'Whole days, 1 to 120.', NULL, 'donor_reporting')
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title,
  purpose = EXCLUDED.purpose,
  examples = EXCLUDED.examples,
  format_notes = EXCLUDED.format_notes,
  extra_notes = EXCLUDED.extra_notes,
  module_code = EXCLUDED.module_code,
  is_active = TRUE,
  updated_at = NOW();

-- Simulator keys (settings are Platform only).
INSERT INTO public.field_help_aliases (alias_key, help_key)
SELECT 'sim.' || substr(help_key, 8), help_key
FROM public.field_help
WHERE module_code = 'donor_reporting'
  AND help_key LIKE 'public.donor\_%'
  AND help_key NOT LIKE 'public.donor\_reporting\_settings.%'
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

DO $$ BEGIN RAISE NOTICE 'v1737_donor_reporting_field_help.sql completed'; END $$;
