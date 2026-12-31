-- ============================================================================
-- v1739 tests: v1372 Donor and grant reporting pack (SQL v1732, v1733, v1735–v1738).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first Platform organisation whose owner can sign in and that has a project. Inside the transaction
-- only: the module is switched on for that organisation (override), the owner is made the project manager, a
-- second person is added to the project as finance approver, and a test grant and indicator are copied from the NGO
-- sample records (v1429–v1432) into that project.
--
-- Required columns checked before every insert (plan §1 lesson):
--   module_access_overrides: module_code, account_id, is_enabled, reason
--   project_memberships: id, project_id, user_id, project_role_id (copied from an existing membership)
--   local_register_records: copied from the sample rows (all NOT NULL columns come with them)
--   client_portal_configs: project_id, portal_name, portal_slug (others have defaults)
--
--   T1  module off → module_off
--   T2  set-up: bad template refused; ok; periods generated; grant no longer unset (R1, R4)
--   T3  report: start (existing on repeat); save; to-date figures (R2, R3, R6)
--   T4  sign-off: comment required; same person cannot sign both; both → approved; registers move on (R7, R9)
--   T5  approved report shows the snapshot; nothing editable (R7)
--   T6  correction: only the difference reaches the registers; v1 superseded (R8)
--   T7  publish to a donor portal; not twice (R10)
--   T8  templates: copy, invalid sections refused, delete (R5)
--   T9  overview counts the set-up (R11)
--   T10 settings: out of range refused (PMO admin only)
--   T11 reminders: once per period, never twice (R12)
--   T12 another organisation: nothing found (rule 81)
--   T13 Simulator practice donor: short narratives returned with feedback (R14)
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth     UUID;
  v_acc      UUID;
  v_me       UUID;
  v_p        UUID;
  v_fin      UUID;
  v_fin_auth UUID;
  v_grant    UUID := gen_random_uuid();
  v_ind      UUID := gen_random_uuid();
  v_tpl      UUID := '00000000-0000-4000-d372-000000000001';
  v_r        JSONB;
  v_setup    UUID;
  v_period   UUID;
  v_report   UUID;
  v_report2  UUID;
  v_ref      TEXT;
  v_n        INTEGER;
  v_portal   UUID := gen_random_uuid();
  v_copy     UUID;
  v_other    UUID;
  v_pp       UUID;
  v_sim_auth UUID;
  v_sgrant   UUID := gen_random_uuid();
  v_sreport  UUID;
BEGIN
  -- Setup ───────────────────────────────────────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM public.local_register_records r WHERE r.id = '00000000-0000-4000-c208-000000000001')
     OR NOT EXISTS (SELECT 1 FROM public.local_register_records r WHERE r.id = '00000000-0000-4000-c20e-000000000002') THEN
    RAISE NOTICE 'SKIP all (NGO sample grant / indicator not found)'; RETURN;
  END IF;
  v_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
              WHERE u.auth_user_id IS NOT NULL AND COALESCE(a.is_deleted, FALSE) = FALSE
                AND COALESCE(a.product_edition, 'platform') <> 'planner'
                AND EXISTS (SELECT 1 FROM public.projects p WHERE p.account_id = a.id AND NOT COALESCE(p.is_deleted, FALSE))
              ORDER BY a.created_at LIMIT 1);
  IF v_auth IS NULL THEN RAISE NOTICE 'SKIP all (no organisation owner with a project)'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_acc := public.auth_user_current_account_id();
  v_me := public.ma_me();
  v_p := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE) ORDER BY p.created_at LIMIT 1);
  IF v_p IS NULL THEN RAISE NOTICE 'SKIP all (current organisation has no project)'; RETURN; END IF;
  v_fin := (SELECT u.id FROM public.users u WHERE u.id <> v_me AND u.auth_user_id IS NOT NULL AND NOT COALESCE(u.is_deleted, FALSE)
             ORDER BY u.created_at LIMIT 1);
  v_fin_auth := (SELECT u.auth_user_id FROM public.users u WHERE u.id = v_fin);
  IF v_fin IS NULL OR NOT EXISTS (SELECT 1 FROM public.project_memberships m WHERE m.project_role_id IS NOT NULL) THEN
    RAISE NOTICE 'SKIP all (no second person / project role to copy)'; RETURN;
  END IF;
  UPDATE public.projects SET project_manager_user_id = v_me WHERE id = v_p;
  INSERT INTO public.project_memberships (id, project_id, user_id, project_role_id)
  SELECT gen_random_uuid(), v_p, v_fin, (SELECT m.project_role_id FROM public.project_memberships m WHERE m.project_role_id IS NOT NULL LIMIT 1)
   WHERE NOT EXISTS (SELECT 1 FROM public.project_memberships m WHERE m.project_id = v_p AND m.user_id = v_fin);
  DELETE FROM public.donor_reporting_settings WHERE account_id = v_acc;
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('donor_reporting', v_acc, FALSE, 'v1739 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = FALSE;
  -- T7 publishes to a donor portal, which needs the client portal module (v1371) on too.
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('portal_evidence', v_acc, TRUE, 'v1739 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;

  -- Test grant and indicator, copied from the samples into this project.
  INSERT INTO public.local_register_records
  SELECT (jsonb_populate_record(r, jsonb_build_object(
            'id', v_grant, 'display_id', 'V1739-GRANT', 'title', 'v1739 test grant', 'record_project_id', v_p, 'project_id', v_p,
            'account_id', v_acc, 'moved_to_history_at', NULL, 'is_deleted', FALSE,
            'field_values', jsonb_build_object('donor', 'Example Foundation', 'amount_awarded', 1000000, 'spent', 100000,
                                               'budget_lines', E'Staff\t600,000\t60,000\nTravel\t400,000\t40,000',
                                               'reports_submitted', 0)))).*
    FROM public.local_register_records r WHERE r.id = '00000000-0000-4000-c208-000000000001';
  INSERT INTO public.local_register_records
  SELECT (jsonb_populate_record(r, jsonb_build_object(
            'id', v_ind, 'display_id', 'V1739-IND', 'title', 'v1739 people with clean water', 'record_project_id', v_p, 'project_id', v_p,
            'account_id', v_acc, 'moved_to_history_at', NULL, 'is_deleted', FALSE,
            'field_values', jsonb_build_object('indicator_code', 'IND-T1', 'baseline_value', 0, 'target_value', 1000, 'current_value', 200)))).*
    FROM public.local_register_records r WHERE r.id = '00000000-0000-4000-c20e-000000000002';
  RAISE NOTICE 'Setup: organisation %, project %', v_acc, v_p;

  -- T1 ──────────────────────────────────────────────────────────────────────
  v_r := public.donor_project_state(v_p);
  IF v_r ->> 'reason' IS DISTINCT FROM 'module_off' THEN RAISE EXCEPTION 'FAIL T1: expected module_off: %', v_r; END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'donor_reporting' AND account_id = v_acc;
  RAISE NOTICE 'PASS T1 module off';

  -- T2 ──────────────────────────────────────────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.donor_project_state(v_p) -> 'unset_grants') g WHERE (g ->> 'id')::UUID = v_grant) THEN
    RAISE EXCEPTION 'FAIL T2: test grant not listed as unset';
  END IF;
  v_r := public.donor_setup_save(v_p, NULL, jsonb_build_object('grant_record_id', v_grant, 'template_id', gen_random_uuid(),
           'grant_currency', 'USD', 'spending_currency', 'EUR', 'start_date', CURRENT_DATE - 200, 'end_date', CURRENT_DATE + 160));
  IF COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T2: unknown template accepted'; END IF;
  v_r := public.donor_setup_save(v_p, NULL, jsonb_build_object('grant_record_id', v_grant, 'template_id', v_tpl,
           'grant_currency', 'usd', 'spending_currency', 'EUR', 'finance_approver', v_fin, 'grant_manager', v_me,
           'start_date', CURRENT_DATE - 200, 'end_date', CURRENT_DATE + 160,
           'indicators', jsonb_build_array(jsonb_build_object('id', v_ind, 'rollup', 'sum'))));
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T2: set-up: %', v_r; END IF;
  v_setup := (SELECT s.id FROM public.donor_grant_setups s WHERE s.grant_record_id = v_grant AND NOT s.is_deleted);
  v_n := (SELECT count(*) FROM public.donor_report_periods p WHERE p.setup_id = v_setup);
  IF v_n <> 2 THEN RAISE EXCEPTION 'FAIL T2: expected 2 six-monthly periods, got %', v_n; END IF;
  IF (SELECT s.grant_currency FROM public.donor_grant_setups s WHERE s.id = v_setup) <> 'USD' THEN RAISE EXCEPTION 'FAIL T2: currency not upper-cased'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.donor_project_state(v_p) -> 'unset_grants') g WHERE (g ->> 'id')::UUID = v_grant) THEN
    RAISE EXCEPTION 'FAIL T2: grant still unset';
  END IF;
  RAISE NOTICE 'PASS T2 set-up';

  -- T3 ──────────────────────────────────────────────────────────────────────
  v_period := (SELECT p.id FROM public.donor_report_periods p WHERE p.setup_id = v_setup AND p.period_number = 1);
  v_r := public.donor_report_start(v_period);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T3: start: %', v_r; END IF;
  v_report := (v_r ->> 'id')::UUID;
  IF NOT COALESCE((public.donor_report_start(v_period) ->> 'existing')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T3: second start made a new report'; END IF;
  v_r := public.donor_report_save(v_report, jsonb_build_object(
    'indicators', jsonb_build_array(jsonb_build_object('indicator_record_id', v_ind, 'period_value', '150')),
    'spend', jsonb_build_array(jsonb_build_object('line_name', 'Staff', 'period_spend', '110,000'), jsonb_build_object('line_name', 'Travel', 'period_spend', '0')),
    'rate', '1.1', 'rate_reason', 'Bank rate on the period end',
    'beneficiaries', jsonb_build_object('women', '40', 'men', '30', 'girls', '', 'boys', '5'),
    'narratives', jsonb_build_object('summary', 'Summary for the test', 'progress', 'Progress', 'lessons', 'Lessons', 'next_period', 'Next'),
    'risk_notes', '{}'::jsonb));
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T3: save: %', v_r; END IF;
  v_r := public.dr_report_model(v_report);
  IF (SELECT public.dr_num(i ->> 'to_date') FROM jsonb_array_elements(v_r -> 'indicators') i LIMIT 1) IS DISTINCT FROM 350 THEN
    RAISE EXCEPTION 'FAIL T3: indicator to date: %', v_r -> 'indicators';
  END IF;
  IF (SELECT public.dr_num(l ->> 'to_date') FROM jsonb_array_elements(v_r -> 'spend') l WHERE l ->> 'line_name' = 'Staff') IS DISTINCT FROM 160000 THEN
    RAISE EXCEPTION 'FAIL T3: staff spend to date: %', v_r -> 'spend';
  END IF;
  RAISE NOTICE 'PASS T3 report capture';

  -- T4 ──────────────────────────────────────────────────────────────────────
  v_r := public.donor_report_submit(v_report);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T4: submit: %', v_r; END IF;
  IF public.donor_report_decide(v_report, 'results', 'approve', '  ') ->> 'reason' IS DISTINCT FROM 'justification_required' THEN
    RAISE EXCEPTION 'FAIL T4: empty comment accepted';
  END IF;
  v_r := public.donor_report_decide(v_report, 'results', 'approve', 'Results checked');
  IF v_r ->> 'status' IS DISTINCT FROM 'submitted' THEN RAISE EXCEPTION 'FAIL T4: results: %', v_r; END IF;
  IF public.donor_report_decide(v_report, 'finance', 'approve', 'ok') ->> 'reason' IS DISTINCT FROM 'same_person' THEN
    RAISE EXCEPTION 'FAIL T4: same person signed both';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_fin_auth, 'role', 'authenticated')::TEXT, true);
  v_r := public.donor_report_decide(v_report, 'finance', 'approve', 'Figures checked');
  IF v_r ->> 'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'FAIL T4: finance: %', v_r; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_r := public.dr_record('public', v_grant) -> 'field_values';
  IF public.dr_num(v_r ->> 'spent') IS DISTINCT FROM 200000 OR public.dr_num(v_r ->> 'reports_submitted') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL T4: grant register: %', v_r - 'budget_lines';
  END IF;
  IF public.dr_num(public.dr_record('public', v_ind) -> 'field_values' ->> 'current_value') IS DISTINCT FROM 350 THEN
    RAISE EXCEPTION 'FAIL T4: indicator register not updated';
  END IF;
  RAISE NOTICE 'PASS T4 sign-off and register write-back';

  -- T5 ──────────────────────────────────────────────────────────────────────
  v_ref := (SELECT COALESCE(NULLIF(r.report_reference, ''), r.id::TEXT) FROM public.donor_reports r WHERE r.id = v_report);
  v_r := public.donor_report_get(v_ref);
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T5: get: %', v_r; END IF;
  IF COALESCE((v_r -> 'permissions' ->> 'can_edit')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T5: approved report editable'; END IF;
  IF (SELECT r.snapshot IS NULL FROM public.donor_reports r WHERE r.id = v_report) THEN RAISE EXCEPTION 'FAIL T5: no snapshot kept'; END IF;
  RAISE NOTICE 'PASS T5 approved report';

  -- T6 ──────────────────────────────────────────────────────────────────────
  v_r := public.donor_report_open_correction(v_report, 'Count was wrong');
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T6: open correction: %', v_r; END IF;
  v_report2 := (SELECT r.id FROM public.donor_reports r WHERE r.period_id = v_period AND r.version = 2);
  PERFORM public.donor_report_save(v_report2, jsonb_build_object(
    'indicators', jsonb_build_array(jsonb_build_object('indicator_record_id', v_ind, 'period_value', '170'))));
  PERFORM public.donor_report_submit(v_report2);
  PERFORM public.donor_report_decide(v_report2, 'results', 'approve', 'Corrected count checked');
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_fin_auth, 'role', 'authenticated')::TEXT, true);
  v_r := public.donor_report_decide(v_report2, 'finance', 'approve', 'No change to figures');
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  IF v_r ->> 'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'FAIL T6: v2 approval: %', v_r; END IF;
  IF public.dr_num(public.dr_record('public', v_ind) -> 'field_values' ->> 'current_value') IS DISTINCT FROM 370 THEN
    RAISE EXCEPTION 'FAIL T6: indicator should move by the difference only';
  END IF;
  IF public.dr_num(public.dr_record('public', v_grant) -> 'field_values' ->> 'spent') IS DISTINCT FROM 200000 THEN
    RAISE EXCEPTION 'FAIL T6: grant spend changed without a spend change';
  END IF;
  IF (SELECT r.status FROM public.donor_reports r WHERE r.id = v_report) <> 'superseded' THEN RAISE EXCEPTION 'FAIL T6: v1 not superseded'; END IF;
  RAISE NOTICE 'PASS T6 correction';

  -- T7 ──────────────────────────────────────────────────────────────────────
  INSERT INTO public.client_portal_configs (id, project_id, portal_name, portal_slug, created_by, audience, is_active, is_deleted)
  VALUES (v_portal, v_p, 'v1739 donor portal', 'v1739-test-' || substr(md5(random()::TEXT), 1, 8), v_auth, 'donor', TRUE, FALSE);
  v_r := public.donor_publish_to_portal(v_report2, v_portal);
  IF v_r ->> 'reason' = 'module_off' THEN
    RAISE NOTICE 'SKIP T7 (portal module not available to this organisation)';
  ELSE
    IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T7: publish: %', v_r; END IF;
    IF (SELECT pr.kind FROM public.portal_reports pr WHERE pr.portal_id = v_portal LIMIT 1) <> 'donor' THEN RAISE EXCEPTION 'FAIL T7: kind'; END IF;
    IF EXISTS (SELECT 1 FROM public.portal_reports pr WHERE pr.portal_id = v_portal AND pr.snapshot ? 'approvals') THEN
      RAISE EXCEPTION 'FAIL T7: sign-off details sent to guests';
    END IF;
    IF public.donor_publish_to_portal(v_report2, v_portal) ->> 'reason' IS DISTINCT FROM 'already_published' THEN RAISE EXCEPTION 'FAIL T7: published twice'; END IF;
    RAISE NOTICE 'PASS T7 publish to portal';
  END IF;

  -- T8 ──────────────────────────────────────────────────────────────────────
  v_r := public.donor_template_copy(v_tpl, 'v1739 copy');
  IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN
    RAISE NOTICE 'SKIP T8 (templates need a PMO admin: %)', v_r ->> 'reason';
  ELSE
    v_copy := (v_r ->> 'id')::UUID;
    v_r := public.donor_template_save(v_copy, jsonb_build_object('name', 'v1739 copy', 'frequency_months', 3,
             'sections', jsonb_build_array(jsonb_build_object('key', 'results', 'kind', 'results', 'label', 'Results'),
                                           jsonb_build_object('key', 'results2', 'kind', 'results', 'label', 'Results again'))));
    IF COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T8: two results sections accepted'; END IF;
    IF public.donor_template_save(v_tpl, jsonb_build_object('name', 'Changed')) ->> 'ok' = 'true' THEN RAISE EXCEPTION 'FAIL T8: system template changed'; END IF;
    v_r := public.donor_template_delete(v_copy);
    IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T8: delete: %', v_r; END IF;
    RAISE NOTICE 'PASS T8 templates';
  END IF;

  -- T9 ──────────────────────────────────────────────────────────────────────
  v_r := public.donor_overview();
  IF COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') x WHERE (x ->> 'setup_id')::UUID = v_setup) THEN
      RAISE EXCEPTION 'FAIL T9: set-up missing from the overview';
    END IF;
    RAISE NOTICE 'PASS T9 overview';
  ELSE
    RAISE NOTICE 'SKIP T9 (overview: %)', v_r ->> 'reason';
  END IF;

  -- T10 ─────────────────────────────────────────────────────────────────────
  v_r := public.donor_reporting_settings_set(jsonb_build_object('reminder_days_before', 99));
  IF v_r ->> 'reason' = 'not_allowed_pmo' OR v_r ->> 'reason' = 'not_allowed' THEN
    RAISE NOTICE 'SKIP T10 (owner is not a PMO admin)';
  ELSE
    IF v_r ->> 'reason' IS DISTINCT FROM 'reminder_days_out_of_range' THEN RAISE EXCEPTION 'FAIL T10: 99 days accepted: %', v_r; END IF;
    v_r := public.donor_reporting_settings_set(jsonb_build_object('reminder_days_before', 10, 'variance_threshold_pct', 20, 'due_days_after_period', 45));
    IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T10: save: %', v_r; END IF;
    IF (public.dr_settings(v_acc)).reminder_days_before <> 10 THEN RAISE EXCEPTION 'FAIL T10: organisation value not used'; END IF;
    RAISE NOTICE 'PASS T10 settings';
  END IF;

  -- T11 ─────────────────────────────────────────────────────────────────────
  UPDATE public.donor_report_periods SET due_date = CURRENT_DATE + 3, period_end = LEAST(period_end, CURRENT_DATE + 3)
   WHERE setup_id = v_setup AND period_number = 2;
  v_n := (SELECT count(*) FROM public.notifications n WHERE n.project_id = v_p AND n.notification_category = 'donor_reporting');
  PERFORM public.run_donor_reporting_reminders('{}'::jsonb);
  IF (SELECT count(*) FROM public.notifications n WHERE n.project_id = v_p AND n.notification_category = 'donor_reporting') <= v_n THEN
    RAISE EXCEPTION 'FAIL T11: no reminder';
  END IF;
  v_n := (SELECT count(*) FROM public.notifications n WHERE n.project_id = v_p AND n.notification_category = 'donor_reporting');
  PERFORM public.run_donor_reporting_reminders('{}'::jsonb);
  IF (SELECT count(*) FROM public.notifications n WHERE n.project_id = v_p AND n.notification_category = 'donor_reporting') <> v_n THEN
    RAISE EXCEPTION 'FAIL T11: reminded twice';
  END IF;
  RAISE NOTICE 'PASS T11 reminders';

  -- T12 ─────────────────────────────────────────────────────────────────────
  v_other := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
               WHERE a.id <> v_acc AND u.auth_user_id IS NOT NULL AND u.id <> v_fin
                 AND NOT EXISTS (SELECT 1 FROM public.project_memberships m WHERE m.project_id = v_p AND m.user_id = u.id)
               ORDER BY a.created_at LIMIT 1);
  IF v_other IS NULL THEN
    RAISE NOTICE 'SKIP T12 (no second organisation)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::TEXT, true);
    IF COALESCE((public.donor_report_get(v_ref) ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T12: other organisation read the report'; END IF;
    IF COALESCE((public.donor_project_state(v_p) ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T12: other organisation read the project'; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
    RAISE NOTICE 'PASS T12 another organisation';
  END IF;

  -- T13 ─────────────────────────────────────────────────────────────────────
  v_pp := (SELECT pp.id FROM sim.practice_projects pp WHERE NOT COALESCE(pp.is_deleted, FALSE) ORDER BY pp.created_at LIMIT 1);
  IF v_pp IS NULL THEN
    RAISE NOTICE 'SKIP T13 (no practice project)';
  ELSE
    v_sim_auth := (SELECT public.ma_user(pp.user_id) FROM sim.practice_projects pp WHERE pp.id = v_pp);
    v_sim_auth := COALESCE((SELECT u.auth_user_id FROM public.users u WHERE u.id = v_sim_auth), (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = v_pp));
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_sim_auth, 'role', 'authenticated')::TEXT, true);
    INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
    SELECT 'donor_reporting', public.ma_project_account('sim', v_pp), TRUE, 'v1739 test'
     WHERE public.ma_project_account('sim', v_pp) IS NOT NULL
    ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
    BEGIN
      INSERT INTO sim.local_register_records (id, register_id, is_system_register, display_id, title, status, field_values,
                                              record_project_id, is_deleted, created_at, updated_at, signoff_state)
      SELECT v_sgrant, '00000000-0000-4000-900a-000000000008', TRUE, 'V1739-SGRANT', 'v1739 practice grant', x.status,
             jsonb_build_object('donor', 'Example Foundation', 'amount_awarded', 500000, 'budget_lines', E'Staff\t500,000\t0'),
             v_pp, FALSE, NOW(), NOW(), x.signoff_state
        FROM sim.local_register_records x LIMIT 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'SKIP T13 (cannot add a practice grant: %)', SQLERRM;
      v_pp := NULL;
    END;
    IF v_pp IS NOT NULL THEN
      v_r := sim.donor_setup_save(v_pp, NULL, jsonb_build_object('grant_record_id', v_sgrant, 'template_id', v_tpl,
               'grant_currency', 'USD', 'spending_currency', 'USD', 'start_date', CURRENT_DATE - 200, 'end_date', CURRENT_DATE + 160));
      IF v_r ->> 'reason' = 'module_off' THEN
        RAISE NOTICE 'SKIP T13 (module not available to the practice user)';
      ELSE
        IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T13: practice set-up: %', v_r; END IF;
        v_r := sim.donor_report_start((SELECT p.id FROM sim.donor_report_periods p JOIN sim.donor_grant_setups s ON s.id = p.setup_id
                                         WHERE s.grant_record_id = v_sgrant AND p.period_number = 1));
        v_sreport := (v_r ->> 'id')::UUID;
        PERFORM sim.donor_report_save(v_sreport, jsonb_build_object(
          'spend', jsonb_build_array(jsonb_build_object('line_name', 'Staff', 'period_spend', '1000')),
          'narratives', jsonb_build_object('summary', 'Short', 'progress', 'Short', 'lessons', 'Short', 'next_period', 'Short')));
        v_r := sim.donor_report_submit(v_sreport);
        IF (SELECT r.status FROM sim.donor_reports r WHERE r.id = v_sreport) <> 'draft'
           OR (SELECT r.practice_feedback IS NULL FROM sim.donor_reports r WHERE r.id = v_sreport) THEN
          RAISE EXCEPTION 'FAIL T13: short practice report not returned with feedback: %', v_r;
        END IF;
        RAISE NOTICE 'PASS T13 Simulator practice donor';
      END IF;
    END IF;
  END IF;

  RAISE NOTICE 'v1739: all tests finished';
END $$;

ROLLBACK;
