-- =============================================================================
-- v1717 — v1370 Approvals and updates on the move (module 5, 'mobile_approvals') — foundation
-- PRD: projectprd/v1370_approvals_on_the_move_PRD.md · Plan: projectplan/v1370_approvals_on_the_move_plan.md
--
--   public.mobile_approvals_settings     Admin defaults row (account_id NULL) + one row per organisation:
--                                        WhatsApp / SMS switch + notice acceptance (M5), reminder working days (M10)
--   public.mobile_approvals_provider     one row: message provider settings (M4). No secrets — the Twilio account
--                                        id and token are Edge Function secrets. Admin-only (Admin v288).
--   public.mobile_approvals_contacts     per person: channels (push / WhatsApp / SMS / email, M3), mobile number,
--                                        number confirmation and WhatsApp / SMS consent (M5)
--   public.mobile_approvals_codes        one-time number codes (hashed, 10 minutes, 5 tries)
--   public.mobile_approvals_messages     WhatsApp / SMS message log (status, provider id, fallback) — the only
--                                        channel that costs allowance (M7)
--   public.mobile_approvals_ledger       monthly WhatsApp / SMS allowance movements: messages and Admin top-ups (M7)
--   public.project_status_updates        quick status update: RAG + short note (M9); display ID (Admin rule)
--   sim.practice_project_status_updates  Simulator mirror
--   sim.mobile_approvals_contacts        Simulator practice channels / number (code shown on screen, M13)
--   sim.mobile_approvals_preview         Simulator phone preview: every message the real system would send (M13)
--
-- "Told once" markers (notified / reminded / still waiting / outcome / allowance warnings) use the existing
-- public.background_job_markers through public.bj_mark_once (v1592), not a new table.
-- Every table has row-level security on and no client grants except project_status_updates (read by anyone on the
-- project). Platform and Simulator use the SECURITY DEFINER functions in v1718 (rule 81).
-- Idempotent. Run order: v1717 → v1718 → v1719 → v1720 → v1721 → v1722 (field help) → Admin v288 → re-run v1251
-- → v1723 (tests, rolled back) → deploy Edge Functions background-job-worker and messaging-status (--no-verify-jwt).
-- =============================================================================

-- ── 1. Settings (M5, M10) ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.mobile_approvals_settings (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id             UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  messaging_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
  notice_accepted_by     UUID REFERENCES public.users(id) ON DELETE SET NULL,
  notice_accepted_at     TIMESTAMPTZ,
  reminder_working_days  INTEGER NOT NULL DEFAULT 2 CHECK (reminder_working_days BETWEEN 1 AND 20),
  updated_by             UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_admin       UUID,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_mobile_approvals_settings_notice CHECK (NOT messaging_enabled OR notice_accepted_at IS NOT NULL OR account_id IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_approvals_settings_account
  ON public.mobile_approvals_settings (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid));
INSERT INTO public.mobile_approvals_settings (account_id)
SELECT NULL
WHERE NOT EXISTS (SELECT 1 FROM public.mobile_approvals_settings WHERE account_id IS NULL);
COMMENT ON TABLE public.mobile_approvals_settings IS
  'v1370: Approvals on the move settings. Row with account_id NULL = system defaults (Admin, v288: reminder days); other rows = organisation (PMO admin: WhatsApp / SMS switch with notice, reminder days).';

-- ── 2. Provider settings (M4) — no secrets ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.mobile_approvals_provider (
  id                         INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  provider                   TEXT NOT NULL DEFAULT 'twilio' CHECK (provider IN ('twilio')),
  test_mode                  BOOLEAN NOT NULL DEFAULT TRUE,
  whatsapp_from              TEXT,
  sms_from                   TEXT,
  template_waiting           TEXT,
  template_reminder          TEXT,
  template_code              TEXT,
  status_callback_url        TEXT,
  updated_by_admin           UUID,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO public.mobile_approvals_provider (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
COMMENT ON TABLE public.mobile_approvals_provider IS
  'v1370: message provider settings (sender ids, approved WhatsApp template ids, test mode). Secrets (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN) are Edge Function secrets only. Written by Admin (v288).';

-- ── 3. People: channels, number, consent (M3, M5) ────────────────────────────
CREATE TABLE IF NOT EXISTS public.mobile_approvals_contacts (
  user_id              UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  push_on              BOOLEAN NOT NULL DEFAULT TRUE,
  email_on             BOOLEAN NOT NULL DEFAULT TRUE,
  whatsapp_on          BOOLEAN NOT NULL DEFAULT FALSE,
  sms_on               BOOLEAN NOT NULL DEFAULT FALSE,
  phone_e164           TEXT CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  phone_verified_at    TIMESTAMPTZ,
  whatsapp_consent_at  TIMESTAMPTZ,
  sms_consent_at       TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE public.mobile_approvals_contacts IS
  'v1370: how each person is told about approvals (M3) and their mobile number, confirmation and WhatsApp / SMS consent (M5).';

CREATE TABLE IF NOT EXISTS public.mobile_approvals_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  phone_e164  TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  tries       INTEGER NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mobile_approvals_codes_user ON public.mobile_approvals_codes (user_id, created_at DESC);

-- ── 4. WhatsApp / SMS message log and allowance ledger (M4, M7) ──────────────
CREATE TABLE IF NOT EXISTS public.mobile_approvals_messages (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id           UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id              UUID REFERENCES public.users(id) ON DELETE SET NULL,
  channel              TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms')),
  kind                 TEXT NOT NULL CHECK (kind IN ('waiting', 'reminder', 'code')),
  item_type            TEXT,
  item_id              UUID,
  to_number            TEXT NOT NULL,
  body                 TEXT NOT NULL,
  template_vars        JSONB NOT NULL DEFAULT '{}'::jsonb,
  status               TEXT NOT NULL DEFAULT 'queued'
                       CHECK (status IN ('queued', 'sent', 'delivered', 'failed', 'test')),
  provider_message_id  TEXT,
  error                TEXT,
  fallback_of          UUID REFERENCES public.mobile_approvals_messages(id) ON DELETE SET NULL,
  fallback_queued      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at              TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mobile_approvals_messages_account ON public.mobile_approvals_messages (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_approvals_messages_provider ON public.mobile_approvals_messages (provider_message_id)
  WHERE provider_message_id IS NOT NULL;
COMMENT ON TABLE public.mobile_approvals_messages IS
  'v1370: WhatsApp / SMS messages (M3, M6). Push and email go through the job queue / email outbox and use no allowance.';

CREATE TABLE IF NOT EXISTS public.mobile_approvals_ledger (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  month       DATE NOT NULL CHECK (month = date_trunc('month', month)::DATE),
  kind        TEXT NOT NULL CHECK (kind IN ('message', 'topup')),
  delta       INTEGER NOT NULL,
  message_id  UUID REFERENCES public.mobile_approvals_messages(id) ON DELETE SET NULL,
  reason      TEXT,
  admin_id    UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_mobile_approvals_ledger_sign CHECK ((kind = 'message' AND delta = -1) OR (kind = 'topup' AND delta > 0))
);
CREATE INDEX IF NOT EXISTS idx_mobile_approvals_ledger_month ON public.mobile_approvals_ledger (account_id, month);
COMMENT ON TABLE public.mobile_approvals_ledger IS
  'v1370: monthly WhatsApp / SMS allowance movements per organisation: one row per message (-1) and per Admin top-up (+n, reason, audited in Admin).';

-- ── 5. Quick status updates (M8, M9) ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.project_status_updates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status_reference  TEXT NOT NULL DEFAULT '',
  project_id        UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  rag               TEXT NOT NULL CHECK (rag IN ('green', 'amber', 'red')),
  note              TEXT NOT NULL CHECK (char_length(btrim(note)) BETWEEN 1 AND 1000),
  created_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted        BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at        TIMESTAMPTZ,
  deleted_by        UUID REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_project_status_updates_project ON public.project_status_updates (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_status_updates_reference ON public.project_status_updates (status_reference);
COMMENT ON TABLE public.project_status_updates IS
  'v1370: quick project status updates from the phone (RAG + short note). History on the project; the latest is offered as the start of the next highlight report.';

CREATE TABLE IF NOT EXISTS sim.practice_project_status_updates (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status_reference     TEXT NOT NULL DEFAULT '',
  practice_project_id  UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  rag                  TEXT NOT NULL CHECK (rag IN ('green', 'amber', 'red')),
  note                 TEXT NOT NULL CHECK (char_length(btrim(note)) BETWEEN 1 AND 1000),
  created_by           UUID,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted           BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at           TIMESTAMPTZ,
  deleted_by           UUID
);
CREATE INDEX IF NOT EXISTS idx_sim_practice_project_status_updates_project ON sim.practice_project_status_updates (practice_project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_practice_project_status_updates_reference ON sim.practice_project_status_updates (status_reference);

-- ── 6. Simulator: practice channels and the phone preview (M13) ──────────────
CREATE TABLE IF NOT EXISTS sim.mobile_approvals_contacts (
  user_id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  push_on              BOOLEAN NOT NULL DEFAULT TRUE,
  email_on             BOOLEAN NOT NULL DEFAULT TRUE,
  whatsapp_on          BOOLEAN NOT NULL DEFAULT TRUE,
  sms_on               BOOLEAN NOT NULL DEFAULT FALSE,
  phone_e164           TEXT CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  phone_verified_at    TIMESTAMPTZ,
  whatsapp_consent_at  TIMESTAMPTZ,
  sms_consent_at       TIMESTAMPTZ,
  pending_code         TEXT,
  pending_phone        TEXT,
  pending_expires_at   TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sim.mobile_approvals_preview (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  practice_project_id  UUID REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  channel              TEXT NOT NULL CHECK (channel IN ('push', 'whatsapp', 'sms', 'email')),
  kind                 TEXT NOT NULL CHECK (kind IN ('waiting', 'reminder', 'still_waiting', 'outcome', 'no_approver', 'code')),
  item_type            TEXT,
  item_id              UUID,
  title                TEXT,
  body                 TEXT NOT NULL,
  link                 TEXT,
  read_at              TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sim_mobile_approvals_preview_user ON sim.mobile_approvals_preview (user_id, created_at DESC);
COMMENT ON TABLE sim.mobile_approvals_preview IS
  'v1370: Simulator phone preview (M13) — every message the real system would have sent, per channel. Nothing leaves Nidus; no allowance used.';

-- ── 7. Row-level security and grants (rule 81) ───────────────────────────────
ALTER TABLE public.mobile_approvals_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_approvals_provider ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_approvals_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_approvals_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_approvals_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_approvals_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_status_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.practice_project_status_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.mobile_approvals_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.mobile_approvals_preview ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.mobile_approvals_settings', 'public.mobile_approvals_provider', 'public.mobile_approvals_contacts',
    'public.mobile_approvals_codes', 'public.mobile_approvals_messages', 'public.mobile_approvals_ledger',
    'public.project_status_updates', 'sim.practice_project_status_updates',
    'sim.mobile_approvals_contacts', 'sim.mobile_approvals_preview'
  ] LOOP
    EXECUTE format('REVOKE ALL ON %s FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON %s TO service_role', t);
  END LOOP;
END $$;

-- Status updates: read by anyone on the project; written only through v1720 functions.
GRANT SELECT ON public.project_status_updates TO authenticated;
GRANT SELECT ON sim.practice_project_status_updates TO authenticated;
DROP POLICY IF EXISTS project_status_updates_select ON public.project_status_updates;
CREATE POLICY project_status_updates_select ON public.project_status_updates FOR SELECT TO authenticated
  USING (NOT is_deleted AND project_id IN (SELECT public.auth_user_accessible_project_ids()));
DROP POLICY IF EXISTS practice_project_status_updates_select ON sim.practice_project_status_updates;
CREATE POLICY practice_project_status_updates_select ON sim.practice_project_status_updates FOR SELECT TO authenticated
  USING (NOT is_deleted AND practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()));

-- ── 8. Display IDs (rules 16.1 / 16.2; Admin rules seeded by Admin SQL v288) ─
DROP TRIGGER IF EXISTS trg_project_status_updates_display_id ON public.project_status_updates;
CREATE TRIGGER trg_project_status_updates_display_id
  AFTER INSERT ON public.project_status_updates
  FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id('public.project_status_updates', 'status_reference');

DROP TRIGGER IF EXISTS trg_sim_practice_project_status_updates_display_id ON sim.practice_project_status_updates;
CREATE TRIGGER trg_sim_practice_project_status_updates_display_id
  AFTER INSERT ON sim.practice_project_status_updates
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.practice_project_status_updates', 'status_reference');

-- ── 9. Retention: message log and codes (v1352 housekeeping) ─────────────────
INSERT INTO public.retention_targets (table_schema, table_name, date_column, retain_days, is_active, status_column, status_values, notes) VALUES
  ('public', 'mobile_approvals_codes', 'created_at', 30, TRUE, NULL, NULL, 'One-time number codes (v1370); used or expired within minutes.'),
  ('public', 'mobile_approvals_messages', 'created_at', 365, TRUE, NULL, NULL, 'WhatsApp / SMS message log (v1370, M7).'),
  ('sim', 'mobile_approvals_preview', 'created_at', 180, TRUE, NULL, NULL, 'Simulator phone preview messages (v1370, M13).')
ON CONFLICT DO NOTHING;

-- ── 10. Registry (Database Table Registration Rule) ──────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('mobile_approvals_settings', 'v1370 Approvals on the move: Admin defaults and organisation settings (WhatsApp / SMS switch with notice, reminder working days)', true, true),
  ('mobile_approvals_provider', 'v1370 Approvals on the move: message provider settings (sender ids, template ids, test mode; no secrets)', true, true),
  ('mobile_approvals_contacts', 'v1370 Approvals on the move: each person''s channels, mobile number, confirmation and WhatsApp / SMS consent (public and sim)', true, true),
  ('mobile_approvals_codes', 'v1370 Approvals on the move: one-time mobile number confirmation codes (hashed)', true, true),
  ('mobile_approvals_messages', 'v1370 Approvals on the move: WhatsApp / SMS message log', true, true),
  ('mobile_approvals_ledger', 'v1370 Approvals on the move: monthly WhatsApp / SMS allowance movements (messages and Admin top-ups)', true, true),
  ('project_status_updates', 'v1370 Quick project status updates (RAG and short note) with display ID', false, true),
  ('practice_project_status_updates', 'v1370 Simulator: quick practice project status updates (RAG and short note) with display ID', false, true),
  ('mobile_approvals_preview', 'v1370 Simulator phone preview of approval messages (no message leaves Nidus)', true, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

DO $$ BEGIN RAISE NOTICE 'v1717_mobile_approvals_foundation.sql completed'; END $$;
