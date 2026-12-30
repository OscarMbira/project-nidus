-- =============================================================================
-- v1705 — v1368 Benefits that survive closure (module 3, 'benefits_after_closure') — foundation
-- PRD: projectprd/v1368_benefits_after_closure_PRD.md · Plan: projectplan/v1368_benefits_after_closure_plan.md
--
--   public.benefit_aftercare                 one row per benefit handed over at closure (B2): next measurement
--                                            date, review-by date, tracking state, end proposal and decision (B5)
--   public.benefit_aftercare_events          history: handover, measurement, extend, end proposed / confirmed /
--                                            sent back, owner reassigned (Audit tab, PMO list)
--   public.benefits_after_closure_settings   Admin defaults row + one optional row per organisation (B7)
--   sim.practice_benefits                    practice benefits per practice project (B1); benefit_code from Admin
--                                            ID Generation (rule 16.2, Admin SQL v286)
--   sim.practice_benefit_measurements        measurements of a practice benefit
--   sim.benefit_aftercare / _events          as public, for practice benefits
--
-- The aftercare tables and the settings table have row-level security on and no client grants: Platform and
-- Simulator use the SECURITY DEFINER functions in v1706 (rule 81). The practice benefit tables are the learner's
-- own records, read and written directly under row-level security (their practice projects only).
-- Idempotent. Run order: v1705 → v1706 → v1707 → v1708 → v1709 → re-run v1251 (Planner wall) → v1710 (tests).
-- Admin: v285 (defaults), v286 (ID rule for sim.practice_benefits).
-- =============================================================================

-- ── 1. Platform aftercare ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.benefit_aftercare (
  benefit_id        UUID PRIMARY KEY REFERENCES public.benefits(id) ON DELETE CASCADE,
  account_id        UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id        UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  state             TEXT NOT NULL DEFAULT 'tracking' CHECK (state IN ('tracking', 'end_proposed', 'ended')),
  next_due_date     DATE,
  review_by_date    DATE NOT NULL,
  handed_over_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  handed_over_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  proposed_status   TEXT CHECK (proposed_status IS NULL OR proposed_status IN ('realized', 'partially_realized', 'lost')),
  closing_note      TEXT CHECK (closing_note IS NULL OR length(closing_note) <= 2000),
  proposed_at       TIMESTAMPTZ,
  proposed_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at        TIMESTAMPTZ,
  decided_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  decision_comment  TEXT CHECK (decision_comment IS NULL OR length(decision_comment) <= 2000),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_benefit_aftercare_account ON public.benefit_aftercare (account_id, state);
CREATE INDEX IF NOT EXISTS idx_benefit_aftercare_project ON public.benefit_aftercare (project_id);
CREATE INDEX IF NOT EXISTS idx_benefit_aftercare_due ON public.benefit_aftercare (next_due_date) WHERE state = 'tracking';
COMMENT ON TABLE public.benefit_aftercare IS
  'v1368: after-closure tracking of a benefit (handover, next measurement, review-by date, end proposal). Read and written only through benefits_after_closure_* functions (v1706).';

CREATE TABLE IF NOT EXISTS public.benefit_aftercare_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  benefit_id  UUID NOT NULL REFERENCES public.benefits(id) ON DELETE CASCADE,
  account_id  UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id  UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  event_type  TEXT NOT NULL CHECK (event_type IN ('handover', 'measurement', 'extend', 'end_proposed', 'end_confirmed',
                                                  'end_sent_back', 'owner_reassigned', 'advance')),
  actor_id    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_benefit_aftercare_events_benefit ON public.benefit_aftercare_events (benefit_id, created_at);
CREATE INDEX IF NOT EXISTS idx_benefit_aftercare_events_account ON public.benefit_aftercare_events (account_id, created_at);

-- ── 2. Settings (B7): defaults row (account_id IS NULL) + organisation rows ──
CREATE TABLE IF NOT EXISTS public.benefits_after_closure_settings (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  review_by_months  INTEGER NOT NULL DEFAULT 12 CHECK (review_by_months BETWEEN 1 AND 120),
  lead_days         INTEGER NOT NULL DEFAULT 7 CHECK (lead_days BETWEEN 0 AND 60),
  escalation_days   INTEGER NOT NULL DEFAULT 14 CHECK (escalation_days BETWEEN 1 AND 120),
  updated_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_admin  UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_benefits_after_closure_settings_account
  ON public.benefits_after_closure_settings (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid));
INSERT INTO public.benefits_after_closure_settings (account_id, review_by_months, lead_days, escalation_days)
SELECT NULL, 12, 7, 14
WHERE NOT EXISTS (SELECT 1 FROM public.benefits_after_closure_settings WHERE account_id IS NULL);
COMMENT ON TABLE public.benefits_after_closure_settings IS
  'v1368: Benefits after closure settings. Row with account_id NULL = system defaults (Admin, v285); other rows = organisation overrides (PMO admin, v1706).';

-- ── 3. Simulator practice benefits (B1) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS sim.practice_benefits (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_project_id        UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  benefit_code               VARCHAR(100) NOT NULL DEFAULT '',
  benefit_name               VARCHAR(200) NOT NULL,
  benefit_description        TEXT,
  benefit_category           VARCHAR(50) NOT NULL DEFAULT 'financial'
                             CHECK (benefit_category IN ('financial', 'operational', 'strategic', 'compliance', 'customer',
                                                         'employee', 'technology', 'environmental')),
  benefit_type               VARCHAR(50) NOT NULL DEFAULT 'quantifiable'
                             CHECK (benefit_type IN ('quantifiable', 'qualitative', 'intangible')),
  measurement_unit           VARCHAR(50),
  baseline_value             NUMERIC(15,2),
  target_value               NUMERIC(15,2),
  current_value              NUMERIC(15,2),
  realized_value             NUMERIC(15,2),
  benefit_status             VARCHAR(50) NOT NULL DEFAULT 'identified'
                             CHECK (benefit_status IN ('identified', 'planned', 'in_progress', 'realized', 'partially_realized',
                                                       'lost', 'cancelled')),
  owner_user_id              UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  tracking_frequency         VARCHAR(50) NOT NULL DEFAULT 'monthly'
                             CHECK (tracking_frequency IN ('weekly', 'monthly', 'quarterly', 'annually', 'on_demand')),
  expected_realization_date  DATE,
  actual_realization_date    DATE,
  last_measured_date         DATE,
  user_id                    UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_by                 UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by                 UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted                 BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at                 TIMESTAMPTZ,
  deleted_by                 UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_practice_benefits_project ON sim.practice_benefits (practice_project_id) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_practice_benefits_owner ON sim.practice_benefits (owner_user_id) WHERE NOT is_deleted;
COMMENT ON TABLE sim.practice_benefits IS
  'v1368: practice benefits of a practice project (owner, target, tracking frequency). Handed over at practice closure (sim.benefit_aftercare).';

CREATE TABLE IF NOT EXISTS sim.practice_benefit_measurements (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_benefit_id  UUID NOT NULL REFERENCES sim.practice_benefits(id) ON DELETE CASCADE,
  measurement_date     DATE NOT NULL DEFAULT CURRENT_DATE,
  measurement_value    NUMERIC(15,2) NOT NULL,
  data_quality         VARCHAR(50) NOT NULL DEFAULT 'good'
                       CHECK (data_quality IN ('excellent', 'good', 'fair', 'poor', 'unknown')),
  notes                TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  user_id              UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted           BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_practice_benefit_measurements_benefit
  ON sim.practice_benefit_measurements (practice_benefit_id, measurement_date) WHERE NOT is_deleted;

CREATE TABLE IF NOT EXISTS sim.benefit_aftercare (
  practice_benefit_id  UUID PRIMARY KEY REFERENCES sim.practice_benefits(id) ON DELETE CASCADE,
  practice_project_id  UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  state                TEXT NOT NULL DEFAULT 'tracking' CHECK (state IN ('tracking', 'end_proposed', 'ended')),
  next_due_date        DATE,
  review_by_date       DATE NOT NULL,
  handed_over_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  handed_over_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  proposed_status      TEXT CHECK (proposed_status IS NULL OR proposed_status IN ('realized', 'partially_realized', 'lost')),
  closing_note         TEXT CHECK (closing_note IS NULL OR length(closing_note) <= 2000),
  proposed_at          TIMESTAMPTZ,
  proposed_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at           TIMESTAMPTZ,
  decided_by           UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  decision_comment     TEXT CHECK (decision_comment IS NULL OR length(decision_comment) <= 2000),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sim_benefit_aftercare_project ON sim.benefit_aftercare (practice_project_id, state);

CREATE TABLE IF NOT EXISTS sim.benefit_aftercare_events (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_benefit_id  UUID NOT NULL REFERENCES sim.practice_benefits(id) ON DELETE CASCADE,
  practice_project_id  UUID REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  event_type           TEXT NOT NULL CHECK (event_type IN ('handover', 'measurement', 'extend', 'end_proposed', 'end_confirmed',
                                                           'end_sent_back', 'owner_reassigned', 'advance')),
  actor_id             UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  details              JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sim_benefit_aftercare_events_benefit ON sim.benefit_aftercare_events (practice_benefit_id, created_at);

-- ── 4. Row-level security ────────────────────────────────────────────────────
-- Aftercare, events, settings: no client policies and no client grants (functions only, rule 81).
ALTER TABLE public.benefit_aftercare ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.benefit_aftercare_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.benefits_after_closure_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.benefit_aftercare ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.benefit_aftercare_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.benefit_aftercare, public.benefit_aftercare_events, public.benefits_after_closure_settings FROM anon, authenticated;
REVOKE ALL ON sim.benefit_aftercare, sim.benefit_aftercare_events FROM anon, authenticated;
GRANT ALL ON public.benefit_aftercare, public.benefit_aftercare_events, public.benefits_after_closure_settings TO service_role;
GRANT ALL ON sim.benefit_aftercare, sim.benefit_aftercare_events TO service_role;

-- Practice benefits: the learner's own practice projects (and a PMO admin of them), set helpers only.
ALTER TABLE sim.practice_benefits ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.practice_benefit_measurements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sim.practice_benefits, sim.practice_benefit_measurements FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON sim.practice_benefits, sim.practice_benefit_measurements TO authenticated;
GRANT ALL ON sim.practice_benefits, sim.practice_benefit_measurements TO service_role;

DROP POLICY IF EXISTS practice_benefits_select ON sim.practice_benefits;
CREATE POLICY practice_benefits_select ON sim.practice_benefits FOR SELECT TO authenticated
  USING (practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()));
DROP POLICY IF EXISTS practice_benefits_insert ON sim.practice_benefits;
CREATE POLICY practice_benefits_insert ON sim.practice_benefits FOR INSERT TO authenticated
  WITH CHECK (practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()) AND user_id = auth.uid());
DROP POLICY IF EXISTS practice_benefits_update ON sim.practice_benefits;
CREATE POLICY practice_benefits_update ON sim.practice_benefits FOR UPDATE TO authenticated
  USING (practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()))
  WITH CHECK (practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()));
DROP POLICY IF EXISTS practice_benefits_delete ON sim.practice_benefits;
CREATE POLICY practice_benefits_delete ON sim.practice_benefits FOR DELETE TO authenticated
  USING (practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()));

DROP POLICY IF EXISTS practice_benefit_measurements_select ON sim.practice_benefit_measurements;
CREATE POLICY practice_benefit_measurements_select ON sim.practice_benefit_measurements FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM sim.practice_benefits b WHERE b.id = practice_benefit_measurements.practice_benefit_id
                   AND b.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())));
DROP POLICY IF EXISTS practice_benefit_measurements_insert ON sim.practice_benefit_measurements;
CREATE POLICY practice_benefit_measurements_insert ON sim.practice_benefit_measurements FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM sim.practice_benefits b WHERE b.id = practice_benefit_measurements.practice_benefit_id
                   AND b.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())));
DROP POLICY IF EXISTS practice_benefit_measurements_update ON sim.practice_benefit_measurements;
CREATE POLICY practice_benefit_measurements_update ON sim.practice_benefit_measurements FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM sim.practice_benefits b WHERE b.id = practice_benefit_measurements.practice_benefit_id
                   AND b.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())));
DROP POLICY IF EXISTS practice_benefit_measurements_delete ON sim.practice_benefit_measurements;
CREATE POLICY practice_benefit_measurements_delete ON sim.practice_benefit_measurements FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM sim.practice_benefits b WHERE b.id = practice_benefit_measurements.practice_benefit_id
                   AND b.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())));

-- ── 5. Practice benefit code from Admin ID Generation (rule 16.2; rule seeded by Admin v286) ──
DROP TRIGGER IF EXISTS trg_sim_practice_benefits_display_id ON sim.practice_benefits;
CREATE TRIGGER trg_sim_practice_benefits_display_id
  AFTER INSERT ON sim.practice_benefits
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.practice_benefits', 'benefit_code');

-- updated_at on the practice tables
CREATE OR REPLACE FUNCTION sim.bac_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = sim
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_practice_benefits_updated_at ON sim.practice_benefits;
CREATE TRIGGER trg_practice_benefits_updated_at BEFORE UPDATE ON sim.practice_benefits
  FOR EACH ROW EXECUTE FUNCTION sim.bac_touch_updated_at();
DROP TRIGGER IF EXISTS trg_practice_benefit_measurements_updated_at ON sim.practice_benefit_measurements;
CREATE TRIGGER trg_practice_benefit_measurements_updated_at BEFORE UPDATE ON sim.practice_benefit_measurements
  FOR EACH ROW EXECUTE FUNCTION sim.bac_touch_updated_at();

-- ── 6. Registry (database_tables) ────────────────────────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('benefit_aftercare', 'v1368 Benefits after closure: one row per benefit handed over at closure (next measurement, review-by date, tracking state, end decision; public and sim)', false, true),
  ('benefit_aftercare_events', 'v1368 Benefits after closure: history of handover, measurements, extensions, end proposals and decisions, owner changes (public and sim)', true, true),
  ('benefits_after_closure_settings', 'v1368 Benefits after closure: Admin defaults and organisation settings (review-by months, reminder lead days, escalation days)', true, true),
  ('practice_benefits', 'v1368 Simulator: practice benefits of a practice project (owner, target, tracking frequency)', false, true),
  ('practice_benefit_measurements', 'v1368 Simulator: measurements of a practice benefit', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();
