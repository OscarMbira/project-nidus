-- =============================================================================
-- v1689 — v1365 Early warning (module 1, 'early_warning') — foundation
-- PRD projectprd/v1365_early_warning_project_health_PRD.md (E1–E12) ·
-- Plan projectplan/v1365_early_warning_project_health_plan.md §2.
--
-- 1. Module access for a given person / organisation (the nightly job has no signed-in user).
--    module_plan_keys_for / module_available_for; the Step 0 "_for_me" functions now delegate (same results).
-- 2. Tables (public + sim): signals catalogue (public only), thresholds, measurements, warnings, project status.
--    Row-level security on, no client grants: everything goes through SECURITY DEFINER functions (v1691).
-- 3. The twelve signals with the agreed starting thresholds (E12).
-- 4. Display IDs for warnings (Admin ID generation, Admin SQL v282), retention (E11), registry.
--
-- Run order: v1689 → v1690 → v1691 → v1692 → v1251 (Planner wall) → Admin v282, v283 → v1693 (tests).
-- Idempotent.
-- =============================================================================

-- ── 1. Module access for a given person / organisation ──────────────────────
-- Plan keys of an app for a person (Simulator: their own subscriptions) or an organisation (Platform / Planner).
CREATE OR REPLACE FUNCTION public.module_plan_keys_for(p_app TEXT, p_auth_user UUID, p_account UUID)
RETURNS TEXT[]
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_edition TEXT;
  v_keys    TEXT[];
BEGIN
  IF p_app = 'simulator' THEN
    IF p_auth_user IS NULL THEN RETURN ARRAY[]::TEXT[]; END IF;
    v_keys := ARRAY(
      SELECT DISTINCT 'simulator:' || ss.plan_type
        FROM sim.simulator_subscriptions ss
       WHERE ss.user_id = p_auth_user AND ss.status IN ('active', 'trialing')
         AND (ss.expires_at IS NULL OR ss.expires_at > NOW() OR COALESCE(ss.is_lifetime, FALSE))
      UNION
      SELECT 'simulator:team'
       WHERE EXISTS (SELECT 1 FROM sim.team_subscription_seats s
                       JOIN sim.team_subscriptions t ON t.id = s.team_subscription_id
                      WHERE s.user_id = p_auth_user AND s.status = 'claimed' AND t.status = 'active'
                        AND (t.expires_at IS NULL OR t.expires_at > NOW())));
    v_keys := ARRAY(SELECT k.plan_key FROM public.module_access_plan_keys k WHERE k.plan_key = ANY (v_keys) ORDER BY k.sort_order);
    IF cardinality(v_keys) = 0 THEN v_keys := ARRAY['simulator:free']; END IF;
    RETURN v_keys;
  END IF;

  IF p_app NOT IN ('platform', 'planner') OR p_account IS NULL THEN RETURN ARRAY[]::TEXT[]; END IF;
  v_edition := (SELECT a.product_edition FROM public.accounts a WHERE a.id = p_account);

  IF v_edition = 'planner' THEN
    RETURN ARRAY[CASE WHEN COALESCE((public.account_planner_status(p_account) ->> 'is_paid')::BOOLEAN, FALSE)
                      THEN 'planner:paid' ELSE 'planner:trial' END];
  END IF;

  v_keys := ARRAY(
    SELECT DISTINCT 'platform:' || candidate.plan_type
      FROM public.platform_subscriptions ps
      CROSS JOIN LATERAL (
        SELECT ps.plan_type AS plan_type
        UNION SELECT 'lifetime' WHERE ps.plan_type LIKE 'lifetime\_%'
        UNION SELECT substring(ps.plan_type FROM 10) WHERE ps.plan_type LIKE 'lifetime\_%'
      ) candidate
     WHERE ps.account_id = p_account
       AND ps.status = 'active' AND NOT COALESCE(ps.is_trial, FALSE)
       AND (ps.expires_at IS NULL OR ps.expires_at > NOW() OR COALESCE(ps.is_in_grace_period, FALSE)));
  v_keys := ARRAY(SELECT k.plan_key FROM public.module_access_plan_keys k WHERE k.plan_key = ANY (v_keys) ORDER BY k.sort_order);
  IF cardinality(v_keys) = 0 THEN v_keys := ARRAY['platform:trial']; END IF;
  RETURN v_keys;
END;
$$;

-- Step 0 function, unchanged result: the signed-in person's keys.
CREATE OR REPLACE FUNCTION public.module_plan_keys_for_me(p_app TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN ARRAY[]::TEXT[]; END IF;
  RETURN public.module_plan_keys_for(
    p_app, auth.uid(),
    CASE WHEN p_app IN ('platform', 'planner') THEN public.auth_user_current_account_id() END);
END;
$$;

-- One module for a given person / organisation (same rule as module_available).
CREATE OR REPLACE FUNCTION public.module_available_for(p_module_code TEXT, p_app TEXT, p_auth_user UUID, p_account UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_override BOOLEAN;
BEGIN
  IF p_app NOT IN ('platform', 'simulator', 'planner') THEN RETURN FALSE; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.module_access_modules m
                  WHERE m.module_code = p_module_code AND m.is_active AND p_app = ANY (m.apps)) THEN
    RETURN FALSE;
  END IF;
  IF p_account IS NOT NULL THEN
    v_override := (SELECT o.is_enabled FROM public.module_access_overrides o
                    WHERE o.module_code = p_module_code AND o.account_id = p_account);
    IF v_override IS NOT NULL THEN RETURN v_override; END IF;
  END IF;
  RETURN public.module_flag_enabled(p_module_code)
     AND EXISTS (SELECT 1 FROM public.module_access_plan_settings s
                  WHERE s.module_code = p_module_code AND s.included
                    AND s.plan_key = ANY (public.module_plan_keys_for(p_app, p_auth_user, p_account)));
END;
$$;

-- Step 0 function, unchanged result.
CREATE OR REPLACE FUNCTION public.module_available(p_module_code TEXT, p_app TEXT DEFAULT 'platform')
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
BEGIN
  IF p_app NOT IN ('platform', 'simulator', 'planner') OR auth.uid() IS NULL THEN RETURN FALSE; END IF;
  RETURN public.module_available_for(p_module_code, p_app, auth.uid(), public.auth_user_current_account_id());
END;
$$;

REVOKE ALL ON FUNCTION public.module_plan_keys_for(TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.module_available_for(TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.module_plan_keys_for(TEXT, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.module_available_for(TEXT, TEXT, UUID, UUID) TO service_role;

-- ── 2. Signals catalogue (system rows; Admin edits the defaults, Admin SQL v283) ──
CREATE TABLE IF NOT EXISTS public.early_warning_signals (
  signal_code        TEXT PRIMARY KEY CHECK (signal_code ~ '^[a-z][a-z0-9_]*$'),
  signal_group       TEXT NOT NULL CHECK (signal_group IN ('schedule', 'risk', 'cost', 'activity')),
  label              TEXT NOT NULL,
  description        TEXT NOT NULL,
  apps               TEXT[] NOT NULL DEFAULT ARRAY['platform', 'simulator']::TEXT[],
  unit               TEXT NOT NULL CHECK (unit IN ('days', 'percent', 'count', 'ratio', 'flag')),
  comparison         TEXT NOT NULL CHECK (comparison IN ('lte', 'lt', 'gte')),
  default_watch      NUMERIC NOT NULL,
  default_at_risk    NUMERIC,
  is_enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  params             JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason_template    TEXT NOT NULL,
  next_step          TEXT NOT NULL,
  not_measured_hint  TEXT NOT NULL,
  learning_tip       TEXT NOT NULL,
  sort_order         INT NOT NULL DEFAULT 100,
  updated_by_admin   UUID,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT early_warning_signals_apps_chk CHECK (apps <@ ARRAY['platform', 'simulator', 'planner']::TEXT[])
);
COMMENT ON TABLE public.early_warning_signals IS
  'v1365: early-warning signal catalogue (system defaults, E12). Reason / next step / hint / tip text is shown to users; {value} {watch} {at_risk} {extra} are filled by the engine.';

ALTER TABLE public.early_warning_signals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.early_warning_signals FROM anon, authenticated;
GRANT ALL ON public.early_warning_signals TO service_role;

-- ── 3. Thresholds (organisation / project overrides, E4) ────────────────────
CREATE TABLE IF NOT EXISTS public.early_warning_thresholds (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope          TEXT NOT NULL CHECK (scope IN ('organisation', 'project')),
  account_id     UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id     UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  signal_code    TEXT NOT NULL REFERENCES public.early_warning_signals(signal_code) ON DELETE CASCADE,
  is_enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  watch_value    NUMERIC,
  at_risk_value  NUMERIC,
  updated_by     UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT early_warning_thresholds_scope_chk CHECK ((scope = 'project') = (project_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_early_warning_thresholds_org
  ON public.early_warning_thresholds (account_id, signal_code) WHERE scope = 'organisation';
CREATE UNIQUE INDEX IF NOT EXISTS uq_early_warning_thresholds_project
  ON public.early_warning_thresholds (project_id, signal_code) WHERE scope = 'project';

CREATE TABLE IF NOT EXISTS sim.early_warning_thresholds (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope                TEXT NOT NULL CHECK (scope IN ('organisation', 'project')),
  account_id           UUID NOT NULL,
  practice_project_id  UUID REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  signal_code          TEXT NOT NULL,
  is_enabled           BOOLEAN NOT NULL DEFAULT TRUE,
  watch_value          NUMERIC,
  at_risk_value        NUMERIC,
  updated_by           UUID,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sim_early_warning_thresholds_scope_chk CHECK ((scope = 'project') = (practice_project_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_early_warning_thresholds_org
  ON sim.early_warning_thresholds (account_id, signal_code) WHERE scope = 'organisation';
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_early_warning_thresholds_project
  ON sim.early_warning_thresholds (practice_project_id, signal_code) WHERE scope = 'project';

-- ── 4. Measurements (one per project × signal × day; idempotent runs) ───────
CREATE TABLE IF NOT EXISTS public.early_warning_measurements (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  signal_code  TEXT NOT NULL,
  measured_on  DATE NOT NULL,
  value        NUMERIC,
  result       TEXT NOT NULL CHECK (result IN ('on_track', 'watch', 'at_risk', 'not_measured')),
  detail       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, signal_code, measured_on)
);
CREATE INDEX IF NOT EXISTS idx_early_warning_measurements_day ON public.early_warning_measurements (measured_on);

CREATE TABLE IF NOT EXISTS sim.early_warning_measurements (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_project_id  UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  signal_code          TEXT NOT NULL,
  measured_on          DATE NOT NULL,
  value                NUMERIC,
  result               TEXT NOT NULL CHECK (result IN ('on_track', 'watch', 'at_risk', 'not_measured')),
  detail               JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (practice_project_id, signal_code, measured_on)
);
CREATE INDEX IF NOT EXISTS idx_sim_early_warning_measurements_day ON sim.early_warning_measurements (measured_on);

-- ── 5. Warnings (open until the signal recovers; acknowledgement kept, E7) ──
CREATE TABLE IF NOT EXISTS public.early_warning_warnings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_id            TEXT NOT NULL DEFAULT '',
  project_id            UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  signal_code           TEXT NOT NULL,
  level                 TEXT NOT NULL CHECK (level IN ('watch', 'at_risk')),
  highest_level         TEXT NOT NULL CHECK (highest_level IN ('watch', 'at_risk')),
  value                 NUMERIC,
  reason                TEXT NOT NULL,
  next_step             TEXT NOT NULL,
  opened_on             DATE NOT NULL,
  last_seen_on          DATE NOT NULL,
  closed_on             DATE,
  notified_level        TEXT CHECK (notified_level IN ('watch', 'at_risk')),
  notified_at           TIMESTAMPTZ,
  acknowledged_at       TIMESTAMPTZ,
  acknowledged_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  acknowledgement_note  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_early_warning_warnings_open
  ON public.early_warning_warnings (project_id, signal_code) WHERE closed_on IS NULL;
CREATE INDEX IF NOT EXISTS idx_early_warning_warnings_display ON public.early_warning_warnings (display_id);
CREATE INDEX IF NOT EXISTS idx_early_warning_warnings_closed ON public.early_warning_warnings (closed_on) WHERE closed_on IS NOT NULL;

CREATE TABLE IF NOT EXISTS sim.early_warning_warnings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_id            TEXT NOT NULL DEFAULT '',
  practice_project_id   UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  signal_code           TEXT NOT NULL,
  level                 TEXT NOT NULL CHECK (level IN ('watch', 'at_risk')),
  highest_level         TEXT NOT NULL CHECK (highest_level IN ('watch', 'at_risk')),
  value                 NUMERIC,
  reason                TEXT NOT NULL,
  next_step             TEXT NOT NULL,
  opened_on             DATE NOT NULL,
  last_seen_on          DATE NOT NULL,
  closed_on             DATE,
  notified_level        TEXT CHECK (notified_level IN ('watch', 'at_risk')),
  notified_at           TIMESTAMPTZ,
  acknowledged_at       TIMESTAMPTZ,
  acknowledged_by       UUID,
  acknowledgement_note  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_early_warning_warnings_open
  ON sim.early_warning_warnings (practice_project_id, signal_code) WHERE closed_on IS NULL;
CREATE INDEX IF NOT EXISTS idx_sim_early_warning_warnings_display ON sim.early_warning_warnings (display_id);
CREATE INDEX IF NOT EXISTS idx_sim_early_warning_warnings_closed ON sim.early_warning_warnings (closed_on) WHERE closed_on IS NOT NULL;

-- ── 6. Project status (badge, lists, PMO page; one cheap read, rule 66) ─────
CREATE TABLE IF NOT EXISTS public.early_warning_project_status (
  project_id        UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  level             TEXT NOT NULL DEFAULT 'on_track' CHECK (level IN ('on_track', 'watch', 'at_risk')),
  previous_level    TEXT CHECK (previous_level IN ('on_track', 'watch', 'at_risk')),
  level_changed_at  TIMESTAMPTZ,
  last_checked_at   TIMESTAMPTZ,
  checks_on         DATE,
  checks_count      INT NOT NULL DEFAULT 0,
  notified_level    TEXT CHECK (notified_level IN ('on_track', 'watch', 'at_risk')),
  digest_level      TEXT CHECK (digest_level IN ('on_track', 'watch', 'at_risk')),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_early_warning_project_status_level ON public.early_warning_project_status (level);

CREATE TABLE IF NOT EXISTS sim.early_warning_project_status (
  practice_project_id  UUID PRIMARY KEY REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  level                TEXT NOT NULL DEFAULT 'on_track' CHECK (level IN ('on_track', 'watch', 'at_risk')),
  previous_level       TEXT CHECK (previous_level IN ('on_track', 'watch', 'at_risk')),
  level_changed_at     TIMESTAMPTZ,
  last_checked_at      TIMESTAMPTZ,
  checks_on            DATE,
  checks_count         INT NOT NULL DEFAULT 0,
  notified_level       TEXT CHECK (notified_level IN ('on_track', 'watch', 'at_risk')),
  digest_level         TEXT CHECK (digest_level IN ('on_track', 'watch', 'at_risk')),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Row-level security on every table; no client grants (rule 81: only the server functions use them).
ALTER TABLE public.early_warning_thresholds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.early_warning_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.early_warning_warnings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.early_warning_project_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.early_warning_thresholds ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.early_warning_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.early_warning_warnings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.early_warning_project_status ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.early_warning_thresholds', 'public.early_warning_measurements', 'public.early_warning_warnings',
    'public.early_warning_project_status', 'sim.early_warning_thresholds', 'sim.early_warning_measurements',
    'sim.early_warning_warnings', 'sim.early_warning_project_status'
  ] LOOP
    EXECUTE format('REVOKE ALL ON %s FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON %s TO service_role', t);
  END LOOP;
END $$;

-- ── 7. Display IDs (rules 16.1 / 16.2; Admin rules seeded by Admin SQL v282) ─
DROP TRIGGER IF EXISTS trg_early_warning_warnings_display_id ON public.early_warning_warnings;
CREATE TRIGGER trg_early_warning_warnings_display_id
  AFTER INSERT ON public.early_warning_warnings
  FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id('public.early_warning_warnings', 'display_id');

DROP TRIGGER IF EXISTS trg_sim_early_warning_warnings_display_id ON sim.early_warning_warnings;
CREATE TRIGGER trg_sim_early_warning_warnings_display_id
  AFTER INSERT ON sim.early_warning_warnings
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.early_warning_warnings', 'display_id');

-- ── 8. The twelve signals (E2, E10, E12) ────────────────────────────────────
INSERT INTO public.early_warning_signals (
  signal_code, signal_group, label, description, apps, unit, comparison, default_watch, default_at_risk, params,
  reason_template, next_step, not_measured_hint, learning_tip, sort_order
) VALUES
  ('schedule_float', 'schedule', 'Float running out',
   'Lowest float (spare time) on open critical and near-critical work, in working days. Also Watch when it fell by 5 days or more in 14 days.',
   ARRAY['platform', 'simulator', 'planner'], 'days', 'lte', 10, 3,
   '{"trend_fall_days": 5, "trend_window_days": 14}',
   'The lowest float on open work is {value} working days{extra}.',
   'Look at the tasks with the least float. Add people, shorten or overlap tasks, or agree a later date before the float is gone.',
   'Calculate the schedule (critical path) so float can be measured.',
   'A PM watches float like a fuel gauge: once it reaches zero, every further delay moves the finish date. Act while there is still float to protect.',
   10),
  ('schedule_slippage', 'schedule', 'Slipping against baseline',
   'How late open baselined tasks are forecast to finish, as a share of their baselined duration. At risk when the forecast project finish is past its baseline.',
   ARRAY['platform', 'simulator', 'planner'], 'percent', 'gte', 5, 15,
   '{"trend_window_days": 14}',
   'Open baselined tasks are forecast {value}% late against their baseline{extra}.',
   'Find the tasks finishing later than baselined, recover the time or raise a change to re-baseline with agreement.',
   'Set a baseline to track slippage.',
   'Slippage that grows a little every week rarely fixes itself. A PM looks for the cause early and either recovers the time or agrees a new baseline through change control.',
   20),
  ('schedule_milestones_not_started', 'schedule', 'Milestone due, work not started',
   'Days until the nearest open milestone that still has work before it not started.',
   ARRAY['platform', 'simulator', 'planner'], 'days', 'lte', 14, 7,
   '{}',
   'A milestone is due in {value} days and work before it has not started{extra}.',
   'Start the waiting tasks now, or agree a new milestone date with the sponsor before it is missed.',
   'Add dates to your milestones to check the work leading up to them.',
   'A milestone with unstarted work in front of it is a promise at risk. A PM checks the path to each milestone two to three weeks ahead.',
   30),
  ('schedule_overdue_milestones', 'schedule', 'Overdue milestones',
   'Open milestones past their date. At risk with two or more, or one overdue by more than 14 days.',
   ARRAY['platform', 'simulator', 'planner'], 'count', 'gte', 1, 2,
   '{"overdue_days": 14}',
   '{value} milestone(s) past their date and not complete{extra}.',
   'Complete or re-plan each overdue milestone and tell the people who depend on it.',
   'Add dates to your milestones to check whether they are met.',
   'An overdue milestone is a broken commitment. A PM either closes it quickly or re-plans it openly and tells the sponsor.',
   40),
  ('schedule_no_baseline', 'schedule', 'No baseline',
   'A project in delivery without a baseline, so slippage cannot be tracked.',
   ARRAY['platform', 'simulator', 'planner'], 'flag', 'gte', 1, NULL,
   '{}',
   'The project is in delivery but has no baseline, so slippage cannot be tracked.',
   'Set a baseline on the schedule once the plan is agreed.',
   'Applies once the project is in delivery and has tasks.',
   'A baseline is the agreed plan you measure against. Without it nobody can say whether the project is late.',
   50),
  ('risk_overdue_review', 'risk', 'High risks overdue for review',
   'Open high or critical risks past their review date or response (mitigation) date.',
   ARRAY['platform', 'simulator'], 'count', 'gte', 1, 3,
   '{}',
   '{value} high risk(s) are past their review or response date{extra}.',
   'Review each overdue high risk with its owner and update the response and dates.',
   'Record your risks in the risk register.',
   'A high risk nobody has looked at recently is unmanaged. A PM keeps review dates and chases the owners.',
   60),
  ('risk_rising_exposure', 'risk', 'Risk exposure rising',
   'Change in the total score of open risks against 30 days ago.',
   ARRAY['platform', 'simulator'], 'percent', 'gte', 20, 50,
   '{"window_days": 30}',
   'Total risk exposure rose {value}% in 30 days{extra}.',
   'Look at the risks that grew or were added, and agree responses for the largest.',
   'Record your risks; this signal builds up after 30 days of daily checks.',
   'Rising exposure means the project is getting riskier faster than responses take effect. A PM reviews the biggest movers first.',
   70),
  ('risk_new_high', 'risk', 'Surge of new high risks',
   'New high or critical risks raised in the last 14 days.',
   ARRAY['platform', 'simulator'], 'count', 'gte', 3, 5,
   '{"window_days": 14}',
   '{value} new high risk(s) were raised in the last 14 days{extra}.',
   'Check whether the new risks share a cause, and give each an owner and a response.',
   'Record your risks in the risk register.',
   'Several new high risks at once often point to one root cause. A PM looks for the pattern, not only the single risks.',
   80),
  ('cost_cpi', 'cost', 'Cost performance (CPI)',
   'Cost performance index (earned value ÷ actual cost) from the latest snapshot. Also Watch when it fell over the last 3 periods.',
   ARRAY['platform', 'simulator'], 'ratio', 'lt', 0.95, 0.85,
   '{"falling_periods": 3}',
   'CPI is {value}: each unit spent earns {value} of planned value{extra}.',
   'Find where spend runs ahead of progress and agree corrective action or a budget change.',
   'Record cost snapshots (earned value) to track cost performance.',
   'A CPI under 1 rarely recovers on its own late in a project. A PM acts on the trend, not the single figure.',
   90),
  ('cost_spi', 'cost', 'Schedule performance (SPI)',
   'Schedule performance index (earned value ÷ planned value) from the latest snapshot. Also Watch when it fell over the last 3 periods.',
   ARRAY['platform', 'simulator'], 'ratio', 'lt', 0.95, 0.85,
   '{"falling_periods": 3}',
   'SPI is {value}: work done is behind the planned amount{extra}.',
   'Compare planned and completed work for the period and recover the gap on the critical work first.',
   'Record cost snapshots (earned value) to track schedule performance.',
   'SPI shows whether work is being done at the planned rate. A PM checks it together with the critical path.',
   100),
  ('cost_eac', 'cost', 'Forecast cost over budget',
   'Forecast cost at completion (budget ÷ CPI) against the budget, in per cent over.',
   ARRAY['platform', 'simulator'], 'percent', 'gte', 5, 10,
   '{}',
   'Forecast cost at completion is {value}% over budget{extra}.',
   'Agree how to bring the forecast back within budget, or ask for a budget change through change control.',
   'Set a project budget and record cost snapshots (earned value).',
   'The forecast at completion tells the sponsor early how much the project will really cost. A PM raises it before the money is spent.',
   110),
  ('activity_quiet', 'activity', 'Project gone quiet',
   'Days since the last task update, risk or issue change, or status report.',
   ARRAY['platform', 'simulator', 'planner'], 'days', 'gte', 14, 28,
   '{}',
   'No task, risk, issue or report activity for {value} days{extra}.',
   'Update task progress and send a status report, or check whether the project should be put on hold.',
   'Applies to every active project.',
   'A quiet project is often a stalled one. A PM keeps progress and reports up to date so problems show early.',
   120)
ON CONFLICT (signal_code) DO UPDATE SET
  signal_group = EXCLUDED.signal_group, label = EXCLUDED.label, description = EXCLUDED.description,
  apps = EXCLUDED.apps, unit = EXCLUDED.unit, comparison = EXCLUDED.comparison, params = EXCLUDED.params,
  reason_template = EXCLUDED.reason_template, next_step = EXCLUDED.next_step,
  not_measured_hint = EXCLUDED.not_measured_hint, learning_tip = EXCLUDED.learning_tip,
  sort_order = EXCLUDED.sort_order, updated_at = NOW();
-- (Watch / At-risk defaults and is_enabled are left as they are on re-run: Admin owns them.)

-- ── 9. Retention: 2 years, Admin-adjustable (E11; v1352 housekeeping) ───────
INSERT INTO public.retention_targets (table_schema, table_name, date_column, retain_days, is_active, status_column, status_values, notes) VALUES
  ('public', 'early_warning_measurements', 'measured_on', 730, TRUE, NULL, NULL, 'Early-warning daily measurements (v1365, E11).'),
  ('sim', 'early_warning_measurements', 'measured_on', 730, TRUE, NULL, NULL, 'Practice early-warning daily measurements (v1365, E11).'),
  ('public', 'early_warning_warnings', 'closed_on', 730, TRUE, NULL, NULL, 'Closed early warnings, by close date; open warnings have no close date and are kept (v1365, E11).'),
  ('sim', 'early_warning_warnings', 'closed_on', 730, TRUE, NULL, NULL, 'Closed practice early warnings, by close date (v1365, E11).')
ON CONFLICT DO NOTHING;

-- ── 10. Registry (Database Table Registration Rule) ─────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('early_warning_signals', 'v1365: early-warning signal catalogue with system default thresholds (Admin-edited)', true, true),
  ('early_warning_thresholds', 'v1365: organisation and project overrides of early-warning thresholds (public + sim)', false, true),
  ('early_warning_measurements', 'v1365: one early-warning measurement per project, signal and day (public + sim)', false, true),
  ('early_warning_warnings', 'v1365: early warnings per project and signal, with acknowledgement (public + sim; display ID)', false, true),
  ('early_warning_project_status', 'v1365: current early-warning level per project (public + sim)', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

DO $$ BEGIN RAISE NOTICE 'v1689_early_warning_foundation.sql completed'; END $$;
