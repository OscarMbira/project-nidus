-- =============================================================================
-- v1672 — v1361 Migration Centre field help (+ aliases)
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
(
  'register:migration_centre:entity',
  'Import entity',
  'Choose which record type to import in this Migration Centre step.',
  E'- Risks\n- Contacts\n- Project Charter / Brief',
  'Only steps you can create appear as available.',
  NULL,
  'migration_centre'
),
(
  'register:migration_centre:duplicate_mode',
  'Duplicate handling',
  'What to do when a row matches an existing record (same natural key / display id).',
  E'- Insert only\n- Update existing\n- Skip duplicates',
  'Applies to the whole job.',
  NULL,
  'migration_centre'
),
(
  'register:migration_centre:source_file',
  'Source file',
  'Upload an Excel, CSV or JSON file that follows the downloadable template (or map columns on the next step).',
  E'- risks_import.xlsx\n- contacts_template.csv',
  'Templates include a Legend / data dictionary sheet or comment block.',
  NULL,
  'migration_centre'
),
(
  'register:migration_centre:fill_from_file',
  'Fill from file',
  'Upload a Word, PDF or Excel document so AI can propose field values for this structured PM document. Confirm before save; the original can be kept as an attachment.',
  E'- Project_Charter_draft.docx\n- Mandate_v1.pdf\n- Business_Case.xlsx',
  'Nothing is written until you confirm. PDF may need the AI path for text extract.',
  NULL,
  'migration_centre'
)
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title,
  purpose = EXCLUDED.purpose,
  examples = EXCLUDED.examples,
  format_notes = EXCLUDED.format_notes,
  module_code = EXCLUDED.module_code,
  is_active = TRUE,
  updated_at = NOW();

INSERT INTO public.field_help_aliases (alias_key, help_key)
VALUES
  ('sim.register:migration_centre:entity', 'register:migration_centre:entity'),
  ('sim.register:migration_centre:duplicate_mode', 'register:migration_centre:duplicate_mode'),
  ('sim.register:migration_centre:source_file', 'register:migration_centre:source_file'),
  ('sim.register:migration_centre:fill_from_file', 'register:migration_centre:fill_from_file')
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

DO $$ BEGIN RAISE NOTICE 'v1672_migration_centre_field_help.sql completed'; END $$;
