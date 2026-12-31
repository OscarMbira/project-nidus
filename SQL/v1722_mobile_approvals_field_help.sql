-- =============================================================================
-- v1722 — v1370 Approvals and updates on the move — field help (rule 76)
--   The approval decision (justification), Approval alerts (channels, mobile number, consent, code), the PMO
--   settings (WhatsApp / SMS switch, reminder days), and Quick update (project, RAG, note; quick issue / risk).
--   The pages are shared (packages/ui/src/mobileApprovals) and use public.* keys in Platform and sim.* keys in the
--   Simulator; the sim.* keys are aliases of the public rows.
--   Examples follow rule 77 (role titles, fictional numbers, no real names). Idempotent. Run after v1721.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  -- ── Deciding an approval ────────────────────────────────────────────────────
  ('public.mobile_approvals_decisions.justification', 'Justification',
   'Why you approve or reject. It is saved with the decision on the record and the requester can read it.',
   '- Within the stage tolerance; benefits unchanged
- Rejected: the cost is not covered by the change budget',
   'Required for both Approve and Reject.',
   'It has the same effect as deciding on the record''s own page.', 'mobile_approvals'),

  -- ── Approval alerts ─────────────────────────────────────────────────────────
  ('public.mobile_approvals_contacts.push_on', 'Phone notification',
   'A notification on your phone or computer when an approval is waiting for you, and when your own request is decided.',
   '- On, to hear about approvals between meetings',
   NULL,
   'Also switch phone notifications on for this device with the switch below. On an iPhone, add Nidus to your Home Screen first.', 'mobile_approvals'),
  ('public.mobile_approvals_contacts.email_on', 'Email',
   'An email when an approval is waiting for you, and when your own request is decided.',
   '- On, if you work mainly from your inbox',
   NULL, NULL, 'mobile_approvals'),
  ('public.mobile_approvals_contacts.whatsapp_on', 'WhatsApp',
   'A WhatsApp message when an approval is waiting for you, with a link to decide it. The message shows only the type, reference and project code.',
   '- "Approval needed: Change request CR-0007 (PRJ-01). Open: <link>"',
   NULL,
   'Needs a confirmed mobile number, your consent, and your organisation to have WhatsApp switched on. If a WhatsApp message fails, an SMS is sent instead when you allowed SMS.', 'mobile_approvals'),
  ('public.mobile_approvals_contacts.sms_on', 'SMS',
   'A text message when an approval is waiting for you, with a link to decide it. The message shows only the type, reference and project code.',
   '- "Approval needed: Timesheet TS-0042 (PRJ-01). Open: <link>"',
   NULL,
   'Needs a confirmed mobile number and your consent. Used when WhatsApp is off, or when a WhatsApp message fails.', 'mobile_approvals'),
  ('public.mobile_approvals_contacts.phone_e164', 'Mobile number',
   'The mobile number for WhatsApp and SMS approval messages. It is confirmed with a one-time code before anything is sent to it.',
   '- +44 20 7946 0123
- +971 4 555 0123',
   'Start with + and the country code.',
   'Changing the number withdraws your WhatsApp and SMS consent until you confirm the new one.', 'mobile_approvals'),
  ('public.mobile_approvals_contacts.consent', 'Consent',
   'Your own agreement to receive approval messages by WhatsApp or SMS on this number.',
   '- Tick it once when you first switch WhatsApp or SMS on',
   NULL,
   'You can withdraw it at any time by switching WhatsApp and SMS off or removing your number.', 'mobile_approvals'),
  ('public.mobile_approvals_codes.code', 'Code',
   'The 6-digit code sent to your mobile number, to show the number is yours.',
   '- 481516',
   'Six digits. It works for 10 minutes and allows 5 tries; send a new one if it runs out.',
   'In the Simulator the code is shown on screen instead of being sent.', 'mobile_approvals'),

  -- ── PMO settings ────────────────────────────────────────────────────────────
  ('public.mobile_approvals_settings.messaging_enabled', 'WhatsApp and SMS for approvals',
   'Lets people in your organisation choose WhatsApp or SMS for approval messages. Each person still confirms their number and gives their own consent.',
   '- On, when approvers travel and work mainly from their phones',
   NULL,
   'Messages count against the monthly allowance shown above. Switching it on asks you to accept the notice.', 'mobile_approvals'),
  ('public.mobile_approvals_settings.reminder_working_days', 'Reminder after (working days)',
   'How many working days an approval waits before its approver gets one reminder. After twice as many, the requester is told it is still waiting.',
   '- 2: reminded on day 2, requester told on day 4',
   'A whole number of working days (Monday to Friday).',
   NULL, 'mobile_approvals'),

  -- ── Quick update ────────────────────────────────────────────────────────────
  ('public.project_status_updates.project_id', 'Project',
   'The project the update is about. Only projects you are on are listed.',
   '- The project you are visiting on site today',
   NULL, NULL, 'mobile_approvals'),
  ('public.project_status_updates.rag', 'How is it going?',
   'A quick overall status: Green on track, Amber at risk, Red in trouble.',
   '- Amber: a supplier is a week late but the stage end date still holds',
   NULL,
   'The latest update starts the next highlight report.', 'mobile_approvals'),
  ('public.project_status_updates.note', 'Note',
   'One or two sentences on what changed and what happens next.',
   '- Steel delivery slipped to Friday; site team re-sequenced the roof work
- Testing finished early; go-live date unchanged',
   NULL, NULL, 'mobile_approvals'),
  ('public.mobile_approvals_quick_capture.kind', 'Kind',
   'Whether this is an issue (something that has happened) or a risk (something that might happen).',
   '- Issue: the crane failed its inspection today
- Risk: heavy rain forecast may stop the concrete pour',
   NULL, NULL, 'mobile_approvals'),
  ('public.mobile_approvals_quick_capture.title', 'Title',
   'A short name for the issue or risk, so it can be found and finished later.',
   '- Crane failed inspection
- Rain may stop the pour',
   NULL, NULL, 'mobile_approvals'),
  ('public.mobile_approvals_quick_capture.description', 'Short description',
   'What you saw and why it matters. Add the rest (owner, impact, response) later on the full form.',
   '- Inspector found a worn cable on the main hoist; lifting stopped until it is replaced',
   NULL, NULL, 'mobile_approvals')
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title,
  purpose = EXCLUDED.purpose,
  examples = EXCLUDED.examples,
  format_notes = EXCLUDED.format_notes,
  extra_notes = EXCLUDED.extra_notes,
  module_code = EXCLUDED.module_code,
  is_active = TRUE,
  updated_at = NOW();

-- Simulator keys (the shared pages use sim.* keys in the Simulator).
INSERT INTO public.field_help_aliases (alias_key, help_key)
VALUES
  ('sim.mobile_approvals_decisions.justification',      'public.mobile_approvals_decisions.justification'),
  ('sim.mobile_approvals_contacts.push_on',             'public.mobile_approvals_contacts.push_on'),
  ('sim.mobile_approvals_contacts.email_on',            'public.mobile_approvals_contacts.email_on'),
  ('sim.mobile_approvals_contacts.whatsapp_on',         'public.mobile_approvals_contacts.whatsapp_on'),
  ('sim.mobile_approvals_contacts.sms_on',              'public.mobile_approvals_contacts.sms_on'),
  ('sim.mobile_approvals_contacts.phone_e164',          'public.mobile_approvals_contacts.phone_e164'),
  ('sim.mobile_approvals_contacts.consent',             'public.mobile_approvals_contacts.consent'),
  ('sim.mobile_approvals_codes.code',                   'public.mobile_approvals_codes.code'),
  ('sim.practice_project_status_updates.project_id',    'public.project_status_updates.project_id'),
  ('sim.practice_project_status_updates.rag',           'public.project_status_updates.rag'),
  ('sim.practice_project_status_updates.note',          'public.project_status_updates.note'),
  ('sim.mobile_approvals_quick_capture.kind',           'public.mobile_approvals_quick_capture.kind'),
  ('sim.mobile_approvals_quick_capture.title',          'public.mobile_approvals_quick_capture.title'),
  ('sim.mobile_approvals_quick_capture.description',    'public.mobile_approvals_quick_capture.description')
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

DO $$ BEGIN RAISE NOTICE 'v1722_mobile_approvals_field_help.sql completed'; END $$;
