-- =============================================================================
-- v1724 — v1371 Client and donor portal with evidence (module 6, 'portal_evidence') — foundation
-- PRD: projectprd/v1371_client_donor_portal_evidence_PRD.md · Plan: projectplan/v1371_client_donor_portal_evidence_plan.md
--
-- Builds on the v963 client portal (SQL v644 public, v963h sim — P1):
--   client_portal_configs     + audience (client | donor, P7)
--   client_portal_guests      + status, revoked_at / by, source (stakeholder / contact), last visit, invite sent (P2, P15)
--   client_portal_sessions    + visit token hash, expiry, end reason (public only: guests sign in on Platform, P2)
-- New:
--   public.portal_text_catalogue      sections and Client / Donor wording (rule 25.1; system data)
--   public.portal_settings            Admin defaults row (account_id NULL) + organisation rows (P8, P9)
--   public.portal_guest_codes         6-digit sign-in codes (hashed, minutes and tries from settings)
--   public|sim.portal_evidence_items  evidence items: draft / published, by milestone (P6, P10); display ID
--   public|sim.portal_evidence_files  files of an item: uploaded or picked (field-capture photo, register attachment)
--   public|sim.portal_signoffs        milestone sign-offs: waiting / accepted / rejected / withdrawn + evidence
--                                     snapshot (P4, P5); display ID
--   public|sim.portal_shared_items    risks / issues shared with a portal, with a client summary (P3)
--   public|sim.portal_reports         published reports: a highlight report snapshot or a PDF file (P7)
--   public.portal_activity            what guests did (sign-ins, files, reports, decisions) — 12 months (P13)
--   Storage bucket portal-evidence    private; path <platform|simulator>/<project_id>/<item_id>/<file>
--
-- Security (rule 81): guests never sign in to Supabase; they reach data only through the portal_guest_* functions
-- (v1725). The team uses the portal_* functions (v1726). New tables have no client grants. The four v963 tables get
-- organisation-scoped rules here: configs and sections readable by the project's members and changed only by its
-- project manager or a PMO admin of the organisation; guests and sessions only through functions.
-- Idempotent. Run order: v1724 → v1725 → v1726 → v1727 → v1728 → v1729 (field help) → Admin v289 → re-run v1251
-- → v1730 (tests, rolled back) → deploy Edge Function portal-file (--no-verify-jwt) and background-job-worker.
-- =============================================================================

-- ── 0. Who manages a project's portal (P10) ─────────────────────────────────
-- Projects the reader manages: their own projects as project manager, plus every project of an organisation
-- where they are a PMO admin. A set helper (computed once per query, rule 81).
CREATE OR REPLACE FUNCTION public.pe_manager_project_ids()
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT p.id FROM public.projects p
   WHERE p.project_manager_user_id IS NOT NULL
     AND p.project_manager_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid() LIMIT 1)
  UNION
  SELECT x FROM public.auth_user_pmo_admin_project_ids() x;
$$;
REVOKE ALL ON FUNCTION public.pe_manager_project_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pe_manager_project_ids() TO authenticated, service_role;

-- ── 1. v963 tables: new columns ──────────────────────────────────────────────
ALTER TABLE public.client_portal_configs ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'client';
ALTER TABLE sim.client_portal_configs ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'client';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_client_portal_configs_audience') THEN
    ALTER TABLE public.client_portal_configs ADD CONSTRAINT chk_client_portal_configs_audience CHECK (audience IN ('client', 'donor'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_sim_client_portal_configs_audience') THEN
    ALTER TABLE sim.client_portal_configs ADD CONSTRAINT chk_sim_client_portal_configs_audience CHECK (audience IN ('client', 'donor'));
  END IF;
END $$;

DO $$
DECLARE
  s TEXT;
BEGIN
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP
    EXECUTE format('ALTER TABLE %I.client_portal_guests ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT ''active''', s);
    EXECUTE format('ALTER TABLE %I.client_portal_guests ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ', s);
    EXECUTE format('ALTER TABLE %I.client_portal_guests ADD COLUMN IF NOT EXISTS revoked_by UUID', s);
    EXECUTE format('ALTER TABLE %I.client_portal_guests ADD COLUMN IF NOT EXISTS stakeholder_id UUID', s);
    EXECUTE format('ALTER TABLE %I.client_portal_guests ADD COLUMN IF NOT EXISTS contact_id UUID', s);
    EXECUTE format('ALTER TABLE %I.client_portal_guests ADD COLUMN IF NOT EXISTS last_visit_at TIMESTAMPTZ', s);
    EXECUTE format('ALTER TABLE %I.client_portal_guests ADD COLUMN IF NOT EXISTS invite_sent_at TIMESTAMPTZ', s);
    EXECUTE format('ALTER TABLE %I.client_portal_guests ADD COLUMN IF NOT EXISTS is_practice_client BOOLEAN NOT NULL DEFAULT FALSE', s);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_client_portal_guests_status') THEN
    ALTER TABLE public.client_portal_guests ADD CONSTRAINT chk_client_portal_guests_status CHECK (status IN ('active', 'revoked'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_sim_client_portal_guests_status') THEN
    ALTER TABLE sim.client_portal_guests ADD CONSTRAINT chk_sim_client_portal_guests_status CHECK (status IN ('active', 'revoked'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_client_portal_guests_portal ON public.client_portal_guests (portal_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_client_portal_guests_token ON public.client_portal_guests (access_token_hash);
CREATE INDEX IF NOT EXISTS idx_sim_client_portal_guests_portal ON sim.client_portal_guests (portal_id) WHERE NOT is_deleted;

-- Guests invited before this module never had a page to open (the v963 token was never read): they are re-invited.
-- Their old client-made token cannot be used for the new sign-in, so it is replaced by an unusable marker.
UPDATE public.client_portal_guests
   SET access_token_hash = 'v963-not-usable:' || id::TEXT, updated_at = NOW()
 WHERE invite_sent_at IS NULL AND access_token_hash NOT LIKE 'v963-not-usable:%';

ALTER TABLE public.client_portal_sessions ADD COLUMN IF NOT EXISTS visit_token_hash TEXT;
ALTER TABLE public.client_portal_sessions ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE public.client_portal_sessions ADD COLUMN IF NOT EXISTS end_reason TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_client_portal_sessions_visit ON public.client_portal_sessions (visit_token_hash)
  WHERE visit_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_client_portal_sessions_guest ON public.client_portal_sessions (guest_id, session_started_at DESC);

-- The v963 default 'documents' section becomes Evidence (P6).
UPDATE public.client_portal_sections s SET section_key = 'evidence', section_label = 'Evidence', updated_at = NOW()
 WHERE s.section_key = 'documents'
   AND NOT EXISTS (SELECT 1 FROM public.client_portal_sections e WHERE e.portal_id = s.portal_id AND e.section_key = 'evidence');
UPDATE sim.client_portal_sections s SET section_key = 'evidence', section_label = 'Evidence', updated_at = NOW()
 WHERE s.section_key = 'documents'
   AND NOT EXISTS (SELECT 1 FROM sim.client_portal_sections e WHERE e.portal_id = s.portal_id AND e.section_key = 'evidence');

-- ── 2. Sections and wording (rule 25.1, P3, P7) ──────────────────────────────
CREATE TABLE IF NOT EXISTS public.portal_text_catalogue (
  text_key     TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('section', 'term')),
  client_text  TEXT NOT NULL,
  donor_text   TEXT NOT NULL,
  description  TEXT,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO public.portal_text_catalogue (text_key, kind, client_text, donor_text, description, sort_order) VALUES
  ('overview',     'section', 'Overview',          'Overview',              'Project name, dates, overall RAG and note from the latest status update, milestone progress.', 10),
  ('milestones',   'section', 'Milestones',        'Milestones',            'Milestones with target dates, status and sign-off result.', 20),
  ('evidence',     'section', 'Evidence',          'Evidence',              'Evidence items the team published, grouped by milestone.', 30),
  ('invoices',     'section', 'Invoices',          'Claims and invoices',   'Client invoices for the project: dates, amounts, paid / unpaid.', 40),
  ('risks_issues', 'section', 'Risks & issues',    'Risks & issues',        'Only the risks and issues the team shared, with a short summary.', 50),
  ('reports',      'section', 'Reports',           'Donor reports',         'Reports the team published: highlight reports and PDF reports.', 60),
  ('party',        'term',    'Client',            'Donor',                 'Who the portal is for.', 100),
  ('agreement',    'term',    'Contract',          'Grant',                 'The agreement the work is delivered under.', 110),
  ('accepted',     'term',    'Client accepted',   'Donor accepted',        'Milestone badge after an accepted sign-off.', 120),
  ('rejected',     'term',    'Client rejected',   'Donor rejected',        'Milestone badge after a rejected sign-off.', 130),
  ('welcome',      'term',    'Project portal',    'Grant portal',          'Heading of the guest page.', 140)
ON CONFLICT (text_key) DO UPDATE SET
  kind = EXCLUDED.kind, client_text = EXCLUDED.client_text, donor_text = EXCLUDED.donor_text,
  description = EXCLUDED.description, sort_order = EXCLUDED.sort_order, updated_at = NOW();

-- ── 3. Settings (P8, P9) ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.portal_settings (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id             UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  invite_days_default    INTEGER NOT NULL DEFAULT 90  CHECK (invite_days_default BETWEEN 1 AND 365),
  invite_days_max        INTEGER NOT NULL DEFAULT 365 CHECK (invite_days_max BETWEEN 1 AND 365),
  code_minutes           INTEGER NOT NULL DEFAULT 10  CHECK (code_minutes BETWEEN 5 AND 30),
  code_tries             INTEGER NOT NULL DEFAULT 5   CHECK (code_tries BETWEEN 3 AND 10),
  visit_hours            INTEGER NOT NULL DEFAULT 8   CHECK (visit_hours BETWEEN 1 AND 24),
  max_guests             INTEGER NOT NULL DEFAULT 25  CHECK (max_guests BETWEEN 1 AND 200),
  reminder_working_days  INTEGER NOT NULL DEFAULT 5   CHECK (reminder_working_days BETWEEN 1 AND 30),
  updated_by             UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_admin       UUID,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_portal_settings_invite CHECK (invite_days_default <= invite_days_max)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_portal_settings_account
  ON public.portal_settings (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid));
INSERT INTO public.portal_settings (account_id)
SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM public.portal_settings WHERE account_id IS NULL);
COMMENT ON TABLE public.portal_settings IS
  'v1371: client portal guest limits. Row with account_id NULL = system defaults and bounds (Admin, v289); other rows = organisation (PMO admin), never above the system bounds.';

-- ── 4. Sign-in codes (P2) ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.portal_guest_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_id    UUID NOT NULL REFERENCES public.client_portal_guests(id) ON DELETE CASCADE,
  code_hash   TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  tries       INTEGER NOT NULL DEFAULT 0,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_portal_guest_codes_guest ON public.portal_guest_codes (guest_id, created_at DESC);

-- ── 5. Evidence (P6, P10) ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.portal_evidence_items (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_reference TEXT NOT NULL DEFAULT '',
  portal_id          UUID NOT NULL REFERENCES public.client_portal_configs(id) ON DELETE CASCADE,
  project_id         UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  milestone_id       UUID REFERENCES public.milestones(id) ON DELETE SET NULL,
  title              TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  note               TEXT CHECK (note IS NULL OR char_length(note) <= 2000),
  status             TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  published_at       TIMESTAMPTZ,
  created_by         UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by         UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted         BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at         TIMESTAMPTZ,
  deleted_by         UUID REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_portal_evidence_items_portal ON public.portal_evidence_items (portal_id, status) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_portal_evidence_items_milestone ON public.portal_evidence_items (milestone_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_portal_evidence_items_reference ON public.portal_evidence_items (evidence_reference);

CREATE TABLE IF NOT EXISTS sim.portal_evidence_items (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_reference   TEXT NOT NULL DEFAULT '',
  portal_id            UUID NOT NULL REFERENCES sim.client_portal_configs(id) ON DELETE CASCADE,
  practice_project_id  UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  milestone_id         UUID REFERENCES sim.milestones(id) ON DELETE SET NULL,
  title                TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  note                 TEXT CHECK (note IS NULL OR char_length(note) <= 2000),
  status               TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_by         UUID,
  published_at         TIMESTAMPTZ,
  created_by           UUID,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by           UUID,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted           BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at           TIMESTAMPTZ,
  deleted_by           UUID
);
CREATE INDEX IF NOT EXISTS idx_sim_portal_evidence_items_portal ON sim.portal_evidence_items (portal_id, status) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_sim_portal_evidence_items_reference ON sim.portal_evidence_items (evidence_reference);

CREATE TABLE IF NOT EXISTS public.portal_evidence_files (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id         UUID NOT NULL REFERENCES public.portal_evidence_items(id) ON DELETE CASCADE,
  source          TEXT NOT NULL CHECK (source IN ('upload', 'field_capture', 'register_attachment')),
  source_id       UUID,
  storage_bucket  TEXT NOT NULL,
  storage_path    TEXT NOT NULL,
  file_name       TEXT NOT NULL,
  mime_type       TEXT,
  file_size       BIGINT,
  added_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  added_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted      BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_portal_evidence_files_item ON public.portal_evidence_files (item_id) WHERE NOT is_deleted;

CREATE TABLE IF NOT EXISTS sim.portal_evidence_files (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id         UUID NOT NULL REFERENCES sim.portal_evidence_items(id) ON DELETE CASCADE,
  source          TEXT NOT NULL CHECK (source IN ('upload', 'field_capture', 'register_attachment')),
  source_id       UUID,
  storage_bucket  TEXT NOT NULL,
  storage_path    TEXT NOT NULL,
  file_name       TEXT NOT NULL,
  mime_type       TEXT,
  file_size       BIGINT,
  added_by        UUID,
  added_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted      BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_sim_portal_evidence_files_item ON sim.portal_evidence_files (item_id) WHERE NOT is_deleted;

-- ── 6. Sign-offs (P4, P5) ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.portal_signoffs (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  signoff_reference  TEXT NOT NULL DEFAULT '',
  portal_id          UUID NOT NULL REFERENCES public.client_portal_configs(id) ON DELETE CASCADE,
  project_id         UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  milestone_id       UUID NOT NULL REFERENCES public.milestones(id) ON DELETE CASCADE,
  status             TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'accepted', 'rejected', 'withdrawn')),
  sent_by            UUID REFERENCES public.users(id) ON DELETE SET NULL,
  sent_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_guest_id   UUID REFERENCES public.client_portal_guests(id) ON DELETE SET NULL,
  decided_name       TEXT,
  decided_email      TEXT,
  decided_at         TIMESTAMPTZ,
  comment            TEXT CHECK (comment IS NULL OR char_length(comment) <= 2000),
  evidence_snapshot  JSONB NOT NULL DEFAULT '[]'::jsonb,
  withdrawn_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  withdrawn_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_portal_signoffs_decided CHECK (status NOT IN ('accepted', 'rejected') OR (decided_at IS NOT NULL AND char_length(btrim(COALESCE(comment, ''))) > 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_portal_signoffs_waiting ON public.portal_signoffs (portal_id, milestone_id) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS idx_portal_signoffs_milestone ON public.portal_signoffs (milestone_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_portal_signoffs_reference ON public.portal_signoffs (signoff_reference);

CREATE TABLE IF NOT EXISTS sim.portal_signoffs (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  signoff_reference    TEXT NOT NULL DEFAULT '',
  portal_id            UUID NOT NULL REFERENCES sim.client_portal_configs(id) ON DELETE CASCADE,
  practice_project_id  UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  milestone_id         UUID NOT NULL REFERENCES sim.milestones(id) ON DELETE CASCADE,
  status               TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'accepted', 'rejected', 'withdrawn')),
  sent_by              UUID,
  sent_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_guest_id     UUID REFERENCES sim.client_portal_guests(id) ON DELETE SET NULL,
  decided_name         TEXT,
  decided_email        TEXT,
  decided_at           TIMESTAMPTZ,
  comment              TEXT CHECK (comment IS NULL OR char_length(comment) <= 2000),
  evidence_snapshot    JSONB NOT NULL DEFAULT '[]'::jsonb,
  withdrawn_by         UUID,
  withdrawn_at         TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_sim_portal_signoffs_decided CHECK (status NOT IN ('accepted', 'rejected') OR (decided_at IS NOT NULL AND char_length(btrim(COALESCE(comment, ''))) > 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_portal_signoffs_waiting ON sim.portal_signoffs (portal_id, milestone_id) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS idx_sim_portal_signoffs_milestone ON sim.portal_signoffs (milestone_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_portal_signoffs_reference ON sim.portal_signoffs (signoff_reference);

-- ── 7. Shared risks / issues (P3) ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.portal_shared_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id       UUID NOT NULL REFERENCES public.client_portal_configs(id) ON DELETE CASCADE,
  item_type       TEXT NOT NULL CHECK (item_type IN ('risk', 'issue')),
  item_id         UUID NOT NULL,
  client_summary  TEXT NOT NULL CHECK (char_length(btrim(client_summary)) BETWEEN 1 AND 500),
  shared_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  shared_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_portal_shared_items UNIQUE (portal_id, item_type, item_id)
);
CREATE TABLE IF NOT EXISTS sim.portal_shared_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id       UUID NOT NULL REFERENCES sim.client_portal_configs(id) ON DELETE CASCADE,
  item_type       TEXT NOT NULL CHECK (item_type IN ('risk', 'issue')),
  item_id         UUID NOT NULL,
  client_summary  TEXT NOT NULL CHECK (char_length(btrim(client_summary)) BETWEEN 1 AND 500),
  shared_by       UUID,
  shared_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sim_portal_shared_items UNIQUE (portal_id, item_type, item_id)
);

-- ── 8. Reports (P7) ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.portal_reports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id       UUID NOT NULL REFERENCES public.client_portal_configs(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('highlight', 'file')),
  source_id       UUID,
  title           TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  snapshot        JSONB,
  storage_bucket  TEXT,
  storage_path    TEXT,
  file_name       TEXT,
  published_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  published_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unpublished_at  TIMESTAMPTZ,
  CONSTRAINT chk_portal_reports_content CHECK ((kind = 'highlight' AND snapshot IS NOT NULL) OR (kind = 'file' AND storage_path IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_portal_reports_portal ON public.portal_reports (portal_id, published_at DESC);
CREATE TABLE IF NOT EXISTS sim.portal_reports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id       UUID NOT NULL REFERENCES sim.client_portal_configs(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('highlight', 'file')),
  source_id       UUID,
  title           TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  snapshot        JSONB,
  storage_bucket  TEXT,
  storage_path    TEXT,
  file_name       TEXT,
  published_by    UUID,
  published_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unpublished_at  TIMESTAMPTZ,
  CONSTRAINT chk_sim_portal_reports_content CHECK ((kind = 'highlight' AND snapshot IS NOT NULL) OR (kind = 'file' AND storage_path IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_sim_portal_reports_portal ON sim.portal_reports (portal_id, published_at DESC);

-- ── 9. Guest activity (P13) ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.portal_activity (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id   UUID NOT NULL REFERENCES public.client_portal_configs(id) ON DELETE CASCADE,
  guest_id    UUID REFERENCES public.client_portal_guests(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('sign_in', 'file', 'report', 'decision')),
  item_type   TEXT,
  item_id     UUID,
  detail      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_portal_activity_portal ON public.portal_activity (portal_id, created_at DESC);

-- ── 10. Row-level security and grants (rule 81) ──────────────────────────────
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.portal_text_catalogue', 'public.portal_settings', 'public.portal_guest_codes',
    'public.portal_evidence_items', 'sim.portal_evidence_items', 'public.portal_evidence_files', 'sim.portal_evidence_files',
    'public.portal_signoffs', 'sim.portal_signoffs', 'public.portal_shared_items', 'sim.portal_shared_items',
    'public.portal_reports', 'sim.portal_reports', 'public.portal_activity',
    'public.client_portal_guests', 'sim.client_portal_guests', 'public.client_portal_sessions', 'sim.client_portal_sessions'
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %s FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON %s TO service_role', t);
  END LOOP;
END $$;
ALTER TABLE public.portal_text_catalogue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_guest_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_evidence_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.portal_evidence_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_evidence_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.portal_evidence_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_signoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.portal_signoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_shared_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.portal_shared_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.portal_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_activity ENABLE ROW LEVEL SECURITY;

-- Old v963 rules on guests / sessions (client-written tokens) are replaced by function-only access.
DROP POLICY IF EXISTS policy_sim_client_portal_guests ON sim.client_portal_guests;
DROP POLICY IF EXISTS policy_sim_client_portal_sessions ON sim.client_portal_sessions;

-- Configs and sections: members of the project read; its project manager or a PMO admin changes them (P10).
ALTER TABLE public.client_portal_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_portal_sections ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_portal_configs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_portal_sections TO authenticated;
DROP POLICY IF EXISTS policy_client_portal_configs_project ON public.client_portal_configs;
DROP POLICY IF EXISTS client_portal_configs_select ON public.client_portal_configs;
CREATE POLICY client_portal_configs_select ON public.client_portal_configs FOR SELECT TO authenticated
  USING (project_id IN (SELECT public.auth_user_accessible_project_ids()));
DROP POLICY IF EXISTS client_portal_configs_insert ON public.client_portal_configs;
CREATE POLICY client_portal_configs_insert ON public.client_portal_configs FOR INSERT TO authenticated
  WITH CHECK (project_id IN (SELECT public.pe_manager_project_ids()) AND project_id IN (SELECT public.auth_user_accessible_project_ids()));
DROP POLICY IF EXISTS client_portal_configs_update ON public.client_portal_configs;
CREATE POLICY client_portal_configs_update ON public.client_portal_configs FOR UPDATE TO authenticated
  USING (project_id IN (SELECT public.pe_manager_project_ids()) AND project_id IN (SELECT public.auth_user_accessible_project_ids()))
  WITH CHECK (project_id IN (SELECT public.pe_manager_project_ids()) AND project_id IN (SELECT public.auth_user_accessible_project_ids()));
DROP POLICY IF EXISTS client_portal_configs_delete ON public.client_portal_configs;
CREATE POLICY client_portal_configs_delete ON public.client_portal_configs FOR DELETE TO authenticated
  USING (project_id IN (SELECT public.pe_manager_project_ids()) AND project_id IN (SELECT public.auth_user_accessible_project_ids()));

DROP POLICY IF EXISTS client_portal_sections_select ON public.client_portal_sections;
CREATE POLICY client_portal_sections_select ON public.client_portal_sections FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.client_portal_configs c WHERE c.id = client_portal_sections.portal_id
                    AND c.project_id IN (SELECT public.auth_user_accessible_project_ids())));
DROP POLICY IF EXISTS client_portal_sections_write ON public.client_portal_sections;
CREATE POLICY client_portal_sections_write ON public.client_portal_sections FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.client_portal_configs c WHERE c.id = client_portal_sections.portal_id
                    AND c.project_id IN (SELECT public.pe_manager_project_ids())
                    AND c.project_id IN (SELECT public.auth_user_accessible_project_ids())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.client_portal_configs c WHERE c.id = client_portal_sections.portal_id
                    AND c.project_id IN (SELECT public.pe_manager_project_ids())
                    AND c.project_id IN (SELECT public.auth_user_accessible_project_ids())));

-- Section and wording catalogue: system rows, read by signed-in users of any organisation.
GRANT SELECT ON public.portal_text_catalogue TO authenticated;
DROP POLICY IF EXISTS portal_text_catalogue_select ON public.portal_text_catalogue;
-- tenant-rls: allow system catalogue of section names and Client / Donor wording (no organisation rows)
CREATE POLICY portal_text_catalogue_select ON public.portal_text_catalogue FOR SELECT TO authenticated
  USING (is_active);

-- ── 11. Display IDs (rules 16.1 / 16.2; Admin rules seeded by Admin SQL v289) ─
DROP TRIGGER IF EXISTS trg_portal_evidence_items_display_id ON public.portal_evidence_items;
CREATE TRIGGER trg_portal_evidence_items_display_id
  AFTER INSERT ON public.portal_evidence_items
  FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id('public.portal_evidence_items', 'evidence_reference');
DROP TRIGGER IF EXISTS trg_sim_portal_evidence_items_display_id ON sim.portal_evidence_items;
CREATE TRIGGER trg_sim_portal_evidence_items_display_id
  AFTER INSERT ON sim.portal_evidence_items
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.portal_evidence_items', 'evidence_reference');
DROP TRIGGER IF EXISTS trg_portal_signoffs_display_id ON public.portal_signoffs;
CREATE TRIGGER trg_portal_signoffs_display_id
  AFTER INSERT ON public.portal_signoffs
  FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id('public.portal_signoffs', 'signoff_reference');
DROP TRIGGER IF EXISTS trg_sim_portal_signoffs_display_id ON sim.portal_signoffs;
CREATE TRIGGER trg_sim_portal_signoffs_display_id
  AFTER INSERT ON sim.portal_signoffs
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.portal_signoffs', 'signoff_reference');

-- ── 12. Evidence files bucket (P6) ───────────────────────────────────────────
-- Path: <platform|simulator>/<project_id or practice_project_id>/<item_id>/<file>. The team uploads and reads by
-- project; guests never read Storage directly — the portal-file Edge Function makes 5-minute links.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('portal-evidence', 'portal-evidence', false, 26214400, NULL)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "Portal evidence: read by project" ON storage.objects;
CREATE POLICY "Portal evidence: read by project" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'portal-evidence'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);
DROP POLICY IF EXISTS "Portal evidence: upload by project" ON storage.objects;
CREATE POLICY "Portal evidence: upload by project" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'portal-evidence'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);
DROP POLICY IF EXISTS "Portal evidence: remove by project" ON storage.objects;
CREATE POLICY "Portal evidence: remove by project" ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'portal-evidence'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);

-- ── 13. Retention: codes (v1352 housekeeping; activity has its own job, P13) ─
-- Client portal sign-in codes are used or expire within minutes; keep them 30 days.
INSERT INTO public.retention_targets (table_schema, table_name, date_column, retain_days) VALUES
  ('public', 'portal_guest_codes', 'created_at', 30)
ON CONFLICT (table_schema, table_name) DO NOTHING;

-- ── 14. Registry (Database Table Registration Rule) ──────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('portal_text_catalogue', 'v1371 Client portal: section names and Client / Donor wording (system catalogue)', true, true),
  ('portal_settings', 'v1371 Client portal: Admin defaults and organisation guest limits (invite days, code, visit length, guests per portal, reminder days)', true, true),
  ('portal_guest_codes', 'v1371 Client portal: one-time guest sign-in codes (hashed)', true, true),
  ('portal_evidence_items', 'v1371 Client portal: evidence items (draft / published, by milestone) with display ID (public and sim)', false, true),
  ('portal_evidence_files', 'v1371 Client portal: files of an evidence item, uploaded or picked from the project (public and sim)', false, true),
  ('portal_signoffs', 'v1371 Client portal: milestone sign-offs by guests with evidence snapshot and display ID (public and sim)', false, true),
  ('portal_shared_items', 'v1371 Client portal: risks and issues shared with a portal, with a client summary (public and sim)', false, true),
  ('portal_reports', 'v1371 Client portal: published reports (highlight report snapshot or PDF file) (public and sim)', false, true),
  ('portal_activity', 'v1371 Client portal: guest activity log (sign-ins, files, reports, decisions), kept 12 months', true, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

DO $$ BEGIN RAISE NOTICE 'v1724_portal_evidence_foundation.sql completed'; END $$;
