-- ============================================================================
-- v1748 tests: v1373 Simulator for training buyers (SQL v1741–v1747).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first four sign-in accounts as owner (A), instructor (B), learner (C) and outsider (D). Inside the
-- transaction only: the module flag is switched on, real certificate templates and Project Coordinator learning paths
-- are switched off, and a test scenario, rubric, competencies, learning path and template are added.
--
-- Required columns checked before every insert:
--   sim.scenarios: name · sim.simulation_runs: user_id, scenario_id · sim.ai_assessments: run_id, user_id,
--   scenario_id, assessment_point, criteria, overall_score · sim.scenario_rubrics: scenario_id, criterion_key, title
--   sim.role_competencies: role_id, competency_key, competency_label · sim.learning_paths: role_id, title, modules
--   sim.learning_path_progress: user_id, path_id, module_id, status · sim.certificate_templates: template_code,
--   role_id, certificate_name · sim.team_subscriptions: owner_user_id · public.payment_transactions: reference,
--   amount, metadata
--
--   T1  module off → module_off
--   T2  owner names an instructor; instructor accepts; outsider cannot read the team
--   T3  cohorts: instructor cannot create; owner creates with instructor + members; instructor sees only theirs
--   T4  invites: bad email / duplicate / no seats left refused; bulk check without saving; bulk apply
--   T5  window: a run before the seat was claimed is not visible; after revoke later runs are not visible
--   T6  competence: mapped Assessor levels → Competent; score fallback when nothing is rated
--   T7  assignments: due in the past refused; done after a run at the pass mark; learner sees it
--   T8  certificates: auto issue; cohort that requires confirmation → waiting request; comment required; approve
--   T9  revoke: reason required; verify shows Revoked; verify unknown number → not_found
--   T10 payments: price not set refused; buy below minimum refused; buy; idempotent; renew extends; add seats pro rata;
--       amount too low refused
--   T11 expiry: past end → grace (not writable); past grace → ended with history
--   T12 jobs: triggers queue the certificate check; the job drains it; reminders once; digest runs
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_a     UUID;
  v_b     UUID;
  v_c     UUID;
  v_d     UUID;
  v_team  UUID;
  v_team2 UUID;
  v_r     JSONB;
  v_tok   TEXT;
  v_instr UUID;
  v_coh   UUID;
  v_coh2  UUID;
  v_seat  UUID;
  v_seat2 UUID;
  v_scen  UUID;
  v_run   UUID;
  v_path  UUID;
  v_asg   UUID;
  v_req   UUID;
  v_cert  UUID;
  v_num   TEXT;
  v_n     INTEGER;
  v_exp   TIMESTAMPTZ;
BEGIN
  -- Setup ───────────────────────────────────────────────────────────────────
  SELECT (array_agg(u.id ORDER BY u.id))[1], (array_agg(u.id ORDER BY u.id))[2], (array_agg(u.id ORDER BY u.id))[3], (array_agg(u.id ORDER BY u.id))[4]
    INTO v_a, v_b, v_c, v_d
    FROM (SELECT au.id FROM auth.users au ORDER BY au.id LIMIT 4) u;
  IF v_d IS NULL THEN RAISE NOTICE 'SKIP all (fewer than four sign-in accounts)'; RETURN; END IF;

  INSERT INTO admin.feature_flags (flag_key, flag_name, description, applies_to, is_enabled, updated_at)
  VALUES ('module.sim_training_buyers', 'Module: Simulator for training buyers', 'tests', 'simulator', FALSE, NOW())
  ON CONFLICT (flag_key) DO UPDATE SET is_enabled = FALSE;
  UPDATE sim.certificate_templates SET is_active = FALSE WHERE is_active;
  UPDATE sim.learning_paths SET is_active = FALSE WHERE role_id = 'project_coordinator' AND is_active;
  DELETE FROM sim.team_subscription_seats WHERE user_id IN (v_c, v_d) OR lower(invited_email) LIKE '%@training.example';

  INSERT INTO sim.scenarios (name, is_active) VALUES ('Test scenario (v1373 tests)', TRUE) RETURNING id INTO v_scen;
  INSERT INTO sim.role_competencies (role_id, competency_key, competency_label, sort_order)
  VALUES ('project_coordinator', 'zz_tb_plan', 'Test planning', 1), ('project_coordinator', 'zz_tb_risk', 'Test risk', 2);
  INSERT INTO sim.scenario_rubrics (scenario_id, criterion_key, title, competency_key)
  VALUES (v_scen, 'tb_plan', 'Plans the work', 'zz_tb_plan'), (v_scen, 'tb_risk', 'Handles risk', 'zz_tb_risk');
  INSERT INTO sim.learning_paths (role_id, title, modules, sequence, is_active)
  VALUES ('project_coordinator', 'Test path (v1373 tests)', '[{"id":"m1","title":"One","order":1},{"id":"m2","title":"Two","order":2}]'::jsonb, 0, TRUE)
  RETURNING id INTO v_path;
  INSERT INTO sim.certificate_templates (template_code, role_id, certificate_name, certificate_type, criteria, required_modules, is_active)
  VALUES ('zz_tb_cert', 'project_coordinator', 'Test Coordinator Certificate', 'role_mastery', '{}'::jsonb, '[]'::jsonb, TRUE);

  INSERT INTO sim.team_subscriptions (owner_user_id, seat_limit, status, started_at, expires_at, billing_cycle, team_name)
  VALUES (v_a, 3, 'active', NOW() - INTERVAL '10 days', NOW() + INTERVAL '20 days', 'monthly', 'Example Training Ltd team')
  RETURNING id INTO v_team;

  -- T1 module off ────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_a, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_my_teams() ->> 'reason' IS DISTINCT FROM 'module_off' THEN RAISE EXCEPTION 'FAIL T1: module off'; END IF;
  UPDATE admin.feature_flags SET is_enabled = TRUE WHERE flag_key = 'module.sim_training_buyers';
  IF (SELECT e ->> 'role' FROM jsonb_array_elements(sim.tb_my_teams() -> 'teams') e WHERE (e ->> 'id')::UUID = v_team) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'FAIL T1: owner sees team %', sim.tb_my_teams(); END IF;
  RAISE NOTICE 'PASS T1 module off';

  -- T2 instructors ───────────────────────────────────────────────────────────
  IF sim.tb_instructor_invite(v_team, 'not-an-email', NULL) ->> 'reason' IS DISTINCT FROM 'email_invalid' THEN RAISE EXCEPTION 'FAIL T2: bad email'; END IF;
  v_r := sim.tb_instructor_invite(v_team, 'trainer@training.example', 'Lead Trainer');
  IF (v_r ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T2: invite %', v_r; END IF;
  v_instr := (v_r ->> 'id')::UUID;
  IF sim.tb_instructor_invite(v_team, 'TRAINER@training.example', NULL) ->> 'reason' IS DISTINCT FROM 'already_instructor' THEN RAISE EXCEPTION 'FAIL T2: duplicate'; END IF;
  v_tok := (SELECT i.invite_token FROM sim.training_instructors i WHERE i.id = v_instr);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_b, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_instructor_invite(v_team, 'x@training.example', NULL) ->> 'reason' IS DISTINCT FROM 'not_allowed' THEN RAISE EXCEPTION 'FAIL T2: non-owner invites'; END IF;
  v_r := sim.tb_instructor_accept(v_tok);
  IF (v_r ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T2: accept %', v_r; END IF;
  IF sim.tb_role(v_team) IS DISTINCT FROM 'instructor' THEN RAISE EXCEPTION 'FAIL T2: instructor role'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_d, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_instructor_accept(v_tok) ->> 'reason' IS DISTINCT FROM 'invite_used' THEN RAISE EXCEPTION 'FAIL T2: token reuse'; END IF;
  IF sim.tb_team_get(v_team) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T2: outsider reads team'; END IF;
  RAISE NOTICE 'PASS T2 instructors';

  -- T4 invites (before cohorts are filled) ───────────────────────────────────
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_a, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_invite(v_team, 'bad email', NULL, NULL) ->> 'reason' IS DISTINCT FROM 'email_invalid' THEN RAISE EXCEPTION 'FAIL T4: bad email'; END IF;
  v_r := sim.tb_invite(v_team, 'learner.one@training.example', 'Learner One', NULL);
  IF (v_r ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T4: invite %', v_r; END IF;
  v_seat := (v_r ->> 'id')::UUID;
  IF sim.tb_invite(v_team, 'learner.one@training.example', NULL, NULL) ->> 'reason' IS DISTINCT FROM 'already_on_team' THEN RAISE EXCEPTION 'FAIL T4: duplicate'; END IF;
  v_r := sim.tb_invite_bulk(v_team, '[{"email":"a@training.example"},{"email":"a@training.example"},{"email":"b@training.example","cohorts":["Nope"]},{"email":"c@training.example"}]'::jsonb, FALSE);
  IF (v_r ->> 'ok')::BOOLEAN OR (v_r ->> 'problems')::INTEGER <> 2 OR v_r -> 'rows' -> 1 ->> 'problem' <> 'duplicate_in_file'
     OR v_r -> 'rows' -> 2 ->> 'problem' <> 'cohort_unknown' THEN RAISE EXCEPTION 'FAIL T4: bulk check %', v_r; END IF;
  IF (SELECT COUNT(*) FROM sim.team_subscription_seats s WHERE s.team_subscription_id = v_team) <> 1 THEN RAISE EXCEPTION 'FAIL T4: check saved rows'; END IF;
  v_r := sim.tb_invite_bulk(v_team, '[{"email":"a@training.example"},{"email":"c@training.example"},{"email":"d@training.example"}]'::jsonb, TRUE);
  IF v_r -> 'rows' -> 2 ->> 'problem' IS DISTINCT FROM 'no_seats_left' OR (v_r ->> 'applied')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T4: seat limit %', v_r; END IF;
  v_r := sim.tb_invite_bulk(v_team, '[{"email":"a@training.example","name":"Learner A"}]'::jsonb, TRUE);
  IF (v_r ->> 'applied')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T4: bulk apply %', v_r; END IF;
  v_seat2 := (SELECT s.id FROM sim.team_subscription_seats s WHERE s.team_subscription_id = v_team AND s.invited_email = 'a@training.example');
  IF NOT EXISTS (SELECT 1 FROM sim.team_subscription_seats s WHERE s.id = v_seat2 AND s.invitation_token IS NOT NULL) THEN RAISE EXCEPTION 'FAIL T4: token'; END IF;
  RAISE NOTICE 'PASS T4 invites';

  -- Learner C claims seat 1 (a run before the claim must stay private: T5).
  INSERT INTO sim.simulation_runs (user_id, scenario_id, status, completed_at, total_score, max_possible_score, selected_role)
  VALUES (v_c, v_scen, 'completed', NOW() - INTERVAL '3 days', 95, 100, 'project_coordinator');
  UPDATE sim.team_subscription_seats SET user_id = v_c, status = 'claimed', claimed_at = NOW() - INTERVAL '1 day' WHERE id = v_seat;

  -- T3 cohorts ───────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_b, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_cohort_save(v_team, NULL, '{"name":"X"}'::jsonb) ->> 'reason' IS DISTINCT FROM 'not_allowed' THEN RAISE EXCEPTION 'FAIL T3: instructor creates'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_a, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_cohort_save(v_team, NULL, '{"name":"Bad","start_date":"2027-02-10","end_date":"2027-02-01"}'::jsonb) ->> 'reason' IS DISTINCT FROM 'dates_invalid' THEN
    RAISE EXCEPTION 'FAIL T3: dates'; END IF;
  v_r := sim.tb_cohort_save(v_team, NULL, jsonb_build_object('name', 'Spring intake', 'instructor_ids', jsonb_build_array(v_instr), 'seat_ids', jsonb_build_array(v_seat)));
  IF (v_r ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T3: save %', v_r; END IF;
  v_coh := (v_r ->> 'id')::UUID;
  v_coh2 := (sim.tb_cohort_save(v_team, NULL, jsonb_build_object('name', 'Autumn intake', 'seat_ids', jsonb_build_array(v_seat2))) ->> 'id')::UUID;
  IF sim.tb_cohort_save(v_team, NULL, '{"name":"spring INTAKE"}'::jsonb) ->> 'reason' IS DISTINCT FROM 'name_taken' THEN RAISE EXCEPTION 'FAIL T3: name taken'; END IF;
  IF jsonb_array_length(sim.tb_team_get(v_team) -> 'cohorts') <> 2 THEN RAISE EXCEPTION 'FAIL T3: owner sees both'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_b, 'role', 'authenticated')::TEXT, true);
  v_r := sim.tb_team_get(v_team);
  IF jsonb_array_length(v_r -> 'cohorts') <> 1 OR jsonb_array_length(v_r -> 'seats') <> 1 THEN RAISE EXCEPTION 'FAIL T3: instructor scope %', v_r; END IF;
  IF sim.tb_cohort_get(v_coh2::TEXT) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T3: other cohort'; END IF;
  IF (sim.tb_cohort_get(v_coh::TEXT) ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T3: own cohort'; END IF;
  RAISE NOTICE 'PASS T3 cohorts';

  -- T5 window + T6 competence ────────────────────────────────────────────────
  v_r := sim.tb_learners(v_team, NULL);
  IF (v_r -> 'learners' -> 0 ->> 'runs_completed')::INTEGER <> 0 THEN RAISE EXCEPTION 'FAIL T5: run before claim visible %', v_r; END IF;
  INSERT INTO sim.simulation_runs (user_id, scenario_id, status, completed_at, total_score, max_possible_score, selected_role)
  VALUES (v_c, v_scen, 'completed', NOW() - INTERVAL '1 hour', 60, 100, 'project_coordinator') RETURNING id INTO v_run;
  -- Score fallback (nothing rated): best 60 < 70 → not competent.
  v_r := sim.tb_learner_detail(v_seat, NULL);
  IF v_r -> 'competence' ->> 'method' <> 'score' OR (v_r -> 'competence' ->> 'competent')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T6: fallback %', v_r -> 'competence'; END IF;
  IF jsonb_array_length(v_r -> 'runs') <> 1 THEN RAISE EXCEPTION 'FAIL T5: detail runs %', v_r -> 'runs'; END IF;
  INSERT INTO sim.ai_assessments (run_id, user_id, scenario_id, assessment_point, criteria, overall_score, created_at)
  VALUES (v_run, v_c, v_scen, 'run_end', '[{"criterion_key":"tb_plan","level":3,"reason":"Clear plan"},{"criterion_key":"tb_risk","level":4,"reason":"Good"}]'::jsonb, 80, NOW() - INTERVAL '50 minutes');
  v_r := sim.tb_learner_detail(v_seat, NULL);
  IF v_r -> 'competence' ->> 'method' <> 'assessor' OR (v_r -> 'competence' ->> 'competent')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T6: assessor %', v_r -> 'competence'; END IF;
  IF NOT (v_r -> 'competence' -> 'competencies') @> '[{"key":"zz_tb_risk","level":"advanced"}]'::jsonb THEN RAISE EXCEPTION 'FAIL T6: level labels %', v_r -> 'competence'; END IF;
  IF v_r -> 'runs' -> 0 -> 'assessment' -> 'criteria' -> 0 ->> 'reason' IS NULL THEN RAISE EXCEPTION 'FAIL T6: reasons'; END IF;
  RAISE NOTICE 'PASS T5 window, T6 competence';

  -- T7 assignments ───────────────────────────────────────────────────────────
  IF sim.tb_assignment_save(NULL, jsonb_build_object('cohort_id', v_coh, 'title', 'Old', 'kind', 'scenario', 'scenario_id', v_scen,
                                                       'due_date', (CURRENT_DATE - 1)::TEXT)) ->> 'reason' IS DISTINCT FROM 'due_in_past' THEN
    RAISE EXCEPTION 'FAIL T7: past due'; END IF;
  IF sim.tb_assignment_save(NULL, jsonb_build_object('cohort_id', v_coh2, 'title', 'Other', 'kind', 'path', 'path_id', v_path)) ->> 'reason'
     IS DISTINCT FROM 'cohort_unknown' THEN RAISE EXCEPTION 'FAIL T7: other cohort'; END IF;
  v_r := sim.tb_assignment_save(NULL, jsonb_build_object('cohort_id', v_coh, 'title', 'Run the test scenario', 'kind', 'scenario',
                                                           'scenario_id', v_scen, 'pass_mark', 75, 'due_date', (CURRENT_DATE + 7)::TEXT));
  IF (v_r ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T7: save %', v_r; END IF;
  v_asg := (v_r ->> 'id')::UUID;
  IF sim.tb_assignment_get(v_asg::TEXT) -> 'learners' -> 0 ->> 'status' <> 'open' THEN RAISE EXCEPTION 'FAIL T7: open %', sim.tb_assignment_get(v_asg::TEXT); END IF;
  UPDATE sim.training_assignments SET created_at = NOW() - INTERVAL '2 hours' WHERE id = v_asg;
  INSERT INTO sim.simulation_runs (user_id, scenario_id, status, completed_at, total_score, max_possible_score, selected_role)
  VALUES (v_c, v_scen, 'completed', NOW() - INTERVAL '30 minutes', 80, 100, 'project_coordinator');
  IF sim.tb_assignment_get(v_asg::TEXT) -> 'learners' -> 0 ->> 'status' <> 'done' THEN RAISE EXCEPTION 'FAIL T7: done'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_c, 'role', 'authenticated')::TEXT, true);
  v_r := sim.tb_my_training(NULL);
  IF jsonb_array_length(v_r -> 'assignments') <> 1 OR v_r -> 'assignments' -> 0 ->> 'status' <> 'done' THEN RAISE EXCEPTION 'FAIL T7: learner view %', v_r; END IF;
  IF sim.tb_team_get(v_team) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T7: learner reads team'; END IF;
  RAISE NOTICE 'PASS T7 assignments';

  -- T8 certificates ──────────────────────────────────────────────────────────
  IF (sim.tb_certificate_check(v_c) ->> 'issued')::INTEGER <> 0 THEN RAISE EXCEPTION 'FAIL T8: path not done'; END IF;
  INSERT INTO sim.learning_path_progress (user_id, path_id, module_id, status, completed_at)
  VALUES (v_c, v_path, 'm1', 'completed', NOW()), (v_c, v_path, 'm2', 'completed', NOW());
  UPDATE sim.training_cohorts SET requires_confirmation = TRUE WHERE id = v_coh;
  v_r := sim.tb_certificate_check(v_c);
  IF (v_r ->> 'requested')::INTEGER <> 1 OR (v_r ->> 'issued')::INTEGER <> 0 THEN RAISE EXCEPTION 'FAIL T8: request %', v_r; END IF;
  IF (sim.tb_certificate_check(v_c) ->> 'requested')::INTEGER <> 0 THEN RAISE EXCEPTION 'FAIL T8: request twice'; END IF;
  v_req := (SELECT q.id FROM sim.certificate_requests q WHERE q.user_id = v_c AND q.template_code = 'zz_tb_cert');
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_b, 'role', 'authenticated')::TEXT, true);
  IF jsonb_array_length(sim.tb_team_get(v_team) -> 'requests') <> 1 THEN RAISE EXCEPTION 'FAIL T8: instructor sees request'; END IF;
  IF sim.tb_certificate_decide(v_req, TRUE, '  ') ->> 'reason' IS DISTINCT FROM 'comment_required' THEN RAISE EXCEPTION 'FAIL T8: comment'; END IF;
  v_r := sim.tb_certificate_decide(v_req, TRUE, 'Evidence reviewed in class.');
  IF (v_r ->> 'ok')::BOOLEAN IS NOT TRUE OR v_r ->> 'certificate_id' IS NULL THEN RAISE EXCEPTION 'FAIL T8: approve %', v_r; END IF;
  v_cert := (v_r ->> 'certificate_id')::UUID;
  IF sim.tb_certificate_decide(v_req, FALSE, 'again') ->> 'reason' IS DISTINCT FROM 'already_decided' THEN RAISE EXCEPTION 'FAIL T8: decided twice'; END IF;
  IF (sim.tb_certificate_check(v_c) ->> 'issued')::INTEGER <> 0 THEN RAISE EXCEPTION 'FAIL T8: issued twice'; END IF;
  RAISE NOTICE 'PASS T8 certificates';

  -- T9 revoke + verify ───────────────────────────────────────────────────────
  v_num := (SELECT c.certificate_number FROM sim.certificates c WHERE c.id = v_cert);
  PERFORM set_config('request.jwt.claims', '', true);
  v_r := sim.tb_verify_certificate(v_num);
  IF v_r -> 'certificate' ->> 'status' <> 'valid' OR v_r -> 'certificate' ->> 'learner_name' IS NULL THEN RAISE EXCEPTION 'FAIL T9: verify %', v_r; END IF;
  IF sim.tb_verify_certificate('SIM-NOPE-1') ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T9: unknown'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_d, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_certificate_revoke(v_cert, 'x') ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T9: outsider revokes'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_a, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_certificate_revoke(v_cert, '') ->> 'reason' IS DISTINCT FROM 'reason_required' THEN RAISE EXCEPTION 'FAIL T9: reason'; END IF;
  IF (sim.tb_certificate_revoke(v_cert, 'Issued in error.') ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T9: revoke'; END IF;
  IF sim.tb_verify_certificate(lower(v_num)) -> 'certificate' ->> 'status' <> 'revoked' THEN RAISE EXCEPTION 'FAIL T9: verify revoked'; END IF;
  RAISE NOTICE 'PASS T9 revoke and verify';

  -- T5b revoke seat: later runs not visible; seat free again ─────────────────
  IF (sim.tb_seat_revoke(v_seat) ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T5b: revoke seat'; END IF;
  INSERT INTO sim.simulation_runs (user_id, scenario_id, status, completed_at, total_score, max_possible_score)
  VALUES (v_c, v_scen, 'completed', NOW() + INTERVAL '1 minute', 99, 100);
  IF jsonb_array_length(sim.tb_learner_detail(v_seat, NULL) -> 'runs') <> 2 THEN RAISE EXCEPTION 'FAIL T5b: run after revoke visible'; END IF;
  IF (SELECT (e ->> 'seats_used')::INTEGER FROM jsonb_array_elements(sim.tb_my_teams() -> 'teams') e WHERE (e ->> 'id')::UUID = v_team) <> 1 THEN RAISE EXCEPTION 'FAIL T5b: seat not freed'; END IF;
  RAISE NOTICE 'PASS T5b seat revoke';

  -- T10 payments ─────────────────────────────────────────────────────────────
  UPDATE public.subscription_plans SET price = 0, is_active = FALSE WHERE plan_type = 'sim_team';
  IF sim.tb_price_quote('buy', 10, 'monthly', NULL) ->> 'reason' IS DISTINCT FROM 'price_not_set' THEN RAISE EXCEPTION 'FAIL T10: price not set'; END IF;
  UPDATE public.subscription_plans SET price = CASE billing_cycle WHEN 'yearly' THEN 200 ELSE 20 END, is_active = TRUE WHERE plan_type = 'sim_team';
  IF sim.tb_price_quote('buy', 2, 'monthly', NULL) ->> 'reason' IS DISTINCT FROM 'below_minimum' THEN RAISE EXCEPTION 'FAIL T10: minimum'; END IF;
  IF (sim.tb_price_quote('buy', 10, 'monthly', NULL) ->> 'amount')::NUMERIC <> 200 THEN RAISE EXCEPTION 'FAIL T10: quote'; END IF;
  INSERT INTO public.payment_transactions (reference, amount, currency, status, payment_provider, metadata)
  VALUES ('TB-TEST-1', 200, 'USD', 'paid', 'paynow', jsonb_build_object('product', 'sim_team', 'action', 'buy', 'seats', 10, 'billing_cycle', 'monthly',
                                                                     'team_name', 'Example Academy', 'initiated_by_auth_user_id', v_d));
  IF public.sim_team_apply_payment('TB-TEST-1', 150, 'PN-1') ->> 'reason' IS DISTINCT FROM 'amount_too_low' THEN RAISE EXCEPTION 'FAIL T10: low amount'; END IF;
  v_r := public.sim_team_apply_payment('TB-TEST-1', 200, 'PN-1');
  IF (v_r ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T10: buy %', v_r; END IF;
  v_team2 := (v_r ->> 'team_id')::UUID;
  IF (public.sim_team_apply_payment('TB-TEST-1', 200, 'PN-1') ->> 'already_applied')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T10: idempotent'; END IF;
  IF (SELECT t.owner_user_id FROM sim.team_subscriptions t WHERE t.id = v_team2) <> v_d THEN RAISE EXCEPTION 'FAIL T10: owner'; END IF;
  v_exp := (SELECT t.expires_at FROM sim.team_subscriptions t WHERE t.id = v_team2);
  INSERT INTO public.payment_transactions (reference, amount, currency, status, payment_provider, metadata)
  VALUES ('TB-TEST-2', 200, 'USD', 'paid', 'paynow', jsonb_build_object('product', 'sim_team', 'action', 'renew', 'team_id', v_team2, 'initiated_by_auth_user_id', v_a));
  IF public.sim_team_apply_payment('TB-TEST-2', 200, 'PN-2') ->> 'reason' IS DISTINCT FROM 'not_owner' THEN RAISE EXCEPTION 'FAIL T10: not owner'; END IF;
  UPDATE public.payment_transactions SET metadata = metadata || jsonb_build_object('initiated_by_auth_user_id', v_d) WHERE reference = 'TB-TEST-2';
  IF (public.sim_team_apply_payment('TB-TEST-2', 200, 'PN-2') ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T10: renew'; END IF;
  IF (SELECT t.expires_at FROM sim.team_subscriptions t WHERE t.id = v_team2) < v_exp + INTERVAL '27 days' THEN RAISE EXCEPTION 'FAIL T10: renew extends'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_d, 'role', 'authenticated')::TEXT, true);
  UPDATE sim.team_subscriptions SET expires_at = NOW() + INTERVAL '10 days' WHERE id = v_team2;
  v_r := sim.tb_price_quote('add_seats', 3, NULL, v_team2);
  IF (v_r ->> 'amount')::NUMERIC <> 20 THEN RAISE EXCEPTION 'FAIL T10: pro rata %', v_r; END IF;
  INSERT INTO public.payment_transactions (reference, amount, currency, status, payment_provider, metadata)
  VALUES ('TB-TEST-3', (v_r ->> 'amount')::NUMERIC, 'USD', 'paid', 'paynow', jsonb_build_object('product', 'sim_team', 'action', 'add_seats', 'seats', 3, 'team_id', v_team2, 'initiated_by_auth_user_id', v_d));
  IF (public.sim_team_apply_payment('TB-TEST-3', (v_r ->> 'amount')::NUMERIC, 'PN-3') ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T10: add seats'; END IF;
  IF (SELECT t.seat_limit FROM sim.team_subscriptions t WHERE t.id = v_team2) <> 13 THEN RAISE EXCEPTION 'FAIL T10: seat limit'; END IF;
  IF (SELECT COUNT(*) FROM sim.team_payments p WHERE p.team_id = v_team2) <> 3 THEN RAISE EXCEPTION 'FAIL T10: history'; END IF;
  RAISE NOTICE 'PASS T10 payments';

  -- T11 expiry ───────────────────────────────────────────────────────────────
  UPDATE sim.team_subscriptions SET expires_at = NOW() - INTERVAL '1 day' WHERE id = v_team;
  PERFORM sim.tb_run_expiry();
  IF (SELECT t.status FROM sim.team_subscriptions t WHERE t.id = v_team) <> 'grace' THEN RAISE EXCEPTION 'FAIL T11: grace'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_a, 'role', 'authenticated')::TEXT, true);
  IF sim.tb_invite(v_team, 'late@training.example', NULL, NULL) ->> 'reason' IS DISTINCT FROM 'team_not_active' THEN RAISE EXCEPTION 'FAIL T11: grace read-only'; END IF;
  UPDATE sim.team_subscriptions SET grace_until = NOW() - INTERVAL '1 minute' WHERE id = v_team;
  PERFORM sim.tb_run_expiry();
  IF (SELECT t.status FROM sim.team_subscriptions t WHERE t.id = v_team) <> 'ended'
     OR (SELECT t.history_until FROM sim.team_subscriptions t WHERE t.id = v_team) < NOW() + INTERVAL '11 months' THEN RAISE EXCEPTION 'FAIL T11: ended'; END IF;
  IF (sim.tb_team_get(v_team) ->> 'ok')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T11: history readable'; END IF;
  RAISE NOTICE 'PASS T11 expiry';

  -- T12 jobs ─────────────────────────────────────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM sim.training_certificate_pending p WHERE p.user_id = v_c) THEN RAISE EXCEPTION 'FAIL T12: run trigger queued nothing'; END IF;
  v_r := sim.run_training_certificate_checks('{}'::jsonb);
  IF (v_r ->> 'checked')::INTEGER < 1 OR jsonb_array_length(v_r -> 'errors') <> 0 THEN RAISE EXCEPTION 'FAIL T12: certificate job %', v_r; END IF;
  IF EXISTS (SELECT 1 FROM sim.training_certificate_pending p WHERE p.user_id = v_c) THEN RAISE EXCEPTION 'FAIL T12: queue not drained'; END IF;
  INSERT INTO sim.team_subscription_seats (team_subscription_id, invited_email, status, user_id, claimed_at)
  VALUES (v_team2, 'learner.two@training.example', 'claimed', v_c, NOW() - INTERVAL '1 hour') RETURNING id INTO v_seat;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_d, 'role', 'authenticated')::TEXT, true);
  v_coh := (sim.tb_cohort_save(v_team2, NULL, jsonb_build_object('name', 'Reminder cohort', 'seat_ids', jsonb_build_array(v_seat))) ->> 'id')::UUID;
  v_asg := (sim.tb_assignment_save(NULL, jsonb_build_object('cohort_id', v_coh, 'title', 'Due soon', 'kind', 'path', 'path_id', v_path,
                                                              'due_date', (CURRENT_DATE + 1)::TEXT)) ->> 'id')::UUID;
  DELETE FROM sim.learning_path_progress WHERE user_id = v_c AND path_id = v_path;
  v_r := sim.run_training_reminders('{}'::jsonb);
  IF (v_r ->> 'assignment_reminders')::INTEGER <> 1 OR jsonb_array_length(v_r -> 'errors') <> 0 THEN RAISE EXCEPTION 'FAIL T12: reminders %', v_r; END IF;
  IF (sim.run_training_reminders('{}'::jsonb) ->> 'assignment_reminders')::INTEGER <> 0 THEN RAISE EXCEPTION 'FAIL T12: reminded twice'; END IF;
  v_r := sim.run_training_digest('{}'::jsonb);
  IF jsonb_array_length(v_r -> 'errors') <> 0 THEN RAISE EXCEPTION 'FAIL T12: digest %', v_r; END IF;
  RAISE NOTICE 'PASS T12 jobs';

  RAISE NOTICE 'ALL v1373 TESTS PASSED';
END $$;

ROLLBACK;
