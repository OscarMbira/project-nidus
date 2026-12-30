-- ============================================================================
-- v1704 tests: v1367 Lessons to risks (SQL v1699–v1703).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first organisation whose owner can sign in and that has at least two projects. Inside the
-- transaction only: the module is switched on for that organisation (override), the target project's
-- description is set to known words, organisation settings are replaced, and test lessons / risks are added.
--
--   T1  organisation only: a lesson from another organisation is never suggested (L1, rule 81)
--   T2  the project's own lessons are not suggested
--   T3  challenge lessons are risks; success lessons are tips, never risks (L3)
--   T4  score order: more shared words ranks higher; reasons carry "similar_words"
--   T5  accept links the risk (source_lesson_id), records the decision, counts the use, leaves the list
--   T6  module off → client functions refuse; on → they work (D6)
--   T7  with embeddings, similarity raises the score and adds "similar_description" (L2)
--   T8  without embeddings, the keyword match still finds the lesson
--   T9  dismiss: reason required; "other" needs a note; dismissed leaves the list, listed with Show dismissed
--   T10 restore brings a dismissed lesson back
--   T11 a project member who is not a risk editor reads but cannot dismiss (L9)
--   T12 after-create prompt: shown once for a new project, then never again (L4)
--   T13 reuse page counts, suggest promoting, promote, settings set / inherit (L8, L11)
--   T14 Simulator: example library lessons suggested and accepted on a practice project (L10)
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth    UUID;
  v_acc     UUID;
  v_me      UUID;
  v_a       UUID;
  v_b       UUID;
  v_x       UUID;
  v_l1      UUID := gen_random_uuid();
  v_l2      UUID := gen_random_uuid();
  v_l3      UUID := gen_random_uuid();
  v_l4      UUID := gen_random_uuid();
  v_l6      UUID := gen_random_uuid();
  v_risk    UUID := gen_random_uuid();
  v_r       JSONB;
  v_n       INTEGER;
  v_p1      INTEGER;
  v_p6      INTEGER;
  v_s1      NUMERIC;
  v_s2      NUMERIC;
  v_failed  BOOLEAN;
  v_other   UUID;
  v_member  UUID;
  v_vec     TEXT := '[' || array_to_string(array_fill(0.05::FLOAT8, ARRAY[384]), ',') || ']';
  v_sp      UUID;
  v_sp_auth UUID;
  v_sp_acc  UUID;
  v_lib     UUID;
  v_prisk   UUID := gen_random_uuid();
BEGIN
  -- Setup ───────────────────────────────────────────────────────────────────
  v_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
              WHERE u.auth_user_id IS NOT NULL AND COALESCE(a.is_deleted, FALSE) = FALSE
                AND COALESCE(a.product_edition, 'platform') <> 'planner'
                AND (SELECT COUNT(*) FROM public.projects p WHERE p.account_id = a.id AND NOT COALESCE(p.is_deleted, FALSE)) >= 2
              ORDER BY a.created_at LIMIT 1);
  IF v_auth IS NULL THEN RAISE NOTICE 'SKIP T1–T13 (no organisation owner with two projects)'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_acc := public.auth_user_current_account_id();
  v_me := public.auth_internal_user_id();
  v_a := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE)
           ORDER BY p.created_at LIMIT 1);
  v_b := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE) AND p.id <> v_a
           ORDER BY p.created_at LIMIT 1);
  IF v_a IS NULL OR v_b IS NULL THEN RAISE NOTICE 'SKIP (current organisation has fewer than two projects)'; RETURN; END IF;

  UPDATE public.projects SET project_description = 'Zebrafence quokkaport courier wharfside delivery', project_manager_user_id = v_me
   WHERE id = v_a;
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('lessons_to_risks', v_acc, TRUE, 'v1704 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
  DELETE FROM public.lessons_to_risks_settings WHERE account_id = v_acc;
  INSERT INTO public.lessons_to_risks_settings (account_id, max_suggestions, min_score, promote_threshold, prompt_after_create)
  VALUES (v_acc, 50, 0, 3, TRUE);
  DELETE FROM public.lesson_suggestion_decisions WHERE project_id = v_a;
  DELETE FROM public.lessons_to_risks_prompts WHERE project_id = v_a;

  -- L1: strong challenge match on project B; L6: weaker match; L2: success (tip); L3: on project A itself.
  INSERT INTO public.lessons_learned (id, project_id, lesson_reference, lesson_title, lesson_date, situation_description, what_happened, lesson_learned, lesson_type, recommendations)
  VALUES
    (v_l1, v_b, 'LTRT-0001', 'LTR test courier late', CURRENT_DATE, 'Test only', 'Zebrafence quokkaport courier wharfside delivery arrived late', 'Test only', 'challenge', 'Agree dates in the contract'),
    (v_l6, v_b, 'LTRT-0006', 'LTR test weak match', CURRENT_DATE, 'Test only', 'Zebrafence quokkaport only', 'Test only', 'challenge', 'Test only'),
    (v_l2, v_b, 'LTRT-0002', 'LTR test success', CURRENT_DATE, 'Test only', 'Zebrafence quokkaport courier wharfside went well', 'Test only', 'success', 'Test only'),
    (v_l3, v_a, 'LTRT-0003', 'LTR test own lesson', CURRENT_DATE, 'Test only', 'Zebrafence quokkaport courier wharfside delivery', 'Test only', 'challenge', 'Test only');
  RAISE NOTICE 'Setup: project A %, project B %', v_a, v_b;

  v_r := public.lessons_to_risks_suggestions(v_a::TEXT, FALSE);

  -- T1 ──────────────────────────────────────────────────────────────────────
  v_x := (SELECT p.id FROM public.projects p WHERE p.account_id <> v_acc AND NOT COALESCE(p.is_deleted, FALSE) ORDER BY p.created_at LIMIT 1);
  IF v_x IS NULL THEN
    RAISE NOTICE 'SKIP T1 (no other organisation project)';
  ELSE
    INSERT INTO public.lessons_learned (id, project_id, lesson_reference, lesson_title, lesson_date, situation_description, what_happened, lesson_learned, lesson_type, recommendations)
    VALUES (v_l4, v_x, 'LTRT-0004', 'LTR test other organisation', CURRENT_DATE, 'Test only', 'Zebrafence quokkaport courier wharfside delivery', 'Test only', 'challenge', 'Test only');
    v_r := public.lessons_to_risks_suggestions(v_a::TEXT, FALSE);
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l4::TEXT)
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'tips') e WHERE e ->> 'lesson_id' = v_l4::TEXT) THEN
      RAISE EXCEPTION 'FAIL T1: another organisation''s lesson was suggested';
    END IF;
    RAISE NOTICE 'PASS T1 organisation only';
  END IF;

  -- T2 ──────────────────────────────────────────────────────────────────────
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l3::TEXT) THEN
    RAISE EXCEPTION 'FAIL T2: the project''s own lesson was suggested';
  END IF;
  RAISE NOTICE 'PASS T2 own lessons excluded';

  -- T3 ──────────────────────────────────────────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l1::TEXT) THEN
    RAISE EXCEPTION 'FAIL T3: the challenge lesson is missing from risks: %', v_r -> 'risks';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l2::TEXT)
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'tips') e WHERE e ->> 'lesson_id' = v_l2::TEXT) THEN
    RAISE EXCEPTION 'FAIL T3: the success lesson must be a tip only';
  END IF;
  RAISE NOTICE 'PASS T3 challenge → risk, success → tip';

  -- T4 / T8 ─────────────────────────────────────────────────────────────────
  v_p1 := (SELECT o FROM jsonb_array_elements(v_r -> 'risks') WITH ORDINALITY x(e, o) WHERE e ->> 'lesson_id' = v_l1::TEXT);
  v_p6 := (SELECT o FROM jsonb_array_elements(v_r -> 'risks') WITH ORDINALITY x(e, o) WHERE e ->> 'lesson_id' = v_l6::TEXT);
  IF v_p6 IS NULL OR v_p1 > v_p6 THEN RAISE EXCEPTION 'FAIL T4: the stronger match must rank first (L1 %, L6 %)', v_p1, v_p6; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e
                  WHERE e ->> 'lesson_id' = v_l1::TEXT AND (e -> 'reasons') ? 'similar_words') THEN
    RAISE EXCEPTION 'FAIL T4: reason similar_words missing';
  END IF;
  RAISE NOTICE 'PASS T4 score order and reasons';
  RAISE NOTICE 'PASS T8 keyword match without embeddings';

  -- T7 ──────────────────────────────────────────────────────────────────────
  v_s1 := (SELECT (e ->> 'score')::NUMERIC FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l6::TEXT);
  INSERT INTO public.search_index (account_id, project_id, entity_type, entity_id, title, embedding)
  VALUES (v_acc, v_a, 'projects', v_a, 'LTR test project', v_vec::extensions.vector),
         (v_acc, v_b, 'lessons', v_l6, 'LTR test weak match', v_vec::extensions.vector)
  ON CONFLICT (entity_type, entity_id) DO UPDATE SET embedding = EXCLUDED.embedding, is_deleted = FALSE;
  IF (SELECT COUNT(*) FROM public.search_index WHERE entity_id IN (v_a, v_l6) AND embedding IS NOT NULL AND NOT is_deleted) < 2 THEN
    RAISE NOTICE 'SKIP T7 (embedding could not be stored)';
  ELSE
    v_r := public.lessons_to_risks_suggestions(v_a::TEXT, FALSE);
    v_s2 := (SELECT (e ->> 'score')::NUMERIC FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l6::TEXT);
    IF v_s2 IS NULL OR v_s2 <= v_s1 THEN RAISE EXCEPTION 'FAIL T7: similarity must raise the score (% → %)', v_s1, v_s2; END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e
                    WHERE e ->> 'lesson_id' = v_l6::TEXT AND (e -> 'reasons') ? 'similar_description') THEN
      RAISE EXCEPTION 'FAIL T7: reason similar_description missing';
    END IF;
    RAISE NOTICE 'PASS T7 meaning search (% → %)', v_s1, v_s2;
  END IF;

  -- T5 ──────────────────────────────────────────────────────────────────────
  v_r := public.lessons_to_risks_lesson_prefill(v_a::TEXT, 'LTRT-0001');
  IF v_r IS NULL THEN RAISE EXCEPTION 'FAIL T5: prefill returned nothing'; END IF;
  INSERT INTO public.risks (id, project_id, risk_title, risk_description, probability, impact, status, identified_by_user_id)
  VALUES (v_risk, v_a, 'LTR test risk', 'Test only', 3, 3, 'assessed', v_me);
  PERFORM public.lessons_to_risks_accept(v_a::TEXT, 'LTRT-0001', v_risk);
  IF (SELECT source_lesson_id FROM public.risks WHERE id = v_risk) IS DISTINCT FROM v_l1 THEN
    RAISE EXCEPTION 'FAIL T5: risk not linked to the lesson';
  END IF;
  IF (SELECT decision FROM public.lesson_suggestion_decisions WHERE project_id = v_a AND lesson_id = v_l1) <> 'accepted' THEN
    RAISE EXCEPTION 'FAIL T5: decision not recorded';
  END IF;
  IF (SELECT times_referenced FROM public.lessons_learned WHERE id = v_l1) < 1 THEN
    RAISE EXCEPTION 'FAIL T5: times_referenced not counted';
  END IF;
  v_r := public.lessons_to_risks_suggestions(v_a::TEXT, FALSE);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l1::TEXT) THEN
    RAISE EXCEPTION 'FAIL T5: accepted lesson still suggested';
  END IF;
  IF (v_r ->> 'accepted_count')::INT < 1 THEN RAISE EXCEPTION 'FAIL T5: accepted_count'; END IF;
  IF (public.lessons_to_risks_lesson_usage('LTRT-0001') ->> 'used_on')::INT <> 1 THEN RAISE EXCEPTION 'FAIL T5: usage count'; END IF;
  IF public.lessons_to_risks_risk_source(v_risk) ->> 'lesson_ref' IS DISTINCT FROM 'LTRT-0001' THEN
    RAISE EXCEPTION 'FAIL T5: risk source';
  END IF;
  RAISE NOTICE 'PASS T5 accept links, records and counts';

  -- T9 ──────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.lessons_to_risks_dismiss(v_a::TEXT, 'LTRT-0006', NULL, NULL);
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T9: dismiss without a reason was allowed'; END IF;
  v_failed := FALSE;
  BEGIN PERFORM public.lessons_to_risks_dismiss(v_a::TEXT, 'LTRT-0006', 'other', '  ');
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T9: "other" without a note was allowed'; END IF;
  PERFORM public.lessons_to_risks_dismiss(v_a::TEXT, 'LTRT-0006', 'not_relevant', NULL);
  v_r := public.lessons_to_risks_suggestions(v_a::TEXT, TRUE);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l6::TEXT) THEN
    RAISE EXCEPTION 'FAIL T9: dismissed lesson still suggested';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'dismissed') e WHERE e ->> 'lesson_id' = v_l6::TEXT) THEN
    RAISE EXCEPTION 'FAIL T9: dismissed lesson missing from Show dismissed';
  END IF;
  RAISE NOTICE 'PASS T9 dismiss';

  -- T10 ─────────────────────────────────────────────────────────────────────
  PERFORM public.lessons_to_risks_restore(v_a::TEXT, 'LTRT-0006');
  v_r := public.lessons_to_risks_suggestions(v_a::TEXT, FALSE);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'risks') e WHERE e ->> 'lesson_id' = v_l6::TEXT) THEN
    RAISE EXCEPTION 'FAIL T10: restored lesson not suggested again';
  END IF;
  RAISE NOTICE 'PASS T10 restore';

  -- T6 ──────────────────────────────────────────────────────────────────────
  UPDATE public.module_access_overrides SET is_enabled = FALSE WHERE module_code = 'lessons_to_risks' AND account_id = v_acc;
  v_failed := FALSE;
  BEGIN PERFORM public.lessons_to_risks_suggestions(v_a::TEXT, FALSE);
  EXCEPTION WHEN insufficient_privilege THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T6: suggestions worked with the module off'; END IF;
  IF (public.lessons_to_risks_prompt(v_a::TEXT) ->> 'show')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T6: prompt shown with the module off'; END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'lessons_to_risks' AND account_id = v_acc;
  RAISE NOTICE 'PASS T6 module gate';

  -- T12 ─────────────────────────────────────────────────────────────────────
  UPDATE public.projects SET created_at = NOW() - INTERVAL '1 day' WHERE id = v_a;
  IF NOT (public.lessons_to_risks_prompt(v_a::TEXT) ->> 'show')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T12: prompt not shown for a new project'; END IF;
  IF (public.lessons_to_risks_prompt(v_a::TEXT) ->> 'show')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T12: prompt shown twice'; END IF;
  RAISE NOTICE 'PASS T12 prompt once';

  -- T13 ─────────────────────────────────────────────────────────────────────
  IF v_acc NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE NOTICE 'SKIP T13 (the organisation owner is not a PMO admin here)';
  ELSE
  PERFORM public.lessons_to_risks_settings_set(10, 0.2, 1, TRUE, FALSE);
  IF (SELECT promote_threshold FROM public.lessons_to_risks_settings WHERE account_id = v_acc) <> 1 THEN
    RAISE EXCEPTION 'FAIL T13: settings not saved';
  END IF;
  v_r := public.lessons_to_risks_reuse();
  IF (v_r ->> 'promote_threshold')::INT <> 1 THEN RAISE EXCEPTION 'FAIL T13: reuse threshold'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') e
                  WHERE e ->> 'lesson_id' = v_l1::TEXT AND (e ->> 'used_on')::INT = 1) THEN
    RAISE EXCEPTION 'FAIL T13: reuse row for the accepted lesson';
  END IF;
  PERFORM public.lessons_to_risks_promote('LTRT-0001', 'Applies to any project with an outside courier');
  IF NOT EXISTS (SELECT 1 FROM public.corporate_lessons_repository WHERE lesson_id = v_l1)
     OR NOT (SELECT is_corporate_lesson FROM public.lessons_learned WHERE id = v_l1) THEN
    RAISE EXCEPTION 'FAIL T13: promote';
  END IF;
  PERFORM public.lessons_to_risks_settings_set(10, 0.2, 1, TRUE, TRUE);
  IF EXISTS (SELECT 1 FROM public.lessons_to_risks_settings WHERE account_id = v_acc) THEN
    RAISE EXCEPTION 'FAIL T13: inherit must remove the organisation row';
  END IF;
  RAISE NOTICE 'PASS T13 reuse, promote, settings';
  INSERT INTO public.lessons_to_risks_settings (account_id, max_suggestions, min_score, promote_threshold, prompt_after_create)
  VALUES (v_acc, 50, 0, 3, TRUE);
  END IF;

  -- T11 ─────────────────────────────────────────────────────────────────────
  v_member := (SELECT u.auth_user_id FROM public.project_memberships pm JOIN public.users u ON u.id = pm.user_id
                 LEFT JOIN public.project_roles pr ON pr.id = pm.project_role_id
                WHERE pm.project_id = v_a AND u.auth_user_id IS NOT NULL AND u.auth_user_id <> v_auth
                  AND COALESCE(pr.role_name, '') NOT IN ('risk_manager', 'risk_owner', 'project_manager')
                ORDER BY pm.created_at LIMIT 1);
  IF v_member IS NULL THEN
    RAISE NOTICE 'SKIP T11 (no other project member)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_member, 'role', 'authenticated')::TEXT, true);
    IF public.ltr_can_act('public', v_a) OR NOT public.ew_can_read('public', v_a) THEN
      RAISE NOTICE 'SKIP T11 (the member is a risk editor or cannot read the project)';
    ELSE
      v_r := public.lessons_to_risks_suggestions(v_a::TEXT, FALSE);
      IF (v_r ->> 'can_act')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T11: can_act must be false'; END IF;
      v_failed := FALSE;
      BEGIN PERFORM public.lessons_to_risks_dismiss(v_a::TEXT, 'LTRT-0006', 'not_relevant', NULL);
      EXCEPTION WHEN insufficient_privilege THEN v_failed := TRUE; END;
      IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T11: a read-only member dismissed a lesson'; END IF;
      RAISE NOTICE 'PASS T11 read-only member';
    END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  END IF;

  -- T1 (tenant): another organisation's owner cannot read the suggestions ────
  v_other := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
               WHERE a.id <> v_acc AND u.auth_user_id IS NOT NULL AND u.auth_user_id <> v_auth
                 AND COALESCE(a.is_deleted, FALSE) = FALSE
               ORDER BY a.created_at LIMIT 1);
  IF v_other IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::TEXT, true);
    IF public.ew_can_read('public', v_a) THEN
      RAISE NOTICE 'SKIP T1 tenant (the second owner also belongs to this organisation)';
    ELSE
      v_failed := FALSE;
      BEGIN PERFORM public.lessons_to_risks_suggestions(v_a::TEXT, FALSE);
      EXCEPTION WHEN no_data_found OR insufficient_privilege THEN v_failed := TRUE; END;
      IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T1: another organisation read the suggestions'; END IF;
      IF public.lessons_to_risks_lesson_usage('LTRT-0001') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T1: lesson usage leaked'; END IF;
      IF public.lessons_to_risks_risk_source(v_risk) IS NOT NULL THEN RAISE EXCEPTION 'FAIL T1: risk source leaked'; END IF;
      RAISE NOTICE 'PASS T1 tenant isolation';
    END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  END IF;

  -- T14 ─────────────────────────────────────────────────────────────────────
  v_sp := (SELECT pp.id FROM sim.practice_projects pp JOIN public.users u ON u.id = pp.user_id
            WHERE u.auth_user_id IS NOT NULL ORDER BY pp.created_at LIMIT 1);
  IF v_sp IS NULL THEN
    v_sp := (SELECT pp.id FROM sim.practice_projects pp JOIN auth.users au ON au.id = pp.user_id ORDER BY pp.created_at LIMIT 1);
  END IF;
  IF v_sp IS NULL THEN
    RAISE NOTICE 'SKIP T14 (no practice project)';
  ELSE
    v_sp_auth := (public.ew_project_info('sim', v_sp) ->> 'owner_auth_id')::UUID;
    v_sp_acc := (public.ew_project_info('sim', v_sp) ->> 'account_id')::UUID;
    IF v_sp_auth IS NULL THEN
      RAISE NOTICE 'SKIP T14 (practice project owner cannot sign in)';
    ELSE
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_sp_auth, 'role', 'authenticated')::TEXT, true);
      IF v_sp_acc IS NOT NULL THEN
        INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
        VALUES ('lessons_to_risks', v_sp_acc, TRUE, 'v1704 test')
        ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
      END IF;
      DELETE FROM sim.lesson_suggestion_decisions WHERE practice_project_id = v_sp;
      BEGIN
        v_r := sim.lessons_to_risks_suggestions(v_sp::TEXT, FALSE);
      EXCEPTION WHEN insufficient_privilege THEN v_r := NULL;
      END;
      IF v_r IS NULL THEN
        RAISE NOTICE 'SKIP T14 (module not available to this learner)';
      ELSE
        IF (SELECT COUNT(*) FROM jsonb_array_elements(COALESCE(v_r -> 'risks', '[]') || COALESCE(v_r -> 'tips', '[]')) e
             WHERE e ->> 'source' = 'library') = 0 THEN
          RAISE EXCEPTION 'FAIL T14: no example library lessons suggested (run v1703)';
        END IF;
        IF COALESCE(v_r ->> 'learning_tip', '') = '' THEN RAISE EXCEPTION 'FAIL T14: learning tip missing'; END IF;
        v_lib := (SELECT (e ->> 'lesson_id')::UUID FROM jsonb_array_elements(v_r -> 'risks') e
                   WHERE e ->> 'source' = 'library' LIMIT 1);
        IF v_lib IS NOT NULL THEN
          INSERT INTO sim.practice_risks (id, practice_project_id, user_id, risk_title, risk_description)
          VALUES (v_prisk, v_sp, v_sp_auth, 'LTR test practice risk', 'Test only');
          PERFORM sim.lessons_to_risks_accept(v_sp::TEXT, (SELECT library_code FROM sim.lesson_library WHERE id = v_lib), v_prisk);
          IF (SELECT source_library_lesson_id FROM sim.practice_risks WHERE id = v_prisk) IS DISTINCT FROM v_lib THEN
            RAISE EXCEPTION 'FAIL T14: practice risk not linked to the library lesson';
          END IF;
          IF sim.lessons_to_risks_risk_source(v_prisk) ->> 'source' IS DISTINCT FROM 'library' THEN
            RAISE EXCEPTION 'FAIL T14: practice risk source';
          END IF;
        END IF;
        RAISE NOTICE 'PASS T14 Simulator library';
      END IF;
    END IF;
  END IF;

  RAISE NOTICE 'ALL LESSONS TO RISKS TESTS PASSED';
END $$;

ROLLBACK;
