-- =============================================================================
-- v1732 — v1372 Donor and grant reporting pack (module 7, 'donor_reporting') — foundation
-- PRD: projectprd/v1372_donor_grant_reporting_pack_PRD.md · Plan: projectplan/v1372_donor_grant_reporting_pack_plan.md
--
-- Grants, indicators and budget lines stay in the NGO registers (Grant Register, Results Framework; SQL v1429 / v1431).
-- New tables, the same columns in public (Platform) and sim (Simulator; project_id = practice project):
--   donor_report_templates            report layouts: one system "Standard donor report" + organisation copies (R5)
--   donor_report_template_sections    ordered sections of a template: kind, label, on / off
--   donor_grant_setups                one per grant record: template, currencies, finance approver, grant manager (R1, R6);
--                                     opening_spend / opening_values: register Spent per budget line and indicator current
--                                     values when reporting was set up, so totals to date match the registers
--   donor_grant_indicators            Results Framework indicators picked for a grant, carried forward (R4)
--   donor_report_periods              reporting periods with due dates (R9)
--   donor_reports                     one report version per period: status, rate, beneficiaries, narrative, snapshot (R1, R8)
--   donor_report_indicator_values     period value per indicator (R2)
--   donor_report_spend_lines          period spend per budget line, variance note (R3)
--   donor_report_annexes              files attached to a report (bucket donor-report-annexes)
--   donor_report_approvals            results / finance sign-offs with justification (R7)
-- public only:
--   donor_reporting_settings          Admin defaults row (account_id NULL) + organisation rows (R15)
-- Changed: portal_reports.kind also allows 'donor' (an approved report snapshot, R10).
--
-- Security (rule 81): no client grants on the new tables; pages use the donor_* functions (v1733) only.
-- Idempotent. Run order: v1732 → v1733 → v1734 → v1735 → v1736 → Admin v290 → v1737 (sample) → re-run v1251
-- → v1738 (tests, rolled back).
-- =============================================================================

-- ── 1. Settings (R15) ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.donor_reporting_settings (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id              UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  reminder_days_before    INTEGER NOT NULL DEFAULT 14 CHECK (reminder_days_before BETWEEN 1 AND 60),
  variance_threshold_pct  NUMERIC(6, 2) NOT NULL DEFAULT 10 CHECK (variance_threshold_pct BETWEEN 1 AND 100),
  due_days_after_period   INTEGER NOT NULL DEFAULT 30 CHECK (due_days_after_period BETWEEN 1 AND 120),
  updated_by              UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_admin        UUID,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_donor_reporting_settings_account
  ON public.donor_reporting_settings (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid));
INSERT INTO public.donor_reporting_settings (account_id)
SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM public.donor_reporting_settings WHERE account_id IS NULL);
COMMENT ON TABLE public.donor_reporting_settings IS
  'v1372: donor reporting defaults. Row with account_id NULL = system defaults (Admin, v290); other rows = organisation (PMO admin).';

-- ── 2. Templates (R5) ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.donor_report_templates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  name              TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description       TEXT CHECK (description IS NULL OR char_length(description) <= 500),
  frequency_months  INTEGER NOT NULL DEFAULT 6 CHECK (frequency_months BETWEEN 1 AND 12),
  due_days          INTEGER CHECK (due_days IS NULL OR due_days BETWEEN 1 AND 120),
  is_system         BOOLEAN NOT NULL DEFAULT FALSE,
  copied_from       UUID,
  created_by        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by        UUID,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted        BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at        TIMESTAMPTZ,
  deleted_by        UUID
);
CREATE INDEX IF NOT EXISTS idx_donor_report_templates_account ON public.donor_report_templates (account_id) WHERE NOT is_deleted;
CREATE TABLE IF NOT EXISTS sim.donor_report_templates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        UUID,
  name              TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description       TEXT CHECK (description IS NULL OR char_length(description) <= 500),
  frequency_months  INTEGER NOT NULL DEFAULT 6 CHECK (frequency_months BETWEEN 1 AND 12),
  due_days          INTEGER CHECK (due_days IS NULL OR due_days BETWEEN 1 AND 120),
  is_system         BOOLEAN NOT NULL DEFAULT FALSE,
  copied_from       UUID,
  created_by        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by        UUID,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted        BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at        TIMESTAMPTZ,
  deleted_by        UUID
);
CREATE INDEX IF NOT EXISTS idx_sim_donor_report_templates_account ON sim.donor_report_templates (account_id) WHERE NOT is_deleted;

CREATE TABLE IF NOT EXISTS public.donor_report_template_sections (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id  UUID NOT NULL REFERENCES public.donor_report_templates(id) ON DELETE CASCADE,
  section_key  TEXT NOT NULL CHECK (section_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  kind         TEXT NOT NULL CHECK (kind IN ('summary', 'results', 'financial', 'beneficiaries', 'risks', 'narrative', 'annexes')),
  label        TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  sort_order   INTEGER NOT NULL DEFAULT 0,
  enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (template_id, section_key)
);
CREATE TABLE IF NOT EXISTS sim.donor_report_template_sections (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id  UUID NOT NULL REFERENCES sim.donor_report_templates(id) ON DELETE CASCADE,
  section_key  TEXT NOT NULL CHECK (section_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  kind         TEXT NOT NULL CHECK (kind IN ('summary', 'results', 'financial', 'beneficiaries', 'risks', 'narrative', 'annexes')),
  label        TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  sort_order   INTEGER NOT NULL DEFAULT 0,
  enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (template_id, section_key)
);

-- ── 3. Grant set-up, indicators, periods (R1, R4, R6, R9) ────────────────────
CREATE TABLE IF NOT EXISTS public.donor_grant_setups (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id          UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  account_id          UUID,
  grant_record_id     UUID NOT NULL,
  template_id         UUID NOT NULL REFERENCES public.donor_report_templates(id),
  grant_currency      TEXT NOT NULL CHECK (grant_currency ~ '^[A-Z]{3}$'),
  spending_currency   TEXT NOT NULL CHECK (spending_currency ~ '^[A-Z]{3}$'),
  finance_approver    UUID,
  grant_manager       UUID,
  start_date          DATE NOT NULL,
  end_date            DATE NOT NULL,
  first_period_start  DATE NOT NULL,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  opening_spend       JSONB NOT NULL DEFAULT '{}'::jsonb,
  opening_values      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by          UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by          UUID,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted          BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at          TIMESTAMPTZ,
  deleted_by          UUID,
  CONSTRAINT chk_donor_grant_setups_dates CHECK (end_date >= start_date AND first_period_start BETWEEN start_date AND end_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_donor_grant_setups_grant ON public.donor_grant_setups (grant_record_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_donor_grant_setups_project ON public.donor_grant_setups (project_id) WHERE NOT is_deleted;
CREATE TABLE IF NOT EXISTS sim.donor_grant_setups (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id          UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  account_id          UUID,
  grant_record_id     UUID NOT NULL,
  template_id         UUID NOT NULL REFERENCES sim.donor_report_templates(id),
  grant_currency      TEXT NOT NULL CHECK (grant_currency ~ '^[A-Z]{3}$'),
  spending_currency   TEXT NOT NULL CHECK (spending_currency ~ '^[A-Z]{3}$'),
  finance_approver    UUID,
  grant_manager       UUID,
  start_date          DATE NOT NULL,
  end_date            DATE NOT NULL,
  first_period_start  DATE NOT NULL,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  opening_spend       JSONB NOT NULL DEFAULT '{}'::jsonb,
  opening_values      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by          UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by          UUID,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted          BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at          TIMESTAMPTZ,
  deleted_by          UUID,
  CONSTRAINT chk_sim_donor_grant_setups_dates CHECK (end_date >= start_date AND first_period_start BETWEEN start_date AND end_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_donor_grant_setups_grant ON sim.donor_grant_setups (grant_record_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_sim_donor_grant_setups_project ON sim.donor_grant_setups (project_id) WHERE NOT is_deleted;

CREATE TABLE IF NOT EXISTS public.donor_grant_indicators (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setup_id             UUID NOT NULL REFERENCES public.donor_grant_setups(id) ON DELETE CASCADE,
  indicator_record_id  UUID NOT NULL,
  rollup               TEXT NOT NULL DEFAULT 'sum' CHECK (rollup IN ('sum', 'latest')),
  sort_order           INTEGER NOT NULL DEFAULT 0,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (setup_id, indicator_record_id)
);
CREATE TABLE IF NOT EXISTS sim.donor_grant_indicators (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setup_id             UUID NOT NULL REFERENCES sim.donor_grant_setups(id) ON DELETE CASCADE,
  indicator_record_id  UUID NOT NULL,
  rollup               TEXT NOT NULL DEFAULT 'sum' CHECK (rollup IN ('sum', 'latest')),
  sort_order           INTEGER NOT NULL DEFAULT 0,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (setup_id, indicator_record_id)
);

CREATE TABLE IF NOT EXISTS public.donor_report_periods (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setup_id       UUID NOT NULL REFERENCES public.donor_grant_setups(id) ON DELETE CASCADE,
  period_number  INTEGER NOT NULL CHECK (period_number BETWEEN 1 AND 120),
  period_start   DATE NOT NULL,
  period_end     DATE NOT NULL,
  due_date       DATE NOT NULL,
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reported')),
  UNIQUE (setup_id, period_number),
  CONSTRAINT chk_donor_report_periods_dates CHECK (period_end >= period_start AND due_date >= period_end)
);
CREATE INDEX IF NOT EXISTS idx_donor_report_periods_due ON public.donor_report_periods (due_date) WHERE status = 'open';
CREATE TABLE IF NOT EXISTS sim.donor_report_periods (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setup_id       UUID NOT NULL REFERENCES sim.donor_grant_setups(id) ON DELETE CASCADE,
  period_number  INTEGER NOT NULL CHECK (period_number BETWEEN 1 AND 120),
  period_start   DATE NOT NULL,
  period_end     DATE NOT NULL,
  due_date       DATE NOT NULL,
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reported')),
  UNIQUE (setup_id, period_number),
  CONSTRAINT chk_sim_donor_report_periods_dates CHECK (period_end >= period_start AND due_date >= period_end)
);

-- ── 4. Reports (R1, R2, R3, R6, R7, R8, R16) ─────────────────────────────────
-- status: draft (being written, or returned with returned_comment) → submitted (read-only, waiting for sign-offs)
-- → approved; an approved version is superseded when a correction version is approved.
-- submission counts the submits, so sign-offs of an earlier, returned submission do not count.
-- rate: spending-currency units for one grant-currency unit; rate_source same | stored | entered (reason required).
-- narratives: { section_key: text } for summary and narrative sections; risk_notes: { risk_id: donor summary }.
CREATE TABLE IF NOT EXISTS public.donor_reports (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_reference          TEXT NOT NULL DEFAULT '',
  setup_id                  UUID NOT NULL REFERENCES public.donor_grant_setups(id) ON DELETE CASCADE,
  period_id                 UUID NOT NULL REFERENCES public.donor_report_periods(id) ON DELETE CASCADE,
  project_id                UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  version                   INTEGER NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 99),
  status                    TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'superseded')),
  submission                INTEGER NOT NULL DEFAULT 0,
  correction_of             UUID,
  correction_reason         TEXT CHECK (correction_reason IS NULL OR char_length(correction_reason) <= 2000),
  rate                      NUMERIC(18, 6) CHECK (rate IS NULL OR rate > 0),
  rate_source               TEXT CHECK (rate_source IS NULL OR rate_source IN ('same', 'stored', 'entered')),
  stored_rate               NUMERIC(18, 6),
  rate_reason               TEXT CHECK (rate_reason IS NULL OR char_length(rate_reason) <= 1000),
  beneficiaries_women       INTEGER CHECK (beneficiaries_women IS NULL OR beneficiaries_women >= 0),
  beneficiaries_men         INTEGER CHECK (beneficiaries_men IS NULL OR beneficiaries_men >= 0),
  beneficiaries_girls       INTEGER CHECK (beneficiaries_girls IS NULL OR beneficiaries_girls >= 0),
  beneficiaries_boys        INTEGER CHECK (beneficiaries_boys IS NULL OR beneficiaries_boys >= 0),
  beneficiaries_disability  INTEGER CHECK (beneficiaries_disability IS NULL OR beneficiaries_disability >= 0),
  narratives                JSONB NOT NULL DEFAULT '{}'::jsonb,
  risk_notes                JSONB NOT NULL DEFAULT '{}'::jsonb,
  sections                  JSONB NOT NULL DEFAULT '[]'::jsonb,
  returned_comment          TEXT,
  returned_at               TIMESTAMPTZ,
  returned_by               UUID,
  submitted_by              UUID,
  submitted_at              TIMESTAMPTZ,
  approved_at               TIMESTAMPTZ,
  snapshot                  JSONB,
  practice_feedback         JSONB,
  created_by                UUID,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by                UUID,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted                BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at                TIMESTAMPTZ,
  deleted_by                UUID,
  UNIQUE (period_id, version)
);
CREATE INDEX IF NOT EXISTS idx_donor_reports_setup ON public.donor_reports (setup_id, status) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_donor_reports_project ON public.donor_reports (project_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_donor_reports_reference ON public.donor_reports (report_reference);
CREATE TABLE IF NOT EXISTS sim.donor_reports (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_reference          TEXT NOT NULL DEFAULT '',
  setup_id                  UUID NOT NULL REFERENCES sim.donor_grant_setups(id) ON DELETE CASCADE,
  period_id                 UUID NOT NULL REFERENCES sim.donor_report_periods(id) ON DELETE CASCADE,
  project_id                UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  version                   INTEGER NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 99),
  status                    TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'superseded')),
  submission                INTEGER NOT NULL DEFAULT 0,
  correction_of             UUID,
  correction_reason         TEXT CHECK (correction_reason IS NULL OR char_length(correction_reason) <= 2000),
  rate                      NUMERIC(18, 6) CHECK (rate IS NULL OR rate > 0),
  rate_source               TEXT CHECK (rate_source IS NULL OR rate_source IN ('same', 'stored', 'entered')),
  stored_rate               NUMERIC(18, 6),
  rate_reason               TEXT CHECK (rate_reason IS NULL OR char_length(rate_reason) <= 1000),
  beneficiaries_women       INTEGER CHECK (beneficiaries_women IS NULL OR beneficiaries_women >= 0),
  beneficiaries_men         INTEGER CHECK (beneficiaries_men IS NULL OR beneficiaries_men >= 0),
  beneficiaries_girls       INTEGER CHECK (beneficiaries_girls IS NULL OR beneficiaries_girls >= 0),
  beneficiaries_boys        INTEGER CHECK (beneficiaries_boys IS NULL OR beneficiaries_boys >= 0),
  beneficiaries_disability  INTEGER CHECK (beneficiaries_disability IS NULL OR beneficiaries_disability >= 0),
  narratives                JSONB NOT NULL DEFAULT '{}'::jsonb,
  risk_notes                JSONB NOT NULL DEFAULT '{}'::jsonb,
  sections                  JSONB NOT NULL DEFAULT '[]'::jsonb,
  returned_comment          TEXT,
  returned_at               TIMESTAMPTZ,
  returned_by               UUID,
  submitted_by              UUID,
  submitted_at              TIMESTAMPTZ,
  approved_at               TIMESTAMPTZ,
  snapshot                  JSONB,
  practice_feedback         JSONB,
  created_by                UUID,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by                UUID,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted                BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at                TIMESTAMPTZ,
  deleted_by                UUID,
  UNIQUE (period_id, version)
);
CREATE INDEX IF NOT EXISTS idx_sim_donor_reports_setup ON sim.donor_reports (setup_id, status) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_sim_donor_reports_project ON sim.donor_reports (project_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_sim_donor_reports_reference ON sim.donor_reports (report_reference);

CREATE TABLE IF NOT EXISTS public.donor_report_indicator_values (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id            UUID NOT NULL REFERENCES public.donor_reports(id) ON DELETE CASCADE,
  indicator_record_id  UUID NOT NULL,
  name                 TEXT NOT NULL,
  code                 TEXT,
  unit                 TEXT,
  baseline             NUMERIC,
  target               NUMERIC,
  rollup               TEXT NOT NULL DEFAULT 'sum' CHECK (rollup IN ('sum', 'latest')),
  period_value         NUMERIC,
  comment              TEXT CHECK (comment IS NULL OR char_length(comment) <= 1000),
  sort_order           INTEGER NOT NULL DEFAULT 0,
  UNIQUE (report_id, indicator_record_id)
);
CREATE TABLE IF NOT EXISTS sim.donor_report_indicator_values (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id            UUID NOT NULL REFERENCES sim.donor_reports(id) ON DELETE CASCADE,
  indicator_record_id  UUID NOT NULL,
  name                 TEXT NOT NULL,
  code                 TEXT,
  unit                 TEXT,
  baseline             NUMERIC,
  target               NUMERIC,
  rollup               TEXT NOT NULL DEFAULT 'sum' CHECK (rollup IN ('sum', 'latest')),
  period_value         NUMERIC,
  comment              TEXT CHECK (comment IS NULL OR char_length(comment) <= 1000),
  sort_order           INTEGER NOT NULL DEFAULT 0,
  UNIQUE (report_id, indicator_record_id)
);

CREATE TABLE IF NOT EXISTS public.donor_report_spend_lines (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id      UUID NOT NULL REFERENCES public.donor_reports(id) ON DELETE CASCADE,
  line_name      TEXT NOT NULL CHECK (char_length(btrim(line_name)) BETWEEN 1 AND 200),
  budget         NUMERIC,
  period_spend   NUMERIC CHECK (period_spend IS NULL OR period_spend >= 0),
  variance_note  TEXT CHECK (variance_note IS NULL OR char_length(variance_note) <= 1000),
  sort_order     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (report_id, line_name)
);
CREATE TABLE IF NOT EXISTS sim.donor_report_spend_lines (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id      UUID NOT NULL REFERENCES sim.donor_reports(id) ON DELETE CASCADE,
  line_name      TEXT NOT NULL CHECK (char_length(btrim(line_name)) BETWEEN 1 AND 200),
  budget         NUMERIC,
  period_spend   NUMERIC CHECK (period_spend IS NULL OR period_spend >= 0),
  variance_note  TEXT CHECK (variance_note IS NULL OR char_length(variance_note) <= 1000),
  sort_order     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (report_id, line_name)
);

CREATE TABLE IF NOT EXISTS public.donor_report_annexes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id       UUID NOT NULL REFERENCES public.donor_reports(id) ON DELETE CASCADE,
  storage_bucket  TEXT NOT NULL DEFAULT 'donor-report-annexes',
  storage_path    TEXT NOT NULL,
  file_name       TEXT NOT NULL CHECK (char_length(btrim(file_name)) BETWEEN 1 AND 255),
  mime_type       TEXT,
  file_size       BIGINT,
  uploaded_by     UUID,
  uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted      BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_donor_report_annexes_report ON public.donor_report_annexes (report_id) WHERE NOT is_deleted;
CREATE TABLE IF NOT EXISTS sim.donor_report_annexes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id       UUID NOT NULL REFERENCES sim.donor_reports(id) ON DELETE CASCADE,
  storage_bucket  TEXT NOT NULL DEFAULT 'donor-report-annexes',
  storage_path    TEXT NOT NULL,
  file_name       TEXT NOT NULL CHECK (char_length(btrim(file_name)) BETWEEN 1 AND 255),
  mime_type       TEXT,
  file_size       BIGINT,
  uploaded_by     UUID,
  uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted      BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_sim_donor_report_annexes_report ON sim.donor_report_annexes (report_id) WHERE NOT is_deleted;

CREATE TABLE IF NOT EXISTS public.donor_report_approvals (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id      UUID NOT NULL REFERENCES public.donor_reports(id) ON DELETE CASCADE,
  submission     INTEGER NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('results', 'finance')),
  decision       TEXT NOT NULL CHECK (decision IN ('approved', 'returned')),
  justification  TEXT NOT NULL CHECK (char_length(btrim(justification)) BETWEEN 1 AND 2000),
  decided_by     UUID,
  decided_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_donor_report_approvals_report ON public.donor_report_approvals (report_id, submission);
CREATE TABLE IF NOT EXISTS sim.donor_report_approvals (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id      UUID NOT NULL REFERENCES sim.donor_reports(id) ON DELETE CASCADE,
  submission     INTEGER NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('results', 'finance')),
  decision       TEXT NOT NULL CHECK (decision IN ('approved', 'returned')),
  justification  TEXT NOT NULL CHECK (char_length(btrim(justification)) BETWEEN 1 AND 2000),
  decided_by     UUID,
  decided_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sim_donor_report_approvals_report ON sim.donor_report_approvals (report_id, submission);

-- ── 5. Portal reports also carry donor reports (R10) ─────────────────────────
DO $$
BEGIN
  ALTER TABLE public.portal_reports DROP CONSTRAINT IF EXISTS portal_reports_kind_check;
  ALTER TABLE public.portal_reports DROP CONSTRAINT IF EXISTS chk_portal_reports_kind;
  ALTER TABLE public.portal_reports ADD CONSTRAINT chk_portal_reports_kind CHECK (kind IN ('highlight', 'file', 'donor'));
  ALTER TABLE public.portal_reports DROP CONSTRAINT IF EXISTS chk_portal_reports_content;
  ALTER TABLE public.portal_reports ADD CONSTRAINT chk_portal_reports_content
    CHECK ((kind IN ('highlight', 'donor') AND snapshot IS NOT NULL) OR (kind = 'file' AND storage_path IS NOT NULL));
  ALTER TABLE sim.portal_reports DROP CONSTRAINT IF EXISTS portal_reports_kind_check;
  ALTER TABLE sim.portal_reports DROP CONSTRAINT IF EXISTS chk_sim_portal_reports_kind;
  ALTER TABLE sim.portal_reports ADD CONSTRAINT chk_sim_portal_reports_kind CHECK (kind IN ('highlight', 'file', 'donor'));
  ALTER TABLE sim.portal_reports DROP CONSTRAINT IF EXISTS chk_sim_portal_reports_content;
  ALTER TABLE sim.portal_reports ADD CONSTRAINT chk_sim_portal_reports_content
    CHECK ((kind IN ('highlight', 'donor') AND snapshot IS NOT NULL) OR (kind = 'file' AND storage_path IS NOT NULL));
END $$;

-- ── 6. Row-level security: functions only (rule 81) ──────────────────────────
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.donor_reporting_settings',
    'public.donor_report_templates', 'sim.donor_report_templates',
    'public.donor_report_template_sections', 'sim.donor_report_template_sections',
    'public.donor_grant_setups', 'sim.donor_grant_setups',
    'public.donor_grant_indicators', 'sim.donor_grant_indicators',
    'public.donor_report_periods', 'sim.donor_report_periods',
    'public.donor_reports', 'sim.donor_reports',
    'public.donor_report_indicator_values', 'sim.donor_report_indicator_values',
    'public.donor_report_spend_lines', 'sim.donor_report_spend_lines',
    'public.donor_report_annexes', 'sim.donor_report_annexes',
    'public.donor_report_approvals', 'sim.donor_report_approvals'
  ] LOOP
    EXECUTE format('REVOKE ALL ON %s FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON %s TO service_role', t);
  END LOOP;
END $$;
ALTER TABLE public.donor_reporting_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_report_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_report_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_report_template_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_report_template_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_grant_setups ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_grant_setups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_grant_indicators ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_grant_indicators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_report_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_report_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_report_indicator_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_report_indicator_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_report_spend_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_report_spend_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_report_annexes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_report_annexes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donor_report_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.donor_report_approvals ENABLE ROW LEVEL SECURITY;

-- ── 7. Display IDs (rules 16.1 / 16.2; Admin rules seeded by Admin SQL v290) ─
DROP TRIGGER IF EXISTS trg_donor_reports_display_id ON public.donor_reports;
CREATE TRIGGER trg_donor_reports_display_id
  AFTER INSERT ON public.donor_reports
  FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id('public.donor_reports', 'report_reference');
DROP TRIGGER IF EXISTS trg_sim_donor_reports_display_id ON sim.donor_reports;
CREATE TRIGGER trg_sim_donor_reports_display_id
  AFTER INSERT ON sim.donor_reports
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.donor_reports', 'report_reference');

-- ── 8. Annex files bucket ────────────────────────────────────────────────────
-- Path: <platform|simulator>/<project_id or practice_project_id>/<report_id>/<file>. Read, upload and remove by
-- the people of the project (the functions decide who may attach to which report).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('donor-report-annexes', 'donor-report-annexes', false, 26214400, NULL)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "Donor report annexes: read by project" ON storage.objects;
CREATE POLICY "Donor report annexes: read by project" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'donor-report-annexes'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);
DROP POLICY IF EXISTS "Donor report annexes: upload by project" ON storage.objects;
CREATE POLICY "Donor report annexes: upload by project" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'donor-report-annexes'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);
DROP POLICY IF EXISTS "Donor report annexes: remove by project" ON storage.objects;
CREATE POLICY "Donor report annexes: remove by project" ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'donor-report-annexes'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);

-- ── 9. System template "Standard donor report" (R5; copy only) ───────────────
-- Fixed hex-only ids …-4000-d372-… (new tables, nothing else uses the range). Same rows in both schemas.
DO $do$
DECLARE
  s TEXT;
BEGIN
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP
    EXECUTE format($f$
      INSERT INTO %1$I.donor_report_templates (id, account_id, name, description, frequency_months, due_days, is_system)
      VALUES ('00000000-0000-4000-d372-000000000001', NULL, 'Standard donor report',
              'A common donor report: summary, results against indicators, financial report by budget line, people reached, progress, risks, lessons, plans and annexes. Copy it to make your own.',
              6, NULL, TRUE)
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, is_system = TRUE, updated_at = NOW()$f$, s);
    EXECUTE format($f$
      INSERT INTO %1$I.donor_report_template_sections (id, template_id, section_key, kind, label, sort_order, enabled)
      VALUES
        ('00000000-0000-4000-d372-000000000101', '00000000-0000-4000-d372-000000000001', 'summary', 'summary', 'Summary', 10, TRUE),
        ('00000000-0000-4000-d372-000000000102', '00000000-0000-4000-d372-000000000001', 'results', 'results', 'Results', 20, TRUE),
        ('00000000-0000-4000-d372-000000000103', '00000000-0000-4000-d372-000000000001', 'financial', 'financial', 'Financial report', 30, TRUE),
        ('00000000-0000-4000-d372-000000000104', '00000000-0000-4000-d372-000000000001', 'beneficiaries', 'beneficiaries', 'People reached', 40, TRUE),
        ('00000000-0000-4000-d372-000000000105', '00000000-0000-4000-d372-000000000001', 'progress', 'narrative', 'Progress and challenges', 50, TRUE),
        ('00000000-0000-4000-d372-000000000106', '00000000-0000-4000-d372-000000000001', 'risks', 'risks', 'Risks', 60, TRUE),
        ('00000000-0000-4000-d372-000000000107', '00000000-0000-4000-d372-000000000001', 'lessons', 'narrative', 'Lessons learned', 70, TRUE),
        ('00000000-0000-4000-d372-000000000108', '00000000-0000-4000-d372-000000000001', 'next_period', 'narrative', 'Plans for the next period', 80, TRUE),
        ('00000000-0000-4000-d372-000000000109', '00000000-0000-4000-d372-000000000001', 'annexes', 'annexes', 'Annexes', 90, TRUE)
      ON CONFLICT (id) DO UPDATE SET section_key = EXCLUDED.section_key, kind = EXCLUDED.kind, label = EXCLUDED.label,
        sort_order = EXCLUDED.sort_order, enabled = EXCLUDED.enabled$f$, s);
  END LOOP;
END $do$;

-- ── 10. Registry (Database Table Registration Rule) ──────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('donor_reporting_settings', 'v1372 Donor reporting: Admin defaults and organisation settings (reminder days, variance threshold, due days)', true, true),
  ('donor_report_templates', 'v1372 Donor reporting: report templates (system Standard donor report + organisation copies) (public and sim)', false, true),
  ('donor_report_template_sections', 'v1372 Donor reporting: ordered sections of a report template (public and sim)', false, true),
  ('donor_grant_setups', 'v1372 Donor reporting: reporting set-up of a Grant Register record (template, currencies, approvers) (public and sim)', false, true),
  ('donor_grant_indicators', 'v1372 Donor reporting: Results Framework indicators reported for a grant (public and sim)', false, true),
  ('donor_report_periods', 'v1372 Donor reporting: reporting periods and due dates of a grant (public and sim)', false, true),
  ('donor_reports', 'v1372 Donor reporting: donor report versions with status, exchange rate, people reached, narrative and approved snapshot; display ID (public and sim)', false, true),
  ('donor_report_indicator_values', 'v1372 Donor reporting: indicator values entered in a report (public and sim)', false, true),
  ('donor_report_spend_lines', 'v1372 Donor reporting: spending per budget line entered in a report (public and sim)', false, true),
  ('donor_report_annexes', 'v1372 Donor reporting: files attached to a report (public and sim)', false, true),
  ('donor_report_approvals', 'v1372 Donor reporting: results and finance sign-offs with justification (public and sim)', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

DO $$ BEGIN RAISE NOTICE 'v1732_donor_reporting_foundation.sql completed'; END $$;
