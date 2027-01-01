-- =============================================================================
-- v1754 — v1374 Accounting export — field help (rule 76)
--   Accounting page (connections, mapping, read times, files), a project's ledger section, a client's ledger
--   contact, and the Simulator practice ledger. Pages: packages/ui/src/accounting.
--   Platform rows use public.* keys; the Simulator copies of shared fields alias them; practice-ledger fields are
--   Simulator only and use sim.* keys directly. Examples follow rule 77. Idempotent. Run after v1753.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  -- ── Connections ───────────────────────────────────────────────────────────
  ('public.ledger_connections.name', 'Connection name',
   'The name people see when they choose which ledger a project sends to.',
   '- Head office ledger
- Example Freight Ltd (Dubai)',
   NULL,
   'Each connection in the organisation needs its own name.', 'accounting_export'),
  ('public.ledger_connections.provider', 'Ledger',
   'Where invoices go. Xero and Sage are sent automatically once you sign in; File export gives you a file that any other ledger can import.',
   '- Xero for the UK company
- File export for a ledger with no live connection',
   NULL,
   'After adding Xero or Sage, choose Connect and sign in to that ledger.', 'accounting_export'),
  ('public.ledger_connections.is_default', 'Default ledger',
   'Projects that have not chosen a ledger send their invoices here.',
   '- Tick it for the ledger most projects use',
   NULL,
   'Only one connection can be the default. Changing it affects only records not sent yet.', 'accounting_export'),

  -- ── Mapping ───────────────────────────────────────────────────────────────
  ('public.ledger_mappings.tax_code', 'Ledger tax code',
   'The ledger''s tax rate to use for invoice lines with this Nidus tax code.',
   '- Standard rate 20% → the ledger''s "20% (VAT on Income)"
- Lines without a tax code → the ledger''s "No VAT"',
   NULL,
   'Every tax code, and "Lines without a tax code", needs a match before anything is sent.', 'accounting_export'),
  ('public.ledger_mappings.line_type', 'Revenue account',
   'The ledger''s income account for this kind of invoice line.',
   '- Time lines → 4000 Sales — services
- Expense lines → 4010 Recharged expenses',
   NULL,
   'A project can use its own revenue account instead; set it on the project''s billing settings.', 'accounting_export'),
  ('public.ledger_mappings.journal_debit', 'Account to debit',
   'Internal recharges are sent as journals. This is the account charged in the department that received the work.',
   '- 6900 Internal recharges cost',
   NULL,
   'Needed only when you invoice an internal client.', 'accounting_export'),
  ('public.ledger_mappings.journal_credit', 'Account to credit',
   'The account credited in the department that did the work when an internal recharge is sent.',
   '- 4900 Internal recharges income',
   NULL,
   'Needed only when you invoice an internal client.', 'accounting_export'),

  -- ── Read times ────────────────────────────────────────────────────────────
  ('public.accounting_settings.payment_read_hours', 'Read payments every',
   'How often Nidus asks the ledger for payments on invoices it sent.',
   '- 4 hours (the system default)
- 1 hour near the month end',
   'Whole hours from 1 to 24.',
   'Refresh now reads straight away whenever you need it.', 'accounting_export'),
  ('public.accounting_settings.spend_read_hour', 'Read actual costs at',
   'The hour of the day, in the organisation''s time zone, when actual costs are read from the ledger.',
   '- 02:00 so the figures are ready in the morning',
   'An hour from 0 to 23.',
   NULL, 'accounting_export'),

  -- ── Project ledger ────────────────────────────────────────────────────────
  ('public.project_ledger_settings.connection_id', 'Ledger',
   'Which ledger this project''s invoices and credit notes go to.',
   '- The organisation default
- The Dubai office ledger for a Dubai client',
   NULL,
   'Changing it affects only records not sent yet. A credit note always follows its invoice.', 'accounting_export'),
  ('public.project_ledger_settings.tracking_code', 'Tracking code',
   'The ledger''s project or tracking category for this project. Invoice lines are tagged with it, and spend tagged with it is read back as actual costs.',
   '- PRJ-0042 Example Roads Authority upgrade',
   NULL,
   'Without a tracking code no actual costs are read for this project.', 'accounting_export'),
  ('public.project_ledger_settings.revenue_account_override', 'Revenue account for this project',
   'Use one income account for every line of this project instead of the mapping by line type.',
   '- 4050 Sales — consulting projects',
   NULL,
   'Leave it empty to use the mapping.', 'accounting_export'),

  -- ── Client ledger contact ─────────────────────────────────────────────────
  ('public.client_ledger_links.ledger_contact_id', 'Ledger contact',
   'The contact in the ledger that this client''s invoices are sent to.',
   '- Example Freight Ltd (the one with the London address)',
   NULL,
   'Usually found or created automatically. You choose only when the ledger has several contacts with the same name.', 'accounting_export'),

  -- ── Files ─────────────────────────────────────────────────────────────────
  ('public.accounting_export_batches.date_from', 'From',
   'The first invoice or credit note date to include.',
   '- The first day of last month',
   'Date in your organisation''s date format ({example_date}).',
   NULL, 'accounting_export'),
  ('public.accounting_export_batches.date_to', 'To',
   'The last invoice or credit note date to include.',
   '- The last day of last month',
   'Date in your organisation''s date format ({example_date}). At most two years after From.',
   NULL, 'accounting_export'),
  ('public.accounting_export_batches.project_id', 'Project',
   'Only this project''s invoices and credit notes. Leave it empty for the whole organisation.',
   '- Empty for the month-end file',
   NULL, NULL, 'accounting_export'),
  ('public.accounting_export_batches.include_exported', 'Include already exported',
   'Also include invoices and credit notes that were in an earlier file.',
   '- Tick it to rebuild a whole month after an import went wrong',
   NULL,
   'Left empty, each document is exported once, so it is never imported twice.', 'accounting_export'),
  ('public.accounting_export_batches.file_format', 'File type',
   'Excel and CSV open in spreadsheets and most ledger import screens; JSON is for other systems.',
   '- Excel for review before import
- CSV for the ledger''s import screen',
   NULL,
   'Every file starts with a legend describing each column.', 'accounting_export'),

  -- ── Simulator practice ledger ─────────────────────────────────────────────
  ('sim.ae_practice_contacts.name', 'Contact name',
   'A customer in the practice ledger. Add one with the same name as a client to practise choosing the right contact.',
   '- Example Freight Ltd',
   NULL, NULL, 'accounting_export'),
  ('sim.ae_practice_payments.amount', 'Amount paid',
   'How much the practice customer paid against this invoice, in the ledger''s currency.',
   '- 1,200.00
- 5k',
   'Type 5k for 5,000 or 2m for 2,000,000.',
   'It cannot be more than what is still owed.', 'accounting_export'),
  ('sim.ae_practice_payments.paid_on', 'Paid on',
   'The date the payment arrived.',
   '- Today',
   'Date in your organisation''s date format ({example_date}).',
   NULL, 'accounting_export'),
  ('sim.ae_practice_payments.reference', 'Payment reference',
   'The bank or remittance reference, shown on the invoice''s payments.',
   '- BACS 4471',
   NULL, NULL, 'accounting_export'),
  ('sim.ae_practice_spend.tracking_code', 'Project tracking code',
   'The practice project this cost belongs to. Costs are read and added to that project''s actual costs.',
   '- The code of your practice project',
   NULL, NULL, 'accounting_export'),
  ('sim.ae_practice_spend.account_name', 'Cost account',
   'The ledger account the cost was posted to; it becomes the category of the actual cost.',
   '- 5100 Subcontractors
- 5200 Travel',
   NULL, NULL, 'accounting_export'),
  ('sim.ae_practice_spend.spent_on', 'Date',
   'The date of the cost in the ledger.',
   '- The supplier invoice date',
   'Date in your organisation''s date format ({example_date}).',
   NULL, 'accounting_export'),
  ('sim.ae_practice_spend.amount', 'Amount',
   'The cost, without tax.',
   '- 750
- 12k',
   'Type 12k for 12,000 or 2m for 2,000,000.',
   NULL, 'accounting_export'),
  ('sim.ae_practice_spend.description', 'Description',
   'What the cost was for. It becomes the description of the actual cost.',
   '- Site survey by Example Surveys Ltd',
   NULL, NULL, 'accounting_export')
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title, purpose = EXCLUDED.purpose, examples = EXCLUDED.examples, format_notes = EXCLUDED.format_notes,
  extra_notes = EXCLUDED.extra_notes, module_code = EXCLUDED.module_code, is_active = TRUE, updated_at = NOW();

-- Simulator copies of the shared fields read the Platform rows.
INSERT INTO public.field_help_aliases (alias_key, help_key)
SELECT replace(help_key, 'public.', 'sim.'), help_key FROM public.field_help
 WHERE help_key LIKE 'public.ledger_mappings.%' OR help_key LIKE 'public.project_ledger_settings.%'
    OR help_key LIKE 'public.client_ledger_links.%' OR help_key LIKE 'public.accounting_export_batches.%'
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

SELECT count(*) AS help_rows FROM public.field_help WHERE module_code = 'accounting_export';
SELECT count(*) AS aliases FROM public.field_help_aliases WHERE help_key LIKE 'public.ledger_%' OR help_key LIKE 'public.project_ledger_%'
    OR help_key LIKE 'public.client_ledger_%' OR help_key LIKE 'public.accounting_export_%';

DO $$ BEGIN RAISE NOTICE 'v1754_accounting_export_field_help.sql completed'; END $$;
