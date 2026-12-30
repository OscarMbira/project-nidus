-- =============================================================================
-- v1694 — v1365 Early warning — field help (rule 76) for the thresholds form and the acknowledgement note.
-- Simulator keys map to the Platform rows through field_help_aliases. Planner reads the public rows.
-- Idempotent.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  ('public.early_warning_thresholds.is_enabled', 'Check this signal',
   'Turn a signal off when it does not fit how this project or organisation works. A switched-off signal is not measured and its open warning closes.',
   '- On for most projects
- Off for "Forecast cost over budget" on an internal project with no budget',
   NULL, NULL, 'early_warning'),
  ('public.early_warning_thresholds.watch_value', 'Watch at',
   'The value at which this signal shows Watch. Leave blank to use the value above it (organisation, then system).',
   '- 10 (working days of float)
- 5 (% late against baseline)',
   'For float, CPI and SPI a lower value is worse; for the other signals a higher value is worse.', NULL, 'early_warning'),
  ('public.early_warning_thresholds.at_risk_value', 'At risk at',
   'The value at which this signal shows At risk. It must be on the worse side of the Watch value. Leave blank to use the value above it.',
   '- 3 (working days of float)
- 15 (% late against baseline)',
   NULL, NULL, 'early_warning'),
  ('public.early_warning_warnings.acknowledgement_note', 'What is being done',
   'Say what is being done about this warning. The warning stays visible and still counts for the project level, but sends no more notifications.',
   '- Re-planning the design milestone with the sponsor on Friday
- Two extra testers join next week to recover the float',
   NULL, 'The note is kept for the PMO and shown on the Audit details tab.', 'early_warning')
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
  ('sim.early_warning_thresholds.is_enabled', 'public.early_warning_thresholds.is_enabled'),
  ('sim.early_warning_thresholds.watch_value', 'public.early_warning_thresholds.watch_value'),
  ('sim.early_warning_thresholds.at_risk_value', 'public.early_warning_thresholds.at_risk_value'),
  ('sim.early_warning_warnings.acknowledgement_note', 'public.early_warning_warnings.acknowledgement_note')
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

DO $$ BEGIN RAISE NOTICE 'v1694_early_warning_field_help.sql completed'; END $$;
