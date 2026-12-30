-- ============================================================================
-- v1710 tests: v1368 Benefits after closure (SQL v1705–v1709).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first Platform organisation whose owner can sign in and that has a project. Inside the
-- transaction only: the module is switched on for that organisation (override), the owner becomes the
-- project's manager, and test benefits / a closure are added.
--
-- Required columns checked before every insert (plan §1 lesson):
--   benefits: benefit_code, benefit_name, benefit_category, benefit_type
--   project_closures: project_id, closure_type, closure_initiated_date, benefits_transition_status
--   project_memberships: project_id, user_id, project_role_id
--   module_access_overrides: module_code, account_id, is_enabled, reason
--   sim.practice_benefits: practice_project_id, benefit_name (+ user_id, set explicitly)
--
--   T1  handover list: open benefits only; a new closure gets the derived flag (B10)
--   T2  handover rules: owner required and in the organisation; due date required (not on demand);
--       review-by not in the past and not before the due date (B2)
--   T3  derived flag: in progress → complete; a hand edit is ignored while the module is on (B10)
--   T4  due maths per frequency and due states (B4)
--   T5  an owner records without project access (B3)
--   T6  another organisation's user is refused (rule 81)
--   T7  module off → client functions refuse
--   T8  PMO: list, incomplete closures, reassign, record on the owner's behalf (B3)
--   T9  a former project member can view but not record (B3)
--   T10 reminders: before + on the day, once per due date (B4, B8)
--   T11 escalation reaches the organisation's PMO only; on demand gets no measurement reminder
--   T12 end proposal: note required; no measurement while proposed (B5)
--   T13 PMO decision: comment required; send back → tracking; confirm → status set (B5, rule 53)
--   T14 extend: later date and reason required
--   T15 Simulator: practice handover
--   T16 Simulator: "Advance one period" makes a measurement due, then overdue (B11)
--   T17 Simulator: another learner cannot see the practice benefit
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth     UUID;
  v_acc      UUID;
  v_me       UUID;
  v_p        UUID;
  v_today    DATE;
  v_b1       UUID := gen_random_uuid();
  v_b2       UUID := gen_random_uuid();
  v_b3       UUID := gen_random_uuid();
  v_closure  UUID;
  v_r        JSONB;
  v_n        INTEGER;
  v_failed   BOOLEAN;
  v_other    UUID;
  v_outsider UUID;
  v_member   UUID;
  v_mem_auth UUID;
  v_role     UUID;
  v_esc      INTEGER;
  v_sp       UUID;
  v_sp_auth  UUID;
  v_sp_acc   UUID;
  v_pb       UUID := gen_random_uuid();
  v_learner2 UUID;
BEGIN
  -- Setup ───────────────────────────────────────────────────────────────────
  v_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
              WHERE u.auth_user_id IS NOT NULL AND COALESCE(a.is_deleted, FALSE) = FALSE
                AND COALESCE(a.product_edition, 'platform') <> 'planner'
                AND EXISTS (SELECT 1 FROM public.projects p WHERE p.account_id = a.id AND NOT COALESCE(p.is_deleted, FALSE))
              ORDER BY a.created_at LIMIT 1);
  IF v_auth IS NULL THEN RAISE NOTICE 'SKIP T1–T14 (no organisation owner with a project)'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_acc := public.auth_user_current_account_id();
  v_me := public.auth_internal_user_id();
  v_p := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE)
           ORDER BY p.created_at LIMIT 1);
  IF v_p IS NULL THEN RAISE NOTICE 'SKIP (current organisation has no project)'; RETURN; END IF;
  UPDATE public.projects SET project_manager_user_id = v_me WHERE id = v_p;
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('benefits_after_closure', v_acc, TRUE, 'v1710 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
  DELETE FROM public.benefits_after_closure_settings WHERE account_id = v_acc;
  v_today := public.ew_project_today('public', v_p, v_acc);
  v_esc := (public.bac_settings(v_acc) ->> 'escalation_days')::INT;

  -- Other open benefits of the project would keep the flag "in progress"; close them inside the test.
  UPDATE public.benefits SET benefit_status = 'cancelled' WHERE project_id = v_p
     AND lower(COALESCE(benefit_status, 'identified')) NOT IN ('realized', 'lost', 'cancelled');
  INSERT INTO public.benefits (id, project_id, benefit_code, benefit_name, benefit_category, benefit_type, benefit_status,
                               tracking_frequency, measurement_unit, baseline_value, target_value)
  VALUES (v_b1, v_p, 'BACT-0001', 'BAC test monthly saving', 'financial', 'quantifiable', 'in_progress', 'monthly', 'Per month', 100, 50),
         (v_b2, v_p, 'BACT-0002', 'BAC test on demand rating', 'customer', 'quantifiable', 'planned', 'on_demand', 'Rating', 3, 4),
         (v_b3, v_p, 'BACT-0003', 'BAC test already realised', 'operational', 'quantifiable', 'realized', 'monthly', 'Days', 10, 5);

  v_closure := (SELECT id FROM public.project_closures WHERE project_id = v_p AND NOT COALESCE(is_deleted, FALSE) LIMIT 1);
  IF v_closure IS NULL THEN
    v_closure := gen_random_uuid();
    INSERT INTO public.project_closures (id, project_id, closure_type, closure_initiated_date, benefits_transition_status)
    VALUES (v_closure, v_p, 'normal-completion', CURRENT_DATE, 'complete');
    IF (SELECT benefits_transition_status FROM public.project_closures WHERE id = v_closure) <> 'not_started' THEN
      RAISE EXCEPTION 'FAIL T1: a new closure did not get the derived flag';
    END IF;
  ELSE
    PERFORM set_config('bac.derive', 'on', true);
    UPDATE public.project_closures SET benefits_transition_status = public.bac_transition_status(v_p) WHERE id = v_closure;
    PERFORM set_config('bac.derive', 'off', true);
  END IF;
  RAISE NOTICE 'Setup: organisation %, project %', v_acc, v_p;

  -- T1 ──────────────────────────────────────────────────────────────────────
  v_r := public.benefits_after_closure_handover_list(v_p::TEXT);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'benefits') e WHERE e ->> 'benefit_id' = v_b1::TEXT)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'benefits') e WHERE e ->> 'benefit_id' = v_b3::TEXT) THEN
    RAISE EXCEPTION 'FAIL T1: open benefits only: %', v_r -> 'benefits';
  END IF;
  IF v_r ->> 'transition_status' <> 'not_started' OR NOT (v_r ->> 'can_edit')::BOOLEAN THEN
    RAISE EXCEPTION 'FAIL T1: transition % / can_edit %', v_r ->> 'transition_status', v_r ->> 'can_edit';
  END IF;
  RAISE NOTICE 'PASS T1 handover list';

  -- T2 ──────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
          'benefit_id', v_b1, 'next_due_date', v_today + 30, 'review_by_date', v_today + 365)));
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T2: saved without an owner'; END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
          'benefit_id', v_b1, 'owner_id', v_me, 'review_by_date', v_today + 365)));
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T2: saved a monthly benefit without a due date'; END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
          'benefit_id', v_b1, 'owner_id', v_me, 'next_due_date', v_today + 30, 'review_by_date', v_today - 1)));
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T2: saved a review-by date in the past'; END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
          'benefit_id', v_b1, 'owner_id', v_me, 'next_due_date', v_today + 400, 'review_by_date', v_today + 365)));
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T2: saved a due date after the review-by date'; END IF;
  v_outsider := (SELECT u.id FROM public.users u
                  WHERE u.id NOT IN (SELECT public.bac_org_member_ids(v_acc)) AND COALESCE(u.is_active, TRUE)
                  ORDER BY u.created_at LIMIT 1);
  IF v_outsider IS NOT NULL THEN
    v_failed := FALSE;
    BEGIN PERFORM public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
            'benefit_id', v_b1, 'owner_id', v_outsider, 'next_due_date', v_today + 30, 'review_by_date', v_today + 365)));
    EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T2: an owner outside the organisation was accepted'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.benefit_aftercare WHERE benefit_id = v_b1) THEN
    RAISE EXCEPTION 'FAIL T2: a refused save left a row';
  END IF;
  RAISE NOTICE 'PASS T2 handover rules';

  -- T3 ──────────────────────────────────────────────────────────────────────
  v_r := public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
           'benefit_id', v_b1, 'owner_id', v_me, 'next_due_date', v_today + 30, 'review_by_date', v_today + 365)));
  IF v_r ->> 'transition_status' <> 'in_progress'
     OR (SELECT benefits_transition_status FROM public.project_closures WHERE id = v_closure) <> 'in_progress' THEN
    RAISE EXCEPTION 'FAIL T3: expected in_progress, got % / %', v_r ->> 'transition_status',
      (SELECT benefits_transition_status FROM public.project_closures WHERE id = v_closure);
  END IF;
  UPDATE public.project_closures SET benefits_transition_status = 'complete' WHERE id = v_closure;
  IF (SELECT benefits_transition_status FROM public.project_closures WHERE id = v_closure) <> 'in_progress' THEN
    RAISE EXCEPTION 'FAIL T3: a hand edit changed the derived flag';
  END IF;
  v_r := public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
           'benefit_id', v_b2, 'owner_id', v_me, 'next_due_date', NULL, 'review_by_date', v_today + 365)));
  IF (SELECT benefits_transition_status FROM public.project_closures WHERE id = v_closure) <> 'complete' THEN
    RAISE EXCEPTION 'FAIL T3: all handed over must be complete';
  END IF;
  IF (SELECT next_due_date FROM public.benefit_aftercare WHERE benefit_id = v_b2) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL T3: an on-demand benefit got a due date';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.benefit_aftercare_events WHERE benefit_id = v_b1 AND event_type = 'handover') THEN
    RAISE EXCEPTION 'FAIL T3: handover not in the history';
  END IF;
  RAISE NOTICE 'PASS T3 derived flag';

  -- T4 ──────────────────────────────────────────────────────────────────────
  IF public.bac_next_due('weekly', DATE '2027-01-31') <> DATE '2027-02-07'
     OR public.bac_next_due('monthly', DATE '2027-01-31') <> DATE '2027-02-28'
     OR public.bac_next_due('quarterly', DATE '2027-01-15') <> DATE '2027-04-15'
     OR public.bac_next_due('annually', DATE '2027-01-15') <> DATE '2028-01-15'
     OR public.bac_next_due('on_demand', DATE '2027-01-15') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL T4: next due maths';
  END IF;
  IF public.bac_due_state('tracking', DATE '2027-01-20', DATE '2027-12-31', DATE '2027-01-10', 7, 14) <> 'on_track'
     OR public.bac_due_state('tracking', DATE '2027-01-20', DATE '2027-12-31', DATE '2027-01-15', 7, 14) <> 'due_soon'
     OR public.bac_due_state('tracking', DATE '2027-01-20', DATE '2027-12-31', DATE '2027-01-20', 7, 14) <> 'due'
     OR public.bac_due_state('tracking', DATE '2027-01-20', DATE '2027-12-31', DATE '2027-02-04', 7, 14) <> 'overdue'
     OR public.bac_due_state('tracking', NULL, DATE '2027-01-01', DATE '2027-01-02', 7, 14) <> 'review'
     OR public.bac_due_state('end_proposed', DATE '2027-01-20', NULL, DATE '2027-03-01', 7, 14) <> 'awaiting_confirmation'
     OR public.bac_due_state('ended', NULL, NULL, DATE '2027-03-01', 7, 14) <> 'ended' THEN
    RAISE EXCEPTION 'FAIL T4: due states';
  END IF;
  RAISE NOTICE 'PASS T4 due maths and states';

  -- T5 ──────────────────────────────────────────────────────────────────────
  v_member := (SELECT u.id FROM public.users u
                WHERE u.id IN (SELECT public.bac_org_member_ids(v_acc)) AND u.id <> v_me AND u.auth_user_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM public.project_memberships pm WHERE pm.project_id = v_p AND pm.user_id = u.id)
                  AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.project_id = v_p AND ur.user_id = u.id)
                ORDER BY u.created_at LIMIT 1);
  IF v_member IS NULL THEN
    RAISE NOTICE 'SKIP T5 (no organisation member outside the project)';
  ELSE
    v_mem_auth := (SELECT auth_user_id FROM public.users WHERE id = v_member);
    PERFORM public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
      'benefit_id', v_b1, 'owner_id', v_member, 'next_due_date', v_today + 30, 'review_by_date', v_today + 365)));
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_mem_auth, 'role', 'authenticated')::TEXT, true);
    IF public.bac_access('public', v_b1) IS DISTINCT FROM 'record' AND public.bac_access('public', v_b1) IS DISTINCT FROM 'manage' THEN
      RAISE EXCEPTION 'FAIL T5: the owner has access %', public.bac_access('public', v_b1);
    END IF;
    v_r := public.benefits_after_closure_record(v_b1::TEXT, v_today, 80, 'good', 'Test only');
    IF (v_r ->> 'next_due_date')::DATE <> public.bac_next_due('monthly', v_today)
       OR (SELECT current_value FROM public.benefits WHERE id = v_b1) <> 80
       OR (SELECT next_due_date FROM public.benefit_aftercare WHERE benefit_id = v_b1) <> public.bac_next_due('monthly', v_today) THEN
      RAISE EXCEPTION 'FAIL T5: measurement did not move the due date: %', v_r;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.benefits_after_closure_my_list() -> 'rows') e
                    WHERE e ->> 'benefit_id' = v_b1::TEXT) THEN
      RAISE EXCEPTION 'FAIL T5: My benefits does not list the owner''s benefit';
    END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
    PERFORM public.benefits_after_closure_handover_save(v_p::TEXT, jsonb_build_array(jsonb_build_object(
      'benefit_id', v_b1, 'owner_id', v_me, 'next_due_date', v_today + 30, 'review_by_date', v_today + 365)));
    RAISE NOTICE 'PASS T5 owner records without project access';
  END IF;

  -- T6 ──────────────────────────────────────────────────────────────────────
  v_other := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
               WHERE a.id <> v_acc AND u.auth_user_id IS NOT NULL AND u.auth_user_id <> v_auth
                 AND u.id NOT IN (SELECT public.bac_org_member_ids(v_acc))
               ORDER BY a.created_at LIMIT 1);
  IF v_other IS NULL THEN
    RAISE NOTICE 'SKIP T6 (no other organisation)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::TEXT, true);
    v_failed := FALSE;
    BEGIN PERFORM public.benefits_after_closure_get(v_b1::TEXT);
    EXCEPTION WHEN no_data_found OR insufficient_privilege THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T6: another organisation read the benefit'; END IF;
    v_failed := FALSE;
    BEGIN PERFORM public.benefits_after_closure_record(v_b1::TEXT, CURRENT_DATE, 1, 'good', NULL);
    EXCEPTION WHEN no_data_found OR insufficient_privilege THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T6: another organisation recorded a measurement'; END IF;
    BEGIN
      v_r := public.benefits_after_closure_list();
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') e WHERE e ->> 'benefit_id' = v_b1::TEXT) THEN
        RAISE EXCEPTION 'FAIL T6: another organisation lists the benefit';
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
    RAISE NOTICE 'PASS T6 other organisation refused';
  END IF;

  -- T7 ──────────────────────────────────────────────────────────────────────
  UPDATE public.module_access_overrides SET is_enabled = FALSE WHERE module_code = 'benefits_after_closure' AND account_id = v_acc;
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_handover_list(v_p::TEXT);
  EXCEPTION WHEN insufficient_privilege THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T7: handover list worked with the module off'; END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_my_list();
  EXCEPTION WHEN insufficient_privilege THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T7: My benefits worked with the module off'; END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'benefits_after_closure' AND account_id = v_acc;
  RAISE NOTICE 'PASS T7 module off refuses';

  -- T8 ──────────────────────────────────────────────────────────────────────
  IF v_acc NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE NOTICE 'SKIP T8, T11 (escalation), T13 (the organisation owner is not a PMO admin here)';
  ELSE
    v_r := public.benefits_after_closure_list();
    IF NOT (v_r ->> 'can_manage')::BOOLEAN
       OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') e WHERE e ->> 'benefit_id' = v_b1::TEXT AND e ->> 'access' = 'manage') THEN
      RAISE EXCEPTION 'FAIL T8: PMO list';
    END IF;
    v_r := public.benefits_after_closure_get('BACT-0002');
    IF jsonb_array_length(v_r -> 'members') = 0 THEN RAISE EXCEPTION 'FAIL T8: PMO gets no members for reassignment'; END IF;
    RAISE NOTICE 'PASS T8 PMO list and reassign';
  END IF;

  -- T9 ──────────────────────────────────────────────────────────────────────
  v_role := (SELECT pm.project_role_id FROM public.project_memberships pm WHERE pm.project_role_id IS NOT NULL LIMIT 1);
  IF v_member IS NULL OR v_role IS NULL THEN
    RAISE NOTICE 'SKIP T9 (no organisation member outside the project, or no project role)';
  ELSE
    INSERT INTO public.project_memberships (id, project_id, user_id, project_role_id, is_active)
    VALUES (gen_random_uuid(), v_p, v_member, v_role, FALSE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_mem_auth, 'role', 'authenticated')::TEXT, true);
    IF v_acc IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
      RAISE NOTICE 'SKIP T9 (the member is a PMO admin)';
    ELSE
      IF public.bac_access('public', v_b1) IS DISTINCT FROM 'view' THEN
        RAISE EXCEPTION 'FAIL T9: a former member has access %', public.bac_access('public', v_b1);
      END IF;
      v_failed := FALSE;
      BEGIN PERFORM public.benefits_after_closure_record(v_b1::TEXT, v_today, 1, 'good', NULL);
      EXCEPTION WHEN insufficient_privilege THEN v_failed := TRUE; END;
      IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T9: a viewer recorded a measurement'; END IF;
      RAISE NOTICE 'PASS T9 former member views only';
    END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  END IF;

  -- T10 ─────────────────────────────────────────────────────────────────────
  UPDATE public.benefit_aftercare SET next_due_date = v_today WHERE benefit_id = v_b1;
  DELETE FROM public.reminder_markers WHERE record_id IN (v_b1, v_b2);
  PERFORM public.run_due_reminders('{}'::jsonb);
  IF NOT EXISTS (SELECT 1 FROM public.reminder_markers WHERE record_id = v_b1 AND record_type = 'benefit_measurement_due_today')
     OR NOT EXISTS (SELECT 1 FROM public.reminder_markers WHERE record_id = v_b1 AND record_type = 'benefit_measurement_due') THEN
    RAISE EXCEPTION 'FAIL T10: no reminder for the due measurement';
  END IF;
  v_n := (SELECT COUNT(*) FROM public.reminder_markers WHERE record_id = v_b1);
  PERFORM public.run_due_reminders('{}'::jsonb);
  IF (SELECT COUNT(*) FROM public.reminder_markers WHERE record_id = v_b1) <> v_n THEN
    RAISE EXCEPTION 'FAIL T10: the reminder was sent twice';
  END IF;
  RAISE NOTICE 'PASS T10 reminders once per due date';

  -- T11 ─────────────────────────────────────────────────────────────────────
  UPDATE public.benefit_aftercare SET next_due_date = v_today - v_esc WHERE benefit_id = v_b1;
  PERFORM public.run_due_reminders('{}'::jsonb);
  IF NOT EXISTS (SELECT 1 FROM public.reminder_markers WHERE record_id = v_b1 AND record_type = 'benefit_measurement_overdue') THEN
    RAISE EXCEPTION 'FAIL T11: no escalation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.reminder_markers m, unnest(m.recipient_user_ids) x(id)
              WHERE m.record_id = v_b1 AND m.record_type = 'benefit_measurement_overdue'
                -- Both helpers return UUID[]; an empty array (not NULL) so "<> ALL" stays true for strangers.
                AND x.id <> ALL (COALESCE(public.bj_account_admin_users(v_acc), '{}'::UUID[]))
                AND x.id <> ALL (COALESCE(public.bj_project_role_users('public', v_p, 'project_manager'), '{}'::UUID[]))) THEN
    RAISE EXCEPTION 'FAIL T11: escalation reached someone who is not a PMO admin of the organisation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.reminder_markers WHERE record_id = v_b2
              AND record_type IN ('benefit_measurement_due', 'benefit_measurement_due_today', 'benefit_measurement_overdue')) THEN
    RAISE EXCEPTION 'FAIL T11: an on-demand benefit got a measurement reminder';
  END IF;
  RAISE NOTICE 'PASS T11 escalation and on demand';

  -- T12 ─────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_propose_end('BACT-0001', 'realized', '   ');
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T12: ended without a note'; END IF;
  PERFORM public.benefits_after_closure_propose_end('BACT-0001', 'realized', 'Target held for six months');
  IF (SELECT state FROM public.benefit_aftercare WHERE benefit_id = v_b1) <> 'end_proposed' THEN
    RAISE EXCEPTION 'FAIL T12: state not end_proposed';
  END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_record('BACT-0001', v_today, 1, 'good', NULL);
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T12: measurement allowed while the end is proposed'; END IF;
  RAISE NOTICE 'PASS T12 end proposal';

  -- T13 ─────────────────────────────────────────────────────────────────────
  IF v_acc IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    v_failed := FALSE;
    BEGIN PERFORM public.benefits_after_closure_decide_end('BACT-0001', TRUE, '');
    EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T13: decided without a comment'; END IF;
    PERFORM public.benefits_after_closure_decide_end('BACT-0001', FALSE, 'Please add the last quarter first');
    IF (SELECT state FROM public.benefit_aftercare WHERE benefit_id = v_b1) <> 'tracking' THEN
      RAISE EXCEPTION 'FAIL T13: send back did not reopen tracking';
    END IF;
    PERFORM public.benefits_after_closure_propose_end('BACT-0001', 'realized', 'Target held for six months');
    PERFORM public.benefits_after_closure_decide_end('BACT-0001', TRUE, 'Figures match the finance report');
    IF (SELECT state FROM public.benefit_aftercare WHERE benefit_id = v_b1) <> 'ended'
       OR (SELECT benefit_status FROM public.benefits WHERE id = v_b1) <> 'realized'
       OR (SELECT actual_realization_date FROM public.benefits WHERE id = v_b1) IS NULL THEN
      RAISE EXCEPTION 'FAIL T13: confirm did not end the benefit';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.benefit_aftercare_events WHERE benefit_id = v_b1 AND event_type = 'end_sent_back')
       OR NOT EXISTS (SELECT 1 FROM public.benefit_aftercare_events WHERE benefit_id = v_b1 AND event_type = 'end_confirmed') THEN
      RAISE EXCEPTION 'FAIL T13: decisions not in the history';
    END IF;
    RAISE NOTICE 'PASS T13 PMO decision';
  END IF;

  -- T14 ─────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_extend('BACT-0002', v_today + 100, 'Needs more time');
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T14: extended to an earlier date'; END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.benefits_after_closure_extend('BACT-0002', v_today + 500, ' ');
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T14: extended without a reason'; END IF;
  PERFORM public.benefits_after_closure_extend('BACT-0002', v_today + 500, 'The second phase goes live later');
  IF (SELECT review_by_date FROM public.benefit_aftercare WHERE benefit_id = v_b2) <> v_today + 500
     OR NOT EXISTS (SELECT 1 FROM public.benefit_aftercare_events WHERE benefit_id = v_b2 AND event_type = 'extend') THEN
    RAISE EXCEPTION 'FAIL T14: extension not saved';
  END IF;
  RAISE NOTICE 'PASS T14 extend';

  -- T15–T17 Simulator ───────────────────────────────────────────────────────
  v_sp := (SELECT pp.id FROM sim.practice_projects pp JOIN auth.users au ON au.id = pp.user_id
            JOIN public.users u ON u.auth_user_id = pp.user_id ORDER BY pp.created_at LIMIT 1);
  IF v_sp IS NULL THEN
    RAISE NOTICE 'SKIP T15–T17 (no practice project whose learner can sign in)';
  ELSE
    v_sp_auth := (SELECT user_id FROM sim.practice_projects WHERE id = v_sp);
    v_sp_acc := public.bj_project_account('sim', v_sp);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_sp_auth, 'role', 'authenticated')::TEXT, true);
    IF v_sp_acc IS NOT NULL THEN
      INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
      VALUES ('benefits_after_closure', v_sp_acc, TRUE, 'v1710 test')
      ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
    END IF;
    IF NOT public.bac_module_on('simulator', v_sp_auth, v_sp_acc) THEN
      RAISE NOTICE 'SKIP T15–T17 (module not available to the learner)';
    ELSE
      INSERT INTO sim.practice_benefits (id, practice_project_id, benefit_code, benefit_name, benefit_category, benefit_type,
                                         tracking_frequency, user_id)
      VALUES (v_pb, v_sp, 'PBT-0001', 'BAC test practice saving', 'financial', 'quantifiable', 'monthly', v_sp_auth);
      v_today := public.ew_project_today('sim', v_sp, v_sp_acc);

      -- T15
      v_r := sim.benefits_after_closure_handover_save(v_sp::TEXT, jsonb_build_array(jsonb_build_object(
               'benefit_id', v_pb, 'owner_id', v_sp_auth, 'next_due_date', (v_today + INTERVAL '1 month')::DATE,
               'review_by_date', v_today + 365)));
      IF NOT EXISTS (SELECT 1 FROM sim.benefit_aftercare WHERE practice_benefit_id = v_pb AND state = 'tracking') THEN
        RAISE EXCEPTION 'FAIL T15: practice handover not saved';
      END IF;
      RAISE NOTICE 'PASS T15 practice handover';

      -- T16
      PERFORM sim.benefits_after_closure_advance(v_sp::TEXT);
      v_r := (SELECT e FROM jsonb_array_elements(sim.benefits_after_closure_my_list() -> 'rows') e
               WHERE e ->> 'benefit_id' = v_pb::TEXT);
      IF v_r IS NULL OR v_r ->> 'due_state' NOT IN ('due', 'due_soon') THEN
        RAISE EXCEPTION 'FAIL T16: after one advance the measurement should be due: %', v_r;
      END IF;
      PERFORM sim.benefits_after_closure_advance(v_sp::TEXT);
      v_r := (SELECT e FROM jsonb_array_elements(sim.benefits_after_closure_my_list() -> 'rows') e
               WHERE e ->> 'benefit_id' = v_pb::TEXT);
      IF v_r ->> 'due_state' <> 'overdue' THEN
        RAISE EXCEPTION 'FAIL T16: after two advances the measurement should be overdue: %', v_r;
      END IF;
      v_r := sim.benefits_after_closure_record(v_pb::TEXT, v_today, 10, 'good', 'Test only');
      IF (SELECT current_value FROM sim.practice_benefits WHERE id = v_pb) <> 10 THEN
        RAISE EXCEPTION 'FAIL T16: practice measurement not saved';
      END IF;
      RAISE NOTICE 'PASS T16 advance one period';

      -- T17
      v_learner2 := (SELECT pp.user_id FROM sim.practice_projects pp
                      WHERE pp.user_id <> v_sp_auth
                        AND v_sp NOT IN (SELECT m.practice_project_id FROM sim.practice_project_memberships m WHERE m.user_id = pp.user_id)
                      ORDER BY pp.created_at LIMIT 1);
      IF v_learner2 IS NULL THEN
        RAISE NOTICE 'SKIP T17 (no second learner)';
      ELSE
        PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_learner2, 'role', 'authenticated')::TEXT, true);
        IF v_sp IN (SELECT sim.auth_user_visible_practice_project_ids()) THEN
          RAISE NOTICE 'SKIP T17 (the second learner can see the practice project, e.g. a practice PMO admin)';
        ELSE
          v_failed := FALSE;
          BEGIN PERFORM sim.benefits_after_closure_get(v_pb::TEXT);
          EXCEPTION WHEN no_data_found OR insufficient_privilege THEN v_failed := TRUE; END;
          IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T17: another learner read the practice benefit'; END IF;
          RAISE NOTICE 'PASS T17 other learner refused';
        END IF;
      END IF;
    END IF;
  END IF;

  RAISE NOTICE 'v1710: all run tests passed';
END $$;

ROLLBACK;
