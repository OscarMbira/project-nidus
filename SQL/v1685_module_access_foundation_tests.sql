-- ============================================================================
-- v1685 tests: v1363 Step 0 — module access foundation (SQL v1684).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first organisation whose owner can sign in; flags, plan settings, overrides and one menu item's
-- module_code are changed inside the transaction only.
--
--   M1  catalogue: twelve modules; training buyers is Simulator-only; seeded settings follow D7 (paid plans only)
--   M2  signed out: no modules, nothing available
--   M3  flag off: module off even though the plan includes it; its menu item is hidden
--   M4  flag on + plan includes: on, menu item shown, allowance returned; plan excludes: off
--   M5  override on wins over flag off; override off wins over flag on + plan
--   M6  a module never shows in an app it is not offered in, even with an override
--   M7  Simulator: a learner with no Simulator plan is on simulator:free; sim.module_available follows the free row
--   M8  unknown app: nothing available
-- Run with SQL v1684 applied. Admin v280 is not needed (the test writes its own flags).
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth   UUID;
  v_acc    UUID;
  v_keys   TEXT[];
  v_menu   UUID;
  v_r      JSONB;
  v_n      INTEGER;
BEGIN
  -- M1 ──────────────────────────────────────────────────────────────────────
  v_n := (SELECT count(*) FROM public.module_access_modules);
  IF v_n <> 12 THEN RAISE EXCEPTION 'FAIL M1: expected 12 modules, found %', v_n; END IF;
  IF (SELECT apps FROM public.module_access_modules WHERE module_code = 'sim_training_buyers') <> ARRAY['simulator'] THEN
    RAISE EXCEPTION 'FAIL M1: sim_training_buyers must be Simulator-only';
  END IF;
  IF EXISTS (SELECT 1 FROM public.module_access_plan_settings s JOIN public.module_access_plan_keys k USING (plan_key)
              WHERE s.included IS DISTINCT FROM k.is_paid) THEN
    RAISE EXCEPTION 'FAIL M1: seeded settings must include paid plans only (D7)';
  END IF;
  RAISE NOTICE 'PASS M1 catalogue and D7 seed';

  -- M2 ──────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', '{}', true);
  v_r := public.module_access_for_me('platform');
  IF v_r -> 'modules' <> '{}'::jsonb THEN RAISE EXCEPTION 'FAIL M2: signed out must see no modules: %', v_r; END IF;
  IF public.module_available('early_warning', 'platform') THEN RAISE EXCEPTION 'FAIL M2: signed out must get false'; END IF;
  RAISE NOTICE 'PASS M2 signed out';

  -- Setup: a person who can sign in, their current organisation, a tagged menu item.
  v_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
              WHERE u.auth_user_id IS NOT NULL AND COALESCE(a.is_deleted, FALSE) = FALSE
              ORDER BY a.created_at LIMIT 1);
  IF v_auth IS NULL THEN RAISE NOTICE 'SKIP M3–M8 (no organisation owner who can sign in)'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_acc := public.auth_user_current_account_id();
  v_keys := public.module_plan_keys_for_me('platform');
  IF v_acc IS NULL OR cardinality(v_keys) = 0 THEN RAISE EXCEPTION 'FAIL setup: no current organisation or plan keys'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_keys) x WHERE x NOT IN (SELECT plan_key FROM public.module_access_plan_keys)) THEN
    RAISE EXCEPTION 'FAIL setup: plan keys must all be in module_access_plan_keys, got %', v_keys;
  END IF;
  RAISE NOTICE 'Setup: plan keys %', v_keys;

  v_menu := (SELECT id FROM public.menu_items ORDER BY created_at LIMIT 1);
  UPDATE public.menu_items SET module_code = 'early_warning' WHERE id = v_menu;
  DELETE FROM public.module_access_overrides WHERE account_id = v_acc;
  INSERT INTO public.module_access_plan_settings (module_code, plan_key, included, monthly_allowance)
  SELECT 'early_warning', k, TRUE, 250 FROM unnest(v_keys) k
  ON CONFLICT (module_code, plan_key) DO UPDATE SET included = TRUE, monthly_allowance = 250;

  -- M3 flag off ─────────────────────────────────────────────────────────────
  INSERT INTO admin.feature_flags (flag_key, flag_name, description, applies_to, is_enabled, updated_at)
  VALUES ('module.early_warning', 'Module: Early-warning project health', 'v1685 test', 'both', FALSE, NOW())
  ON CONFLICT (flag_key) DO UPDATE SET is_enabled = FALSE;
  v_r := public.module_access_for_me('platform');
  IF (v_r -> 'modules' ->> 'early_warning')::BOOLEAN THEN RAISE EXCEPTION 'FAIL M3: flag off must switch the module off'; END IF;
  IF NOT (v_r -> 'hidden_menu_item_ids') @> to_jsonb(ARRAY[v_menu]) THEN RAISE EXCEPTION 'FAIL M3: menu item must be hidden'; END IF;
  IF public.module_available('early_warning', 'platform') THEN RAISE EXCEPTION 'FAIL M3: module_available must be false'; END IF;
  RAISE NOTICE 'PASS M3 flag off';

  -- M4 flag on ──────────────────────────────────────────────────────────────
  UPDATE admin.feature_flags SET is_enabled = TRUE WHERE flag_key = 'module.early_warning';
  v_r := public.module_access_for_me('platform');
  IF NOT (v_r -> 'modules' ->> 'early_warning')::BOOLEAN THEN RAISE EXCEPTION 'FAIL M4: flag on + plan must switch on: %', v_r; END IF;
  IF (v_r -> 'hidden_menu_item_ids') @> to_jsonb(ARRAY[v_menu]) THEN RAISE EXCEPTION 'FAIL M4: menu item must show'; END IF;
  IF (v_r -> 'allowances' ->> 'early_warning')::INT IS DISTINCT FROM 250 THEN RAISE EXCEPTION 'FAIL M4: allowance 250 expected'; END IF;
  IF NOT public.module_available('early_warning', 'platform') THEN RAISE EXCEPTION 'FAIL M4: module_available must be true'; END IF;
  UPDATE public.module_access_plan_settings SET included = FALSE WHERE module_code = 'early_warning' AND plan_key = ANY (v_keys);
  IF public.module_available('early_warning', 'platform') THEN RAISE EXCEPTION 'FAIL M4: plan excludes, must be false'; END IF;
  IF ((public.module_access_for_me('platform') -> 'modules' ->> 'early_warning'))::BOOLEAN THEN RAISE EXCEPTION 'FAIL M4: plan excludes'; END IF;
  RAISE NOTICE 'PASS M4 flag on, plan in / out';

  -- M5 overrides ────────────────────────────────────────────────────────────
  UPDATE admin.feature_flags SET is_enabled = FALSE WHERE flag_key = 'module.early_warning';
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('early_warning', v_acc, TRUE, 'v1685 early access test');
  IF NOT public.module_available('early_warning', 'platform') THEN RAISE EXCEPTION 'FAIL M5: early access must win over flag off'; END IF;
  IF NOT ((public.module_access_for_me('platform') -> 'modules' ->> 'early_warning'))::BOOLEAN THEN RAISE EXCEPTION 'FAIL M5: for_me early access'; END IF;
  UPDATE admin.feature_flags SET is_enabled = TRUE WHERE flag_key = 'module.early_warning';
  UPDATE public.module_access_plan_settings SET included = TRUE WHERE module_code = 'early_warning' AND plan_key = ANY (v_keys);
  UPDATE public.module_access_overrides SET is_enabled = FALSE WHERE module_code = 'early_warning' AND account_id = v_acc;
  IF public.module_available('early_warning', 'platform') THEN RAISE EXCEPTION 'FAIL M5: override off must win'; END IF;
  RAISE NOTICE 'PASS M5 overrides';

  -- M6 app not offered ──────────────────────────────────────────────────────
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('sim_training_buyers', v_acc, TRUE, 'v1685 app test');
  IF public.module_available('sim_training_buyers', 'platform') THEN RAISE EXCEPTION 'FAIL M6: not offered in Platform'; END IF;
  IF ((public.module_access_for_me('platform') -> 'modules' ->> 'sim_training_buyers'))::BOOLEAN THEN RAISE EXCEPTION 'FAIL M6: for_me'; END IF;
  RAISE NOTICE 'PASS M6 app not offered';

  -- M7 Simulator ────────────────────────────────────────────────────────────
  DELETE FROM public.module_access_overrides WHERE account_id = v_acc;
  DELETE FROM sim.team_subscription_seats WHERE user_id = v_auth;
  DELETE FROM sim.simulator_subscriptions WHERE user_id = v_auth;
  v_keys := public.module_plan_keys_for_me('simulator');
  IF v_keys <> ARRAY['simulator:free'] THEN RAISE EXCEPTION 'FAIL M7: expected simulator:free, got %', v_keys; END IF;
  IF sim.module_available('early_warning') THEN RAISE EXCEPTION 'FAIL M7: free plan is not included (D7)'; END IF;
  UPDATE public.module_access_plan_settings SET included = TRUE WHERE module_code = 'early_warning' AND plan_key = 'simulator:free';
  IF NOT sim.module_available('early_warning') THEN RAISE EXCEPTION 'FAIL M7: free plan now included'; END IF;
  INSERT INTO sim.simulator_subscriptions (user_id, plan_type, status) VALUES (v_auth, 'professional', 'active');
  v_keys := public.module_plan_keys_for_me('simulator');
  IF v_keys <> ARRAY['simulator:professional'] THEN RAISE EXCEPTION 'FAIL M7: expected simulator:professional, got %', v_keys; END IF;
  RAISE NOTICE 'PASS M7 Simulator';

  -- M8 unknown app ──────────────────────────────────────────────────────────
  IF public.module_available('early_warning', 'admin') THEN RAISE EXCEPTION 'FAIL M8: unknown app'; END IF;
  IF public.module_access_for_me('admin') -> 'modules' <> '{}'::jsonb THEN RAISE EXCEPTION 'FAIL M8: unknown app for_me'; END IF;
  RAISE NOTICE 'PASS M8 unknown app';

  PERFORM set_config('request.jwt.claims', '{}', true);
END $$;

DO $$ BEGIN RAISE NOTICE 'v1685: all module access foundation tests passed (rolling back)'; END $$;

ROLLBACK;
