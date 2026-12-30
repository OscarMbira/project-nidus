-- ============================================================================
-- v1693 tests: v1365 Early warning (SQL v1689–v1692).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first organisation whose owner can sign in and one of its projects. Inside the transaction only:
-- the module is switched on for that organisation (override), the project is set active, its existing
-- tasks / risks / cost snapshots are soft-deleted or removed, and test rows are added.
--
--   W1  catalogue: twelve signals; Planner gets schedule and activity only (E2)
--   W2  ew_classify: lte / lt / gte, missing value = on track
--   W3  no dated milestones → "Overdue milestones" not measured; missing data never raises the level (E10)
--   W4  1 overdue milestone → Watch, one open warning, level Watch
--   W5  2 overdue → At risk; the same warning escalates (still one open warning)
--   W6  running twice the same day adds no second measurement or warning (idempotent, rule 80)
--   W7  completing the milestones closes the warning
--   W8  module off → client functions refuse; on → summary works (D6)
--   W9  another organisation's user cannot read the project (rule 81)
--   W10 "Check now": 5 a day, the 6th is refused (E12)
--   W11 acknowledge: note required; acknowledged warning still counts; no repeat notification (E7)
--   W12 thresholds: project beats organisation beats system; a switched-off signal is not measured (E4)
--   W13 slippage: forecast finish past the baseline → At risk; "No baseline" hint when in delivery without one
--   W14 risks: one high risk past its review date → Watch
--   W15 cost: CPI 0.80 → At risk; forecast cost over budget measured
--   W16 activity: days since last change is measured
--   W17 PM notification: level worsening notifies once; re-running does not notify again (E5)
--   W18 nightly job dry run counts this project (E8)
--   W19 Simulator: the same engine runs on a practice project (E9)
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth    UUID;
  v_acc     UUID;
  v_p       UUID;
  v_today   DATE;
  v_r       JSONB;
  v_n       INTEGER;
  v_w       UUID;
  v_t1      UUID;
  v_t2      UUID;
  v_me      UUID;
  v_other   UUID;
  v_failed  BOOLEAN;
  v_sp      UUID;
BEGIN
  -- W1 ──────────────────────────────────────────────────────────────────────
  v_n := (SELECT count(*) FROM public.early_warning_signals);
  IF v_n <> 12 THEN RAISE EXCEPTION 'FAIL W1: expected 12 signals, found %', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.early_warning_signals WHERE 'planner' = ANY (apps) AND signal_group NOT IN ('schedule', 'activity')) THEN
    RAISE EXCEPTION 'FAIL W1: Planner must get schedule and activity signals only';
  END IF;
  RAISE NOTICE 'PASS W1 catalogue';

  -- W2 ──────────────────────────────────────────────────────────────────────
  IF public.ew_classify(3, 'lte', 10, 3) <> 'at_risk' OR public.ew_classify(8, 'lte', 10, 3) <> 'watch'
     OR public.ew_classify(11, 'lte', 10, 3) <> 'on_track' OR public.ew_classify(0.95, 'lt', 0.95, 0.85) <> 'on_track'
     OR public.ew_classify(0.94, 'lt', 0.95, 0.85) <> 'watch' OR public.ew_classify(2, 'gte', 1, 2) <> 'at_risk'
     OR public.ew_classify(NULL, 'gte', 1, 2) <> 'on_track' THEN
    RAISE EXCEPTION 'FAIL W2: classify';
  END IF;
  RAISE NOTICE 'PASS W2 classify';

  -- Setup ───────────────────────────────────────────────────────────────────
  v_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
              WHERE u.auth_user_id IS NOT NULL AND COALESCE(a.is_deleted, FALSE) = FALSE
                AND COALESCE(a.product_edition, 'platform') <> 'planner'
                AND EXISTS (SELECT 1 FROM public.projects p WHERE p.account_id = a.id AND NOT COALESCE(p.is_deleted, FALSE))
              ORDER BY a.created_at LIMIT 1);
  IF v_auth IS NULL THEN RAISE NOTICE 'SKIP W3–W18 (no organisation owner with a project)'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_acc := public.auth_user_current_account_id();
  v_me := public.auth_internal_user_id();
  v_p := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE)
           ORDER BY p.created_at LIMIT 1);
  IF v_p IS NULL THEN RAISE NOTICE 'SKIP (current organisation has no project)'; RETURN; END IF;

  UPDATE public.projects SET status_id = COALESCE((SELECT id FROM public.project_statuses WHERE status_code = 'active' LIMIT 1), status_id),
                             project_manager_user_id = v_me
   WHERE id = v_p;
  UPDATE public.tasks SET is_deleted = TRUE WHERE project_id = v_p AND NOT COALESCE(is_deleted, FALSE);
  UPDATE public.risks SET is_deleted = TRUE WHERE project_id = v_p AND NOT COALESCE(is_deleted, FALSE);
  DELETE FROM public.project_evm_snapshots WHERE project_id = v_p;
  DELETE FROM public.early_warning_measurements WHERE project_id = v_p;
  DELETE FROM public.early_warning_warnings WHERE project_id = v_p;
  DELETE FROM public.early_warning_project_status WHERE project_id = v_p;
  DELETE FROM public.early_warning_thresholds WHERE account_id = v_acc;
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('early_warning', v_acc, TRUE, 'v1693 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
  v_today := public.ew_project_today('public', v_p, v_acc);
  RAISE NOTICE 'Setup: project %, today %', v_p, v_today;

  -- W3 ──────────────────────────────────────────────────────────────────────
  v_r := public.ew_evaluate('public', v_p, v_today, 'test');
  IF (SELECT result FROM public.early_warning_measurements WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones' AND measured_on = v_today) <> 'not_measured' THEN
    RAISE EXCEPTION 'FAIL W3: no milestones must be not measured';
  END IF;
  IF EXISTS (SELECT 1 FROM public.early_warning_warnings WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones') THEN
    RAISE EXCEPTION 'FAIL W3: not measured must not open a warning';
  END IF;
  RAISE NOTICE 'PASS W3 not measured';

  -- W4 ──────────────────────────────────────────────────────────────────────
  v_t1 := gen_random_uuid();
  INSERT INTO public.tasks (id, project_id, task_name, is_milestone, task_type, planned_end_date, percentage_complete)
  VALUES (v_t1, v_p, 'EW test milestone 1', TRUE, 'milestone', v_today - 3, 0);
  v_r := public.ew_evaluate('public', v_p, v_today, 'test');
  IF (SELECT level FROM public.early_warning_warnings WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones' AND closed_on IS NULL) IS DISTINCT FROM 'watch' THEN
    RAISE EXCEPTION 'FAIL W4: 1 overdue milestone must be Watch';
  END IF;
  IF public.ew_level_rank(v_r ->> 'level') < 1 THEN RAISE EXCEPTION 'FAIL W4: level must be at least Watch, got %', v_r; END IF;
  RAISE NOTICE 'PASS W4 one overdue → Watch';

  -- W5 ──────────────────────────────────────────────────────────────────────
  v_t2 := gen_random_uuid();
  INSERT INTO public.tasks (id, project_id, task_name, is_milestone, task_type, planned_end_date, percentage_complete)
  VALUES (v_t2, v_p, 'EW test milestone 2', TRUE, 'milestone', v_today - 2, 0);
  v_r := public.ew_evaluate('public', v_p, v_today, 'test');
  v_n := (SELECT count(*) FROM public.early_warning_warnings WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones' AND closed_on IS NULL);
  IF v_n <> 1 THEN RAISE EXCEPTION 'FAIL W5: expected one open warning, found %', v_n; END IF;
  IF (SELECT level FROM public.early_warning_warnings WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones' AND closed_on IS NULL) <> 'at_risk' THEN
    RAISE EXCEPTION 'FAIL W5: 2 overdue must be At risk';
  END IF;
  IF v_r ->> 'level' <> 'at_risk' THEN RAISE EXCEPTION 'FAIL W5: project level must be At risk'; END IF;
  IF (SELECT display_id FROM public.early_warning_warnings WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones' AND closed_on IS NULL) = '' THEN
    RAISE NOTICE 'NOTE W5: display ID blank — run Admin SQL v282 (ID generation rules)';
  END IF;
  RAISE NOTICE 'PASS W5 two overdue → At risk';

  -- W6 ──────────────────────────────────────────────────────────────────────
  PERFORM public.ew_evaluate('public', v_p, v_today, 'test');
  v_n := (SELECT count(*) FROM public.early_warning_measurements WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones' AND measured_on = v_today);
  IF v_n <> 1 THEN RAISE EXCEPTION 'FAIL W6: expected one measurement for the day, found %', v_n; END IF;
  v_n := (SELECT count(*) FROM public.early_warning_warnings WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones');
  IF v_n <> 1 THEN RAISE EXCEPTION 'FAIL W6: expected one warning, found %', v_n; END IF;
  RAISE NOTICE 'PASS W6 idempotent';

  -- W17 (before acknowledging): the PM was told once; re-running sends nothing new ─────────
  v_n := (SELECT count(*) FROM public.notifications WHERE user_id = v_me AND notification_category = 'early_warning' AND related_entity_id = v_p);
  IF v_n < 1 THEN RAISE EXCEPTION 'FAIL W17: the PM must be notified when the level worsens'; END IF;
  PERFORM public.ew_evaluate('public', v_p, v_today, 'test');
  IF (SELECT count(*) FROM public.notifications WHERE user_id = v_me AND notification_category = 'early_warning' AND related_entity_id = v_p) <> v_n THEN
    RAISE EXCEPTION 'FAIL W17: re-running must not notify again';
  END IF;
  RAISE NOTICE 'PASS W17 notified once (% notice(s))', v_n;

  -- W8 ──────────────────────────────────────────────────────────────────────
  v_r := public.early_warning_project_summary(v_p::TEXT);
  IF v_r ->> 'level' <> 'at_risk' OR jsonb_array_length(v_r -> 'signals') <> 12 THEN
    RAISE EXCEPTION 'FAIL W8: summary must show At risk and 12 signals, got % / %', v_r ->> 'level', jsonb_array_length(v_r -> 'signals');
  END IF;
  UPDATE public.module_access_overrides SET is_enabled = FALSE WHERE module_code = 'early_warning' AND account_id = v_acc;
  v_failed := FALSE;
  BEGIN
    PERFORM public.early_warning_project_summary(v_p::TEXT);
  EXCEPTION WHEN insufficient_privilege THEN v_failed := TRUE;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL W8: module off must refuse'; END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'early_warning' AND account_id = v_acc;
  RAISE NOTICE 'PASS W8 module gate';

  -- W9 ──────────────────────────────────────────────────────────────────────
  v_other := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
               WHERE a.id <> v_acc AND u.auth_user_id IS NOT NULL AND u.auth_user_id <> v_auth
                 AND COALESCE(a.is_deleted, FALSE) = FALSE
               ORDER BY a.created_at LIMIT 1);
  IF v_other IS NULL THEN
    RAISE NOTICE 'SKIP W9 (no second organisation)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::TEXT, true);
    IF public.ew_can_read('public', v_p) THEN
      RAISE NOTICE 'SKIP W9 (the second owner also belongs to this organisation)';
    ELSE
      v_failed := FALSE;
      BEGIN
        PERFORM public.early_warning_project_summary(v_p::TEXT);
      EXCEPTION WHEN no_data_found OR insufficient_privilege THEN v_failed := TRUE;
      END;
      IF NOT v_failed THEN RAISE EXCEPTION 'FAIL W9: another organisation read the project'; END IF;
      IF jsonb_array_length(public.early_warning_levels(ARRAY[v_p])) <> 0 THEN RAISE EXCEPTION 'FAIL W9: badge leaked'; END IF;
      RAISE NOTICE 'PASS W9 tenant isolation';
    END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  END IF;

  -- W11 ─────────────────────────────────────────────────────────────────────
  v_w := (SELECT id FROM public.early_warning_warnings WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones' AND closed_on IS NULL);
  v_failed := FALSE;
  BEGIN
    PERFORM public.early_warning_acknowledge(v_w, '  ');
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL W11: an empty note must be refused'; END IF;
  v_r := public.early_warning_acknowledge(v_w, 'Re-planning both milestones with the sponsor this week.');
  IF v_r ->> 'acknowledged_at' IS NULL THEN RAISE EXCEPTION 'FAIL W11: not acknowledged'; END IF;
  v_r := public.ew_evaluate('public', v_p, v_today, 'test');
  IF v_r ->> 'level' <> 'at_risk' THEN RAISE EXCEPTION 'FAIL W11: an acknowledged warning still counts for the level'; END IF;
  RAISE NOTICE 'PASS W11 acknowledge';

  -- W7 ──────────────────────────────────────────────────────────────────────
  UPDATE public.tasks SET percentage_complete = 100, actual_end_date = v_today WHERE id IN (v_t1, v_t2);
  PERFORM public.ew_evaluate('public', v_p, v_today, 'test');
  IF EXISTS (SELECT 1 FROM public.early_warning_warnings WHERE project_id = v_p AND signal_code = 'schedule_overdue_milestones' AND closed_on IS NULL) THEN
    RAISE EXCEPTION 'FAIL W7: recovered signal must close its warning';
  END IF;
  IF (SELECT acknowledgement_note FROM public.early_warning_warnings WHERE id = v_w) IS NULL THEN
    RAISE EXCEPTION 'FAIL W7: the acknowledgement must be kept on the closed warning';
  END IF;
  RAISE NOTICE 'PASS W7 recovery closes';

  -- W12 ─────────────────────────────────────────────────────────────────────
  INSERT INTO public.early_warning_thresholds (scope, account_id, signal_code, watch_value, at_risk_value)
  VALUES ('organisation', v_acc, 'activity_quiet', 100, 200);
  INSERT INTO public.early_warning_thresholds (scope, account_id, project_id, signal_code, watch_value, at_risk_value)
  VALUES ('project', v_acc, v_p, 'activity_quiet', 300, NULL);
  v_r := public.ew_threshold('public', v_acc, v_p, 'activity_quiet');
  IF (v_r ->> 'watch')::NUMERIC <> 300 OR (v_r ->> 'at_risk')::NUMERIC <> 200 OR v_r ->> 'source' <> 'project' THEN
    RAISE EXCEPTION 'FAIL W12: most specific layer must win, got %', v_r;
  END IF;
  v_r := public.early_warning_thresholds_save('project', v_p::TEXT,
           '[{"signal_code": "risk_new_high", "is_enabled": false}]'::jsonb);
  DELETE FROM public.early_warning_measurements WHERE project_id = v_p AND signal_code = 'risk_new_high';
  PERFORM public.ew_evaluate('public', v_p, v_today, 'test');
  IF EXISTS (SELECT 1 FROM public.early_warning_measurements WHERE project_id = v_p AND signal_code = 'risk_new_high' AND measured_on = v_today) THEN
    RAISE EXCEPTION 'FAIL W12: a switched-off signal must not be measured';
  END IF;
  v_failed := FALSE;
  BEGIN
    PERFORM public.early_warning_thresholds_save('project', v_p::TEXT,
              '[{"signal_code": "schedule_overdue_milestones", "watch_value": 3, "at_risk_value": 1}]'::jsonb);
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL W12: At risk below Watch must be refused for a count'; END IF;
  RAISE NOTICE 'PASS W12 thresholds';

  -- W13 ─────────────────────────────────────────────────────────────────────
  v_r := public.ew_measure('public', v_p, 'schedule_no_baseline', v_today, public.ew_project_info('public', v_p), '{}');
  IF (v_r ->> 'value')::NUMERIC <> 1 THEN RAISE EXCEPTION 'FAIL W13: in delivery without a baseline must be 1, got %', v_r; END IF;
  INSERT INTO public.tasks (project_id, task_name, planned_start_date, planned_end_date, baseline_start_date, baseline_end_date, percentage_complete)
  VALUES (v_p, 'EW test task late', v_today - 10, v_today + 20, v_today - 10, v_today + 10, 20);
  v_r := public.ew_measure('public', v_p, 'schedule_slippage', v_today, public.ew_project_info('public', v_p), '{}');
  IF v_r ->> 'force' IS DISTINCT FROM 'at_risk' OR (v_r ->> 'value')::NUMERIC <> 50 THEN
    RAISE EXCEPTION 'FAIL W13: 10 days late on 20 → 50%% and finish past baseline → At risk, got %', v_r;
  END IF;
  RAISE NOTICE 'PASS W13 slippage and no baseline';

  -- W14 ─────────────────────────────────────────────────────────────────────
  INSERT INTO public.risks (project_id, risk_title, risk_description, probability, impact, status, next_review_date, identified_by_user_id)
  VALUES (v_p, 'EW test risk', 'Test only', 4, 4, 'assessed', v_today - 5, v_me);
  v_r := public.ew_measure('public', v_p, 'risk_overdue_review', v_today, public.ew_project_info('public', v_p), '{}');
  IF (v_r ->> 'value')::NUMERIC <> 1 THEN RAISE EXCEPTION 'FAIL W14: one overdue high risk, got %', v_r; END IF;
  RAISE NOTICE 'PASS W14 risks';

  -- W15 ─────────────────────────────────────────────────────────────────────
  INSERT INTO public.project_evm_snapshots (project_id, period_date, planned_value, earned_value, actual_cost)
  VALUES (v_p, v_today - 1, 1000, 800, 1000);
  v_r := public.ew_measure('public', v_p, 'cost_cpi', v_today, public.ew_project_info('public', v_p), '{}');
  IF (v_r ->> 'value')::NUMERIC <> 0.80 THEN RAISE EXCEPTION 'FAIL W15: CPI 0.80, got %', v_r; END IF;
  IF public.ew_classify(0.80, 'lt', 0.95, 0.85) <> 'at_risk' THEN RAISE EXCEPTION 'FAIL W15: CPI 0.80 must be At risk'; END IF;
  RAISE NOTICE 'PASS W15 cost (EAC measured: %)',
    public.ew_measure('public', v_p, 'cost_eac', v_today, public.ew_project_info('public', v_p), '{}') ->> 'measured';

  -- W16 ─────────────────────────────────────────────────────────────────────
  v_r := public.ew_measure('public', v_p, 'activity_quiet', v_today, public.ew_project_info('public', v_p), '{}');
  IF NOT (v_r ->> 'measured')::BOOLEAN OR (v_r ->> 'value')::NUMERIC < 0 THEN RAISE EXCEPTION 'FAIL W16: %', v_r; END IF;
  RAISE NOTICE 'PASS W16 activity (% days)', v_r ->> 'value';

  -- W10 ─────────────────────────────────────────────────────────────────────
  FOR v_n IN 1 .. 5 LOOP
    PERFORM public.early_warning_check_now(v_p::TEXT);
  END LOOP;
  v_failed := FALSE;
  BEGIN
    PERFORM public.early_warning_check_now(v_p::TEXT);
  EXCEPTION WHEN program_limit_exceeded THEN v_failed := TRUE;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL W10: the 6th check of the day must be refused'; END IF;
  RAISE NOTICE 'PASS W10 check-now limit';

  -- W18 ─────────────────────────────────────────────────────────────────────
  v_r := public.run_early_warning_nightly('{"dry_run": true}'::jsonb);
  IF COALESCE((v_r ->> 'processed')::INT, 0) < 1 THEN RAISE EXCEPTION 'FAIL W18: nightly must count this project, got %', v_r; END IF;
  RAISE NOTICE 'PASS W18 nightly dry run (% project(s))', v_r ->> 'processed';

  -- W19 ─────────────────────────────────────────────────────────────────────
  v_sp := (SELECT pp.id FROM sim.practice_projects pp ORDER BY pp.created_at LIMIT 1);
  IF v_sp IS NULL THEN
    RAISE NOTICE 'SKIP W19 (no practice project)';
  ELSE
    v_r := public.ew_evaluate('sim', v_sp, CURRENT_DATE, 'test');
    IF NOT EXISTS (SELECT 1 FROM sim.early_warning_project_status WHERE practice_project_id = v_sp) THEN
      RAISE EXCEPTION 'FAIL W19: Simulator status row missing';
    END IF;
    v_n := (SELECT count(*) FROM sim.early_warning_measurements WHERE practice_project_id = v_sp AND measured_on = CURRENT_DATE);
    IF v_n <> 12 THEN RAISE EXCEPTION 'FAIL W19: expected 12 Simulator measurements, found %', v_n; END IF;
    RAISE NOTICE 'PASS W19 Simulator engine (level %)', v_r ->> 'level';
  END IF;

  RAISE NOTICE 'ALL EARLY WARNING TESTS PASSED';
END $$;

ROLLBACK;
