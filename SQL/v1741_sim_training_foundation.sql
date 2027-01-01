-- =============================================================================
-- v1741 — v1373 Simulator for training buyers (module 8 of v1363): foundation
-- Plan: projectplan/v1373_simulator_training_buyers_plan.md (slices 1–6, 9)
--
-- Builds on Simulator team seats (v741–v748, PRD T1). Adds:
--   * sim.training_settings (system defaults; Admin v291 writes them)
--   * instructors, cohorts, cohort members / instructors, assignments, reminder markers
--   * certificate requests (instructor confirms, T7), team payments (Paynow, T9)
--   * columns on team subscriptions / seats / certificates / rubrics
--   * catalogue plan type 'sim_team' (two inactive rows at price 0 — Admin sets prices)
--   * certificate type 'collaborative_session'; learners can no longer insert certificates (T12)
--   * RLS on, no client access, on the unused corporate licence / white-label tables (v74/v77, T12)
-- New tables: RLS on and no client grants — every read and write goes through sim.training_* functions (v1742).
-- Idempotent. Run first.
-- =============================================================================

-- ── 1. System defaults (one row, team_id IS NULL) ────────────────────────────
CREATE TABLE IF NOT EXISTS sim.training_settings (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id              UUID REFERENCES sim.team_subscriptions(id) ON DELETE CASCADE,
  min_seats            INTEGER NOT NULL DEFAULT 5  CHECK (min_seats BETWEEN 1 AND 500),
  remind_days_before   INTEGER NOT NULL DEFAULT 3  CHECK (remind_days_before BETWEEN 1 AND 30),
  renewal_remind_days  INTEGER[] NOT NULL DEFAULT ARRAY[14, 3],
  grace_days           INTEGER NOT NULL DEFAULT 14 CHECK (grace_days BETWEEN 0 AND 60),
  history_months       INTEGER NOT NULL DEFAULT 12 CHECK (history_months BETWEEN 1 AND 60),
  level_developing     NUMERIC(3,1) NOT NULL DEFAULT 2 CHECK (level_developing BETWEEN 1 AND 4),
  level_competent      NUMERIC(3,1) NOT NULL DEFAULT 3 CHECK (level_competent BETWEEN 1 AND 4),
  level_advanced       NUMERIC(3,1) NOT NULL DEFAULT 4 CHECK (level_advanced BETWEEN 1 AND 4),
  score_fallback_pct   INTEGER NOT NULL DEFAULT 70 CHECK (score_fallback_pct BETWEEN 1 AND 100),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by_admin     UUID,
  CHECK (level_developing <= level_competent AND level_competent <= level_advanced)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_training_settings_system ON sim.training_settings ((team_id IS NULL)) WHERE team_id IS NULL;
INSERT INTO sim.training_settings (team_id)
SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM sim.training_settings WHERE team_id IS NULL);

-- ── 2. Team subscriptions and seats: new columns ─────────────────────────────
ALTER TABLE sim.team_subscriptions ADD COLUMN IF NOT EXISTS team_name     TEXT;
ALTER TABLE sim.team_subscriptions ADD COLUMN IF NOT EXISTS history_until TIMESTAMPTZ;
ALTER TABLE sim.team_subscriptions ADD COLUMN IF NOT EXISTS grace_until   TIMESTAMPTZ;
ALTER TABLE sim.team_subscriptions ADD COLUMN IF NOT EXISTS ended_at      TIMESTAMPTZ;
ALTER TABLE sim.team_subscriptions DROP CONSTRAINT IF EXISTS team_subscriptions_status_check;
ALTER TABLE sim.team_subscriptions ADD CONSTRAINT team_subscriptions_status_check
  CHECK (status IN ('active', 'grace', 'ended', 'cancelled', 'expired', 'past_due'));

ALTER TABLE sim.team_subscription_seats ADD COLUMN IF NOT EXISTS revoked_at     TIMESTAMPTZ;
ALTER TABLE sim.team_subscription_seats ADD COLUMN IF NOT EXISTS invited_name   TEXT;
ALTER TABLE sim.team_subscription_seats ADD COLUMN IF NOT EXISTS invite_sent_at TIMESTAMPTZ;

-- ── 3. Instructors (T2: the owner is always an instructor, implicit) ─────────
CREATE TABLE IF NOT EXISTS sim.training_instructors (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id       UUID NOT NULL REFERENCES sim.team_subscriptions(id) ON DELETE CASCADE,
  email         TEXT NOT NULL CHECK (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  display_name  TEXT,
  user_id       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'removed')),
  invite_token  TEXT NOT NULL DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  invited_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  invited_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at   TIMESTAMPTZ,
  removed_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_training_instructors_email ON sim.training_instructors (team_id, lower(email)) WHERE status <> 'removed';
CREATE UNIQUE INDEX IF NOT EXISTS uq_training_instructors_token ON sim.training_instructors (invite_token);
CREATE INDEX IF NOT EXISTS idx_training_instructors_user ON sim.training_instructors (user_id) WHERE user_id IS NOT NULL;

-- ── 4. Cohorts (T3) ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sim.training_cohorts (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id                UUID NOT NULL REFERENCES sim.team_subscriptions(id) ON DELETE CASCADE,
  cohort_reference       TEXT NOT NULL DEFAULT '',
  name                   TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description            TEXT CHECK (description IS NULL OR char_length(description) <= 1000),
  start_date             DATE,
  end_date               DATE,
  requires_confirmation  BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted             BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at             TIMESTAMPTZ,
  created_by             UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by             UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_training_cohorts_team ON sim.training_cohorts (team_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_training_cohorts_reference ON sim.training_cohorts (cohort_reference);

CREATE TABLE IF NOT EXISTS sim.training_cohort_members (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id  UUID NOT NULL REFERENCES sim.training_cohorts(id) ON DELETE CASCADE,
  seat_id    UUID NOT NULL REFERENCES sim.team_subscription_seats(id) ON DELETE CASCADE,
  added_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  added_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cohort_id, seat_id)
);
CREATE INDEX IF NOT EXISTS idx_training_cohort_members_seat ON sim.training_cohort_members (seat_id);

CREATE TABLE IF NOT EXISTS sim.training_cohort_instructors (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id      UUID NOT NULL REFERENCES sim.training_cohorts(id) ON DELETE CASCADE,
  instructor_id  UUID NOT NULL REFERENCES sim.training_instructors(id) ON DELETE CASCADE,
  added_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cohort_id, instructor_id)
);
CREATE INDEX IF NOT EXISTS idx_training_cohort_instructors_instr ON sim.training_cohort_instructors (instructor_id);

-- ── 5. Assignments (T5) ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sim.training_assignments (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id             UUID NOT NULL REFERENCES sim.training_cohorts(id) ON DELETE CASCADE,
  assignment_reference  TEXT NOT NULL DEFAULT '',
  title                 TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  instructions          TEXT CHECK (instructions IS NULL OR char_length(instructions) <= 2000),
  kind                  TEXT NOT NULL CHECK (kind IN ('path', 'scenario')),
  path_id               UUID REFERENCES sim.learning_paths(id) ON DELETE SET NULL,
  scenario_id           UUID REFERENCES sim.scenarios(id) ON DELETE SET NULL,
  role_id               TEXT,
  due_date              DATE,
  pass_mark             INTEGER CHECK (pass_mark IS NULL OR pass_mark BETWEEN 1 AND 100),
  is_deleted            BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at            TIMESTAMPTZ,
  created_by            UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by            UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((kind = 'path' AND path_id IS NOT NULL) OR (kind = 'scenario' AND scenario_id IS NOT NULL) OR is_deleted)
);
CREATE INDEX IF NOT EXISTS idx_training_assignments_cohort ON sim.training_assignments (cohort_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_training_assignments_due ON sim.training_assignments (due_date) WHERE NOT is_deleted AND due_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_training_assignments_reference ON sim.training_assignments (assignment_reference);

-- "Already sent" markers so the daily job never repeats a reminder (rule 80).
CREATE TABLE IF NOT EXISTS sim.training_assignment_reminders (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id  UUID NOT NULL REFERENCES sim.training_assignments(id) ON DELETE CASCADE,
  seat_id        UUID NOT NULL REFERENCES sim.team_subscription_seats(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('before', 'overdue')),
  sent_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (assignment_id, seat_id, kind)
);

-- Renewal / grace / digest markers per team and period.
CREATE TABLE IF NOT EXISTS sim.training_team_notices (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id   UUID NOT NULL REFERENCES sim.team_subscriptions(id) ON DELETE CASCADE,
  kind      TEXT NOT NULL,
  period    TEXT NOT NULL,
  sent_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (team_id, kind, period)
);

-- ── 6. Certificates: requests, status, snapshot (T7, T8, T12) ────────────────
CREATE TABLE IF NOT EXISTS sim.certificate_requests (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  template_code   TEXT NOT NULL,
  team_id         UUID REFERENCES sim.team_subscriptions(id) ON DELETE SET NULL,
  cohort_id       UUID REFERENCES sim.training_cohorts(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'returned')),
  evidence        JSONB NOT NULL DEFAULT '{}'::jsonb,
  decided_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at      TIMESTAMPTZ,
  comment         TEXT CHECK (comment IS NULL OR char_length(comment) <= 2000),
  certificate_id  UUID REFERENCES sim.certificates(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_certificate_requests_waiting ON sim.certificate_requests (user_id, template_code) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS idx_certificate_requests_team ON sim.certificate_requests (team_id, status);

ALTER TABLE sim.certificates ADD COLUMN IF NOT EXISTS status            TEXT NOT NULL DEFAULT 'valid';
ALTER TABLE sim.certificates ADD COLUMN IF NOT EXISTS revoked_at        TIMESTAMPTZ;
ALTER TABLE sim.certificates ADD COLUMN IF NOT EXISTS revoked_by        UUID;
ALTER TABLE sim.certificates ADD COLUMN IF NOT EXISTS revoke_reason     TEXT;
ALTER TABLE sim.certificates ADD COLUMN IF NOT EXISTS competency_levels JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE sim.certificates ADD COLUMN IF NOT EXISTS team_id           UUID;
ALTER TABLE sim.certificates ADD COLUMN IF NOT EXISTS template_code     TEXT;
ALTER TABLE sim.certificates DROP CONSTRAINT IF EXISTS certificates_status_check;
ALTER TABLE sim.certificates ADD CONSTRAINT certificates_status_check CHECK (status IN ('valid', 'revoked'));
ALTER TABLE sim.certificates DROP CONSTRAINT IF EXISTS certificates_certificate_type_check;
ALTER TABLE sim.certificates ADD CONSTRAINT certificates_certificate_type_check
  CHECK (certificate_type IN ('module_completion', 'role_mastery', 'methodology_expert', 'professional', 'verified', 'collaborative_session'));
CREATE INDEX IF NOT EXISTS idx_sim_certificates_team ON sim.certificates (team_id) WHERE team_id IS NOT NULL;
-- Learners no longer write their own certificates: the server issues them (sim.training_certificate_check, v1742).
DROP POLICY IF EXISTS "certificates_insert_service" ON sim.certificates;
REVOKE INSERT, UPDATE, DELETE ON sim.certificates FROM anon, authenticated;

-- ── 7. Rubric criterion → role competency (T6a) ──────────────────────────────
ALTER TABLE sim.scenario_rubrics ADD COLUMN IF NOT EXISTS competency_key TEXT;

-- ── 8. Team payments (T9) ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sim.team_payments (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id            UUID REFERENCES sim.team_subscriptions(id) ON DELETE SET NULL,
  payer_user_id      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reference          TEXT NOT NULL,
  paynow_reference   TEXT NOT NULL,
  action             TEXT NOT NULL CHECK (action IN ('buy', 'renew', 'add_seats', 'admin_adjust')),
  seats              INTEGER NOT NULL CHECK (seats >= 0),
  billing_cycle      TEXT CHECK (billing_cycle IN ('monthly', 'yearly')),
  amount             NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency           TEXT NOT NULL DEFAULT 'USD',
  period_start       TIMESTAMPTZ,
  period_end         TIMESTAMPTZ,
  note               TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_team_payments_paynow ON sim.team_payments (paynow_reference);
CREATE INDEX IF NOT EXISTS idx_team_payments_team ON sim.team_payments (team_id, created_at DESC);

-- ── 9. Catalogue: per-seat team plan (T9a) ───────────────────────────────────
-- plan_type 'sim_team' added to the live CHECK (kept values), two inactive rows at price 0.
DO $do$
DECLARE
  v_name TEXT := (SELECT c.conname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
                   WHERE c.conrelid = 'public.subscription_plans'::regclass AND c.contype = 'c' AND a.attname = 'plan_type' LIMIT 1);
  v_def  TEXT;
  v_vals TEXT[];
BEGIN
  IF v_name IS NOT NULL THEN
    v_def := (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conname = v_name AND c.conrelid = 'public.subscription_plans'::regclass);
    IF v_def !~ '\msim_team\M' THEN
      -- The rule may list values one by one ('basic'::text, …) or as one array literal ('{basic,enterprise,…}'):
      -- split both forms, and keep every plan type already used so the new rule never rejects an existing row.
      v_vals := ARRAY(
        SELECT DISTINCT btrim(x, ' "') FROM (
          SELECT unnest(string_to_array(btrim(m[1], '{}'), ',')) AS x FROM regexp_matches(v_def, '''([^'']+)''', 'g') AS m
          UNION ALL
          SELECT sp.plan_type::TEXT FROM public.subscription_plans sp WHERE sp.plan_type IS NOT NULL) v
         WHERE btrim(x, ' "') <> '' AND btrim(x, ' "') <> 'sim_team');
      EXECUTE format('ALTER TABLE public.subscription_plans DROP CONSTRAINT %I', v_name);
      EXECUTE format('ALTER TABLE public.subscription_plans ADD CONSTRAINT %I CHECK (plan_type = ANY (%L::text[]))', v_name, array_append(v_vals, 'sim_team'));
    END IF;
  END IF;
END $do$;

INSERT INTO public.subscription_plans (plan_name, plan_type, billing_cycle, price, currency, member_limit, project_limit,
                                       additional_member_price, features, platform_included, simulator_included,
                                       is_popular, is_active, display_order)
SELECT v.plan_name, 'sim_team', v.billing_cycle, 0, 'USD', 1, NULL, 0,
       jsonb_build_object('product', 'sim_team', 'per_seat', TRUE,
                          'note', 'Simulator training team: price per seat. Set it in Admin before switching the module on (v1741).'),
       FALSE, TRUE, FALSE, FALSE, v.display_order
  FROM (VALUES ('Simulator training team — monthly (per seat)', 'monthly', 950),
               ('Simulator training team — yearly (per seat)',  'yearly',  951)) AS v(plan_name, billing_cycle, display_order)
 WHERE NOT EXISTS (SELECT 1 FROM public.subscription_plans s WHERE s.plan_type = 'sim_team' AND s.billing_cycle = v.billing_cycle);

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'subscription_plans' AND column_name = 'catalog_scope') THEN
    EXECUTE 'UPDATE public.subscription_plans SET catalog_scope = ''simulator'' WHERE plan_type = ''sim_team''';
  END IF;
END $do$;

-- The "Training team" page is also where people buy a team, so the module is offered on the free Simulator plan too
-- (everyone can see Buy team seats); Admin can change this in Module access.
UPDATE public.module_access_plan_settings SET included = TRUE, updated_at = NOW()
 WHERE module_code = 'sim_training_buyers' AND plan_key = 'simulator:free' AND NOT included AND updated_by_admin IS NULL;

-- ── 10. RLS on, no client access (written out so the tenant-RLS check sees each table, rule 81) ──
ALTER TABLE sim.training_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.training_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.training_cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.training_cohort_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.training_cohort_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.training_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.training_assignment_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.training_team_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.certificate_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.team_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sim.training_settings FROM anon, authenticated;
REVOKE ALL ON sim.training_instructors FROM anon, authenticated;
REVOKE ALL ON sim.training_cohorts FROM anon, authenticated;
REVOKE ALL ON sim.training_cohort_members FROM anon, authenticated;
REVOKE ALL ON sim.training_cohort_instructors FROM anon, authenticated;
REVOKE ALL ON sim.training_assignments FROM anon, authenticated;
REVOKE ALL ON sim.training_assignment_reminders FROM anon, authenticated;
REVOKE ALL ON sim.training_team_notices FROM anon, authenticated;
REVOKE ALL ON sim.certificate_requests FROM anon, authenticated;
REVOKE ALL ON sim.team_payments FROM anon, authenticated;

-- Unused corporate licence / white-label tables (v74/v77): lock, do not delete (T12). Only touched when present.
DO $do$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['corporate_licenses', 'corporate_users', 'corporate_analytics', 'bulk_invitations',
                           'white_label_configs', 'lms_integrations', 'sso_configurations', 'analytics_export_jobs', 'api_keys'] LOOP
    IF to_regclass('sim.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE sim.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON sim.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
  IF to_regclass('sim.corporate_dashboard') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON sim.corporate_dashboard FROM anon, authenticated';
  END IF;
END $do$;

-- ── 11. Display IDs (rules 16.1 / 16.2; Admin rules seeded by Admin SQL v291) ─
DROP TRIGGER IF EXISTS trg_training_cohorts_display_id ON sim.training_cohorts;
CREATE TRIGGER trg_training_cohorts_display_id
  AFTER INSERT ON sim.training_cohorts
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.training_cohorts', 'cohort_reference');
DROP TRIGGER IF EXISTS trg_training_assignments_display_id ON sim.training_assignments;
CREATE TRIGGER trg_training_assignments_display_id
  AFTER INSERT ON sim.training_assignments
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.training_assignments', 'assignment_reference');

-- ── 12. Registry ─────────────────────────────────────────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('training_settings', 'Simulator training teams: system defaults (minimum seats, reminders, grace, competence thresholds) — v1373', true, true),
  ('training_instructors', 'Simulator training teams: instructors named by the team owner — v1373', false, true),
  ('training_cohorts', 'Simulator training teams: cohorts (classes) of seat holders — v1373', false, true),
  ('training_cohort_members', 'Simulator training teams: which seat holders are in which cohort — v1373', false, true),
  ('training_cohort_instructors', 'Simulator training teams: which instructors teach which cohort — v1373', false, true),
  ('training_assignments', 'Simulator training teams: learning paths or scenarios set for a cohort with a due date — v1373', false, true),
  ('training_assignment_reminders', 'Simulator training teams: reminders already sent per assignment and learner — v1373', true, true),
  ('training_team_notices', 'Simulator training teams: renewal, grace and digest notices already sent — v1373', true, true),
  ('certificate_requests', 'Simulator certificates waiting for an instructor to confirm — v1373', false, true),
  ('team_payments', 'Simulator training team payments through Paynow (buy, renew, add seats) — v1373', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

-- Check: settings row, catalogue rows (inactive), certificate insert policy gone.
SELECT (SELECT count(*) FROM sim.training_settings WHERE team_id IS NULL) AS settings_rows,
       (SELECT count(*) FROM public.subscription_plans WHERE plan_type = 'sim_team') AS team_plan_rows,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'sim' AND tablename = 'certificates' AND cmd = 'INSERT') AS certificate_insert_policies;
