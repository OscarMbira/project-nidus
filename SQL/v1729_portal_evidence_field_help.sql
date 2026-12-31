-- =============================================================================
-- v1729 — v1371 Client and donor portal with evidence — field help (rule 76)
--   Portal form (audience), guests (email, name, end date, source), evidence items (title, milestone, note, files),
--   shared risks / issues (summary), reports (kind, highlight report, PDF, title), PMO guest limits, and the guest
--   page (sign-in code, sign-off comment). The pages are shared (packages/ui/src/portalEvidence) and use public.*
--   keys in Platform and sim.* keys in the Simulator; the sim.* keys are aliases of the public rows.
--   Examples follow rule 77 (role titles, fictional organisations, .example emails). Idempotent. Run after v1728.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  -- ── Portal ──────────────────────────────────────────────────────────────────
  ('public.client_portals.audience', 'Audience',
   'Who the portal is for. It changes only the wording guests see: Client portals say "Client accepted" and "Invoices"; Donor portals say "Donor accepted", "Claims and invoices" and "Donor reports".',
   '- Client, for a delivery contract
- Donor, for a grant-funded programme',
   NULL, NULL, 'portal_evidence'),
  ('public.client_portals.sections', 'Visible sections',
   'The parts of the portal guests can open. Hidden sections are not sent to the guest page at all.',
   '- Overview, Milestones and Evidence on; Invoices off for a donor who is billed elsewhere',
   NULL,
   'Risks & issues shows only the items you share on the Risks & issues tab, with your own short summary.', 'portal_evidence'),

  -- ── Guests ──────────────────────────────────────────────────────────────────
  ('public.client_portal_guests.guest_email', 'Email',
   'Where the personal link and each sign-in code are sent. The guest needs no Nidus account.',
   '- client.director@company.example',
   NULL,
   'You are warned when the email belongs to your own organisation''s staff: guests are meant for people outside it.', 'portal_evidence'),
  ('public.client_portal_guests.guest_name', 'Name',
   'How the guest is shown on sign-offs and in the activity log.',
   '- Client Director
- Head of Grants, Example Foundation',
   NULL, NULL, 'portal_evidence'),
  ('public.client_portal_guests.expires_at', 'Access until',
   'The last day the personal link works. Renew it before then to keep the guest''s access.',
   '- {example_date}',
   'A date within your organisation''s maximum invitation length.',
   'Renewing sends a new personal link; the old one stops working.', 'portal_evidence'),
  ('public.client_portal_guests.source', 'Pick from',
   'Choose a project stakeholder or a client contact, or type an email yourself.',
   '- A stakeholder of this project with an email
- A contact of a client invoiced on this project',
   NULL, NULL, 'portal_evidence'),

  -- ── Evidence ────────────────────────────────────────────────────────────────
  ('public.portal_evidence_items.title', 'Title',
   'A short name for what the evidence shows. Guests see it on the portal and in the sign-off.',
   '- Site handover photos, Block A
- Signed test certificate, pump station',
   NULL, NULL, 'portal_evidence'),
  ('public.portal_evidence_items.milestone_id', 'Milestone',
   'The milestone this evidence supports. Only published evidence of the milestone is sent with its sign-off.',
   '- Foundations complete',
   NULL, NULL, 'portal_evidence'),
  ('public.portal_evidence_items.note', 'Note',
   'What the guest should look at, in a sentence or two.',
   '- Photos taken at handover; the snag list is closed (see the last photo)',
   NULL, NULL, 'portal_evidence'),
  ('public.portal_evidence_files.files', 'Files',
   'Upload files, or pick photos and attachments already on the project (field-capture photos and register attachments).',
   '- handover-block-a.jpg
- test-certificate.pdf',
   'Up to 25 MB a file.',
   'Guests can only open files of published evidence, through links that last 5 minutes.', 'portal_evidence'),

  -- ── Shared risks / issues ───────────────────────────────────────────────────
  ('public.portal_shared_items.client_summary', 'Summary for the guest',
   'What the guest reads about this risk or issue, in your own words. Nothing else of the record is shown.',
   '- Rain may delay roofing by a week; we have added a second crew to recover',
   'Up to 500 characters.', NULL, 'portal_evidence'),

  -- ── Reports ─────────────────────────────────────────────────────────────────
  ('public.portal_reports.kind', 'Report type',
   'A highlight report of the project (kept as it is now) or a PDF file you upload.',
   '- Highlight report for March
- Quarterly donor report (PDF)',
   NULL, 'Guests are emailed once when a report is published.', 'portal_evidence'),
  ('public.portal_reports.source_id', 'Highlight report',
   'The highlight report to publish. Guests see it as it is now; later edits to the report are not shown.',
   '- Highlight report, period ending 31 March',
   NULL, NULL, 'portal_evidence'),
  ('public.portal_reports.title', 'Title',
   'The name guests see in the Reports section.',
   '- Progress report, Q1
- Donor report, first half-year',
   NULL, NULL, 'portal_evidence'),
  ('public.portal_reports.file', 'PDF file',
   'The report file to publish.',
   '- q1-progress-report.pdf',
   'PDF, up to 25 MB.', NULL, 'portal_evidence'),

  -- ── PMO guest limits ────────────────────────────────────────────────────────
  ('public.portal_settings.invite_days_default', 'Invitation length (days)',
   'How long a new guest''s personal link works unless the project manager picks another date.',
   '- 90',
   'Whole days, up to the system maximum shown.', NULL, 'portal_evidence'),
  ('public.portal_settings.code_minutes', 'Code valid for (minutes)',
   'How long each emailed sign-in code works.',
   '- 10',
   'Whole minutes, from 5 up to the system maximum.', NULL, 'portal_evidence'),
  ('public.portal_settings.code_tries', 'Code tries',
   'Wrong codes allowed before the guest must ask for a new one.',
   '- 5',
   'From 3 up to the system maximum.', NULL, 'portal_evidence'),
  ('public.portal_settings.visit_hours', 'Visit length (hours)',
   'How long a guest stays signed in after entering a code.',
   '- 8',
   'Whole hours, up to the system maximum.', NULL, 'portal_evidence'),
  ('public.portal_settings.max_guests', 'Guests per portal',
   'The most active guests one portal can have.',
   '- 25',
   'Up to the system maximum.', NULL, 'portal_evidence'),
  ('public.portal_settings.reminder_working_days', 'Reminder after (working days)',
   'Guests are reminded once when a sign-off has waited this many working days.',
   '- 5',
   'From 1 to 30 working days.', NULL, 'portal_evidence'),

  -- ── Guest page ──────────────────────────────────────────────────────────────
  ('public.portal_guest_codes.code', 'Code',
   'The 6-digit code we just emailed you.',
   '- 481516',
   'Six digits. It works for a few minutes; ask for a new one if it runs out.', NULL, 'portal_evidence'),
  ('public.portal_signoffs.comment', 'Comment',
   'Why you accept or reject this milestone. The project manager reads it with your decision.',
   '- Accepted: handover photos and certificate match the contract
- Rejected: the snag list for Block A is still open',
   'Required.', NULL, 'portal_evidence')
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title,
  purpose = EXCLUDED.purpose,
  examples = EXCLUDED.examples,
  format_notes = EXCLUDED.format_notes,
  extra_notes = EXCLUDED.extra_notes,
  module_code = EXCLUDED.module_code,
  is_active = TRUE,
  updated_at = NOW();

-- Simulator keys.
INSERT INTO public.field_help_aliases (alias_key, help_key)
VALUES
  ('sim.client_portals.audience',                    'public.client_portals.audience'),
  ('sim.client_portals.sections',                    'public.client_portals.sections'),
  ('sim.client_portal_guests.guest_email',           'public.client_portal_guests.guest_email'),
  ('sim.client_portal_guests.guest_name',            'public.client_portal_guests.guest_name'),
  ('sim.client_portal_guests.expires_at',            'public.client_portal_guests.expires_at'),
  ('sim.client_portal_guests.source',                'public.client_portal_guests.source'),
  ('sim.portal_evidence_items.title',                'public.portal_evidence_items.title'),
  ('sim.portal_evidence_items.milestone_id',         'public.portal_evidence_items.milestone_id'),
  ('sim.portal_evidence_items.note',                 'public.portal_evidence_items.note'),
  ('sim.portal_evidence_files.files',                'public.portal_evidence_files.files'),
  ('sim.portal_shared_items.client_summary',         'public.portal_shared_items.client_summary'),
  ('sim.portal_reports.kind',                        'public.portal_reports.kind'),
  ('sim.portal_reports.source_id',                   'public.portal_reports.source_id'),
  ('sim.portal_reports.title',                       'public.portal_reports.title'),
  ('sim.portal_reports.file',                        'public.portal_reports.file'),
  ('sim.portal_signoffs.comment',                    'public.portal_signoffs.comment')
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

DO $$ BEGIN RAISE NOTICE 'v1729_portal_evidence_field_help.sql completed'; END $$;
