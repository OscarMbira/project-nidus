-- ============================================================================
-- v1684: Module access foundation (PRD/plan v1363 Step 0, D6 / D7 / D8)
-- ============================================================================
-- Every differentiator module (v1363 §b) is switched on or off by three things, checked on the server:
--   1. its Admin feature flag  admin.feature_flags 'module.<code>'  (read only; CLAUDE.md 34.5 read exception)
--   2. whether the organisation's (or Simulator learner's) plan includes it  (module_access_plan_settings)
--   3. a per-organisation early-access switch set by Admin  (module_access_overrides) — wins over 1 and 2
-- The module must also be offered in the app asking (module_access_modules.apps). Fail-closed: a missing
-- flag, plan row or catalogue row means "off".
--
--   * public.module_access_modules       catalogue of module codes (twelve rows, v1363 §b)
--   * public.module_access_plan_keys     the plans a setting can name (platform:*, planner:*, simulator:*)
--   * public.module_access_plan_settings plan × module: included, monthly allowance (D7)
--   * public.module_access_overrides     organisation × module early access on / off (Admin only)
--   * public.menu_items.module_code      a menu item that belongs to a module is hidden while it is off
--   * public.module_access_for_me(app)   one call per page load: every module → on/off + hidden menu ids
--   * public.module_available(code, app) / sim.module_available(code)  for module RPCs to check
--
-- No client reads or writes the tables (RLS on, no policies); clients only call the functions above.
-- Admin writes them through the RPCs in E:\project-nidus-admin\SQL\v280_module_access_admin.sql.
-- After running: re-run SQL/v1251_planner_table_wall.sql (new public tables).
-- Prerequisites: v1247 (auth_user_current_account_id, account_planner_status), v1291 plan types.
-- Idempotent.
-- ============================================================================

-- ── 1. Catalogue ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.module_access_modules (
  module_code TEXT PRIMARY KEY CHECK (module_code ~ '^[a-z][a-z0-9_]{1,40}$'),
  label       TEXT NOT NULL,
  description TEXT,
  apps        TEXT[] NOT NULL DEFAULT ARRAY['platform', 'simulator']::TEXT[]
              CHECK (apps <@ ARRAY['platform', 'simulator', 'planner']::TEXT[]),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.module_access_plan_keys (
  plan_key   TEXT PRIMARY KEY,
  app        TEXT NOT NULL CHECK (app IN ('platform', 'simulator', 'planner')),
  label      TEXT NOT NULL,
  is_paid    BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.module_access_plan_settings (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_code       TEXT NOT NULL REFERENCES public.module_access_modules(module_code) ON DELETE CASCADE,
  plan_key          TEXT NOT NULL REFERENCES public.module_access_plan_keys(plan_key) ON DELETE CASCADE,
  included          BOOLEAN NOT NULL DEFAULT FALSE,
  monthly_allowance INTEGER CHECK (monthly_allowance IS NULL OR monthly_allowance >= 0),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by_admin  UUID,
  UNIQUE (module_code, plan_key)
);

CREATE TABLE IF NOT EXISTS public.module_access_overrides (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_code      TEXT NOT NULL REFERENCES public.module_access_modules(module_code) ON DELETE CASCADE,
  account_id       UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  is_enabled       BOOLEAN NOT NULL,
  reason           TEXT NOT NULL CHECK (btrim(reason) <> ''),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by_admin UUID,
  UNIQUE (module_code, account_id)
);
CREATE INDEX IF NOT EXISTS idx_module_access_overrides_account ON public.module_access_overrides (account_id);

ALTER TABLE public.menu_items ADD COLUMN IF NOT EXISTS module_code TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'menu_items_module_code_fkey') THEN
    ALTER TABLE public.menu_items ADD CONSTRAINT menu_items_module_code_fkey
      FOREIGN KEY (module_code) REFERENCES public.module_access_modules(module_code) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_menu_items_module_code ON public.menu_items (module_code) WHERE module_code IS NOT NULL;
COMMENT ON COLUMN public.menu_items.module_code IS
  'v1363: the differentiator module this page belongs to; hidden while public.module_access_for_me says the module is off.';

-- ── 2. Row-level security: server-only tables (no client policies, no client grants) ──
ALTER TABLE public.module_access_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_access_plan_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_access_plan_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_access_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.module_access_modules, public.module_access_plan_keys,
              public.module_access_plan_settings, public.module_access_overrides FROM anon, authenticated;
GRANT ALL ON public.module_access_modules, public.module_access_plan_keys,
             public.module_access_plan_settings, public.module_access_overrides TO service_role;

-- ── 3. Seed: modules (v1363 §b, apps per D4) ────────────────────────────────
INSERT INTO public.module_access_modules (module_code, label, description, apps, sort_order) VALUES
  ('early_warning',          'Early-warning project health',            'Warns weeks ahead when a project is drifting (float, slippage trend, overdue milestones, risks, cost trend).', ARRAY['platform','simulator','planner'], 10),
  ('lessons_to_risks',       'Lessons that seed the next risk register', 'Suggests risks for a new project from lessons learned on similar past projects.',                              ARRAY['platform','simulator'], 20),
  ('benefits_after_closure', 'Benefits that survive closure',            'Keeps measuring benefits after the project closes, with owners and reminders.',                                ARRAY['platform','simulator'], 30),
  ('field_capture',          'Offline site and field capture',           'Capture site diaries, inspections and visits without signal; they sync when back online.',                     ARRAY['platform','simulator','planner'], 40),
  ('mobile_approvals',       'Approvals and updates on the move',        'Approve and update from a phone, including by WhatsApp or SMS.',                                              ARRAY['platform','simulator'], 50),
  ('portal_evidence',        'Client and donor portal with evidence',    'Outside parties see status and evidence and sign off.',                                                       ARRAY['platform','simulator'], 60),
  ('donor_reporting',        'Donor and grant reporting pack',           'Results framework and grant financial reports from project data.',                                            ARRAY['platform','simulator'], 70),
  ('sim_training_buyers',    'Simulator for training buyers',            'Instructor dashboard, cohorts and certification path.',                                                       ARRAY['simulator'], 80),
  ('accounting_export',      'Accounting export',                        'Send project costs to accounting software, or download an export file.',                                      ARRAY['platform','simulator'], 90),
  ('gov_pack',               'Government pack',                          'Public-sector reporting and assurance pack.',                                                                 ARRAY['platform','simulator'], 100),
  ('tracker_sync',           'Tracker sync',                             'Two-way task sync with issue trackers (Simulator: a practice tracker).',                                      ARRAY['platform','simulator','planner'], 110),
  ('delay_claims',           'Forensic delay and claims',                'Delay analysis and claim evidence from baselines and records.',                                               ARRAY['platform','simulator'], 120)
ON CONFLICT (module_code) DO NOTHING;

-- ── 4. Seed: plan keys ──────────────────────────────────────────────────────
INSERT INTO public.module_access_plan_keys (plan_key, app, label, is_paid, sort_order) VALUES
  ('platform:trial',                  'platform',  'Platform — trial / no paid plan', FALSE, 10),
  ('platform:starter',                'platform',  'Platform — Starter',               TRUE, 20),
  ('platform:professional',           'platform',  'Platform — Professional',          TRUE, 30),
  ('platform:enterprise',             'platform',  'Platform — Enterprise',            TRUE, 40),
  ('platform:lifetime',               'platform',  'Platform — Lifetime',              TRUE, 50),
  ('planner:trial',                   'planner',   'Project Planner — trial',          FALSE, 60),
  ('planner:paid',                    'planner',   'Project Planner — paid',           TRUE, 70),
  ('simulator:free',                  'simulator', 'Simulator — Free',                 FALSE, 80),
  ('simulator:basic',                 'simulator', 'Simulator — Basic',                TRUE, 90),
  ('simulator:professional',          'simulator', 'Simulator — Professional',         TRUE, 100),
  ('simulator:enterprise',            'simulator', 'Simulator — Enterprise',           TRUE, 110),
  ('simulator:lifetime_basic',        'simulator', 'Simulator — Lifetime Basic',       TRUE, 120),
  ('simulator:lifetime_professional', 'simulator', 'Simulator — Lifetime Professional',TRUE, 130),
  ('simulator:lifetime_ultimate',     'simulator', 'Simulator — Lifetime Ultimate',    TRUE, 140),
  ('simulator:team',                  'simulator', 'Simulator — Team seat',            TRUE, 150)
ON CONFLICT (plan_key) DO NOTHING;

-- ── 5. Seed: D7 starting value — included in every paid plan of an app the module is offered in ──
INSERT INTO public.module_access_plan_settings (module_code, plan_key, included)
SELECT m.module_code, k.plan_key, k.is_paid
  FROM public.module_access_modules m
  JOIN public.module_access_plan_keys k ON k.app = ANY (m.apps)
ON CONFLICT (module_code, plan_key) DO NOTHING;

-- ── 6. Helpers (internal: no client grant) ──────────────────────────────────
-- The Admin flag 'module.<code>'; unreadable or missing = off.
CREATE OR REPLACE FUNCTION public.module_flag_enabled(p_module_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE v_on BOOLEAN;
BEGIN
  BEGIN
    EXECUTE 'SELECT is_enabled FROM admin.feature_flags WHERE flag_key = $1 LIMIT 1' INTO v_on USING 'module.' || p_module_code;
  EXCEPTION WHEN undefined_table OR invalid_schema_name OR insufficient_privilege THEN v_on := NULL;
  END;
  RETURN COALESCE(v_on, FALSE);
END;
$$;

-- The plan keys that apply to the signed-in person in an app.
--   platform  — every active paid Platform subscription of the current organisation ('lifetime_<tier>' → lifetime
--               and <tier>, as v1291); none → platform:trial. A Planner-edition organisation gets its planner key.
--   planner   — planner:paid / planner:trial from account_planner_status.
--   simulator — the learner's active Simulator subscriptions, plus simulator:team for a claimed seat on an
--               active team subscription; none → simulator:free.
CREATE OR REPLACE FUNCTION public.module_plan_keys_for_me(p_app TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_auth    UUID := auth.uid();
  v_account UUID;
  v_edition TEXT;
  v_keys    TEXT[];
BEGIN
  IF v_auth IS NULL THEN RETURN ARRAY[]::TEXT[]; END IF;

  IF p_app = 'simulator' THEN
    v_keys := ARRAY(
      SELECT DISTINCT 'simulator:' || ss.plan_type
        FROM sim.simulator_subscriptions ss
       WHERE ss.user_id = v_auth AND ss.status IN ('active', 'trialing')
         AND (ss.expires_at IS NULL OR ss.expires_at > NOW() OR COALESCE(ss.is_lifetime, FALSE))
      UNION
      SELECT 'simulator:team'
       WHERE EXISTS (SELECT 1 FROM sim.team_subscription_seats s
                       JOIN sim.team_subscriptions t ON t.id = s.team_subscription_id
                      WHERE s.user_id = v_auth AND s.status = 'claimed' AND t.status = 'active'
                        AND (t.expires_at IS NULL OR t.expires_at > NOW())));
    v_keys := ARRAY(SELECT k.plan_key FROM public.module_access_plan_keys k WHERE k.plan_key = ANY (v_keys) ORDER BY k.sort_order);
    IF cardinality(v_keys) = 0 THEN v_keys := ARRAY['simulator:free']; END IF;
    RETURN v_keys;
  END IF;

  IF p_app NOT IN ('platform', 'planner') THEN RETURN ARRAY[]::TEXT[]; END IF;

  v_account := public.auth_user_current_account_id();
  IF v_account IS NULL THEN RETURN ARRAY[]::TEXT[]; END IF;
  v_edition := (SELECT a.product_edition FROM public.accounts a WHERE a.id = v_account);

  IF v_edition = 'planner' THEN
    RETURN ARRAY[CASE WHEN COALESCE((public.account_planner_status(v_account) ->> 'is_paid')::BOOLEAN, FALSE)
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
     WHERE ps.account_id = v_account
       AND ps.status = 'active' AND NOT COALESCE(ps.is_trial, FALSE)
       AND (ps.expires_at IS NULL OR ps.expires_at > NOW() OR COALESCE(ps.is_in_grace_period, FALSE)));
  -- Only plans the catalogue knows (e.g. 'lifetime_enterprise' itself is not one; lifetime + enterprise are).
  v_keys := ARRAY(SELECT k.plan_key FROM public.module_access_plan_keys k WHERE k.plan_key = ANY (v_keys) ORDER BY k.sort_order);
  IF cardinality(v_keys) = 0 THEN v_keys := ARRAY['platform:trial']; END IF;
  RETURN v_keys;
END;
$$;

-- ── 7. The check ────────────────────────────────────────────────────────────
-- One call per page load (rule 66): { app, modules: {code: bool}, allowances: {code: int|null}, hidden_menu_item_ids: [uuid] }
CREATE OR REPLACE FUNCTION public.module_access_for_me(p_app TEXT DEFAULT 'platform')
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_app     TEXT := CASE WHEN p_app IN ('platform', 'simulator', 'planner') THEN p_app END;
  v_account UUID;
  v_keys    TEXT[];
  v_result  JSONB;
BEGIN
  IF v_app IS NULL OR auth.uid() IS NULL THEN
    RETURN jsonb_build_object('app', p_app, 'modules', '{}'::jsonb, 'allowances', '{}'::jsonb, 'hidden_menu_item_ids', '[]'::jsonb);
  END IF;
  v_account := public.auth_user_current_account_id();
  v_keys := public.module_plan_keys_for_me(v_app);

  WITH state AS (
    SELECT m.module_code,
           (v_app = ANY (m.apps)) AND m.is_active AND COALESCE(
             o.is_enabled,
             public.module_flag_enabled(m.module_code)
               AND EXISTS (SELECT 1 FROM public.module_access_plan_settings s
                            WHERE s.module_code = m.module_code AND s.plan_key = ANY (v_keys) AND s.included)
           ) AS is_on,
           (SELECT MAX(s.monthly_allowance) FROM public.module_access_plan_settings s
             WHERE s.module_code = m.module_code AND s.plan_key = ANY (v_keys) AND s.included) AS allowance
      FROM public.module_access_modules m
      LEFT JOIN public.module_access_overrides o ON o.module_code = m.module_code AND o.account_id = v_account
  )
  SELECT jsonb_build_object(
           'app', v_app,
           'modules', COALESCE((SELECT jsonb_object_agg(module_code, is_on) FROM state), '{}'::jsonb),
           'allowances', COALESCE((SELECT jsonb_object_agg(module_code, allowance) FROM state WHERE is_on), '{}'::jsonb),
           'hidden_menu_item_ids', COALESCE((
             SELECT jsonb_agg(mi.id)
               FROM public.menu_items mi
              WHERE mi.module_code IS NOT NULL
                AND NOT COALESCE((SELECT st.is_on FROM state st WHERE st.module_code = mi.module_code), FALSE)
           ), '[]'::jsonb))
    INTO v_result;
  RETURN v_result;
END;
$$;

-- One module, same rule as module_access_for_me (for module RPCs to call before doing work).
CREATE OR REPLACE FUNCTION public.module_available(p_module_code TEXT, p_app TEXT DEFAULT 'platform')
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_override BOOLEAN;
BEGIN
  IF p_app NOT IN ('platform', 'simulator', 'planner') OR auth.uid() IS NULL THEN RETURN FALSE; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.module_access_modules m
                  WHERE m.module_code = p_module_code AND m.is_active AND p_app = ANY (m.apps)) THEN
    RETURN FALSE;
  END IF;
  v_override := (SELECT o.is_enabled FROM public.module_access_overrides o
                  WHERE o.module_code = p_module_code AND o.account_id = public.auth_user_current_account_id());
  IF v_override IS NOT NULL THEN RETURN v_override; END IF;
  RETURN public.module_flag_enabled(p_module_code)
     AND EXISTS (SELECT 1 FROM public.module_access_plan_settings s
                  WHERE s.module_code = p_module_code AND s.included
                    AND s.plan_key = ANY (public.module_plan_keys_for_me(p_app)));
END;
$$;

CREATE OR REPLACE FUNCTION sim.module_available(p_module_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT public.module_available(p_module_code, 'simulator');
$$;

REVOKE ALL ON FUNCTION public.module_flag_enabled(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.module_plan_keys_for_me(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.module_access_for_me(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.module_available(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION sim.module_available(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.module_flag_enabled(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.module_plan_keys_for_me(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.module_access_for_me(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.module_available(TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION sim.module_available(TEXT) TO authenticated, service_role;

-- ── 8. Registry ─────────────────────────────────────────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('module_access_modules', 'Catalogue of switchable differentiator modules (v1363): code, label, apps offered in', true, true),
  ('module_access_plan_keys', 'Subscription plans a module access setting can name (Platform, Project Planner, Simulator)', true, true),
  ('module_access_plan_settings', 'Whether each plan includes each module, and its monthly allowance (v1363 D7)', true, true),
  ('module_access_overrides', 'Per-organisation early-access switch for a module, set in Admin (reason required)', true, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

NOTIFY pgrst, 'reload schema';
DO $$ BEGIN RAISE NOTICE 'v1684_module_access_foundation.sql completed — now re-run SQL/v1251_planner_table_wall.sql'; END $$;

-- Check (read-only): modules, the apps they are offered in, and how many plans include each.
SELECT m.module_code, m.label, m.apps,
       count(*) FILTER (WHERE s.included) AS plans_including
  FROM public.module_access_modules m
  LEFT JOIN public.module_access_plan_settings s ON s.module_code = m.module_code
 GROUP BY m.module_code, m.label, m.apps, m.sort_order
 ORDER BY m.sort_order;
