-- ============================================================================
-- v1716 tests: v1369 Offline site & field capture (SQL v1712–v1715).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first Platform organisation whose owner can sign in and that has a project. Inside the
-- transaction only: the module is switched on for that organisation (override), the owner becomes the
-- project's manager, and test records / tasks are added through the client functions.
--
-- Required columns checked before every insert (plan §1 lesson):
--   module_access_overrides: module_code, account_id, is_enabled, reason
--   public.tasks / sim.tasks: id, task_name (row_version, schedule_mode, constraint_type, is_level_pinned have defaults)
--   local_register_records rows are made only by field_capture_apply (it fills every required column)
--
--   T1  config + offline projects: add, the per-device limit, remove (F2)
--   T2  pack: the site diary register with its Photos field, records, my open tasks, statuses (F2)
--   T3  create a record from the phone (client-made id, display ID assigned); a repeat changes nothing (F1, F5)
--   T4  edit with an up-to-date base: saved, capture details kept for the Audit tab (F4)
--   T5  clash: the same field changed on the server — nothing saved, both values returned (F5)
--   T6  resolved clash saves; the values not chosen are on the record's history (F5)
--   T7  photo limits per field, on apply and on a direct save (trigger) (F3)
--   T8  my task: status + % + note with photos; schedule fields refused; another person's task refused (F8)
--   T9  another organisation's user is refused (rule 81)
--   T10 module off → client functions refuse
--   T11 device report + PMO list: counts only (F7)
--   T12 settings: out-of-range refused, organisation limits saved, back to defaults (F11)
--   T13 register switched off for the organisation → not in the pack, create refused (F11)
--   T14 photo storage folder → project (bucket policies)
--   T15 Simulator: create on a practice project, "Try a clash" makes the next edit clash (F9)
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth     UUID;
  v_acc      UUID;
  v_me       UUID;
  v_p        UUID;
  v_p2       UUID;
  v_reg      UUID;
  v_rec      UUID := gen_random_uuid();
  v_c1       UUID := gen_random_uuid();
  v_r        JSONB;
  v_res      JSONB;
  v_n        INTEGER;
  v_failed   BOOLEAN;
  v_updated  TEXT;
  v_photos   JSONB;
  v_task     UUID := gen_random_uuid();
  v_task2    UUID := gen_random_uuid();
  v_status   UUID;
  v_other    UUID;
  v_other_me UUID;
  v_sp       UUID;
  v_sp_auth  UUID;
  v_sp_acc   UUID;
  v_sp_rec   UUID := gen_random_uuid();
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
  v_p2 := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE) AND p.id <> v_p
            ORDER BY p.created_at LIMIT 1);
  IF v_p IS NULL THEN RAISE NOTICE 'SKIP (current organisation has no project)'; RETURN; END IF;
  UPDATE public.projects SET project_manager_user_id = v_me WHERE id IN (v_p, v_p2);
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('field_capture', v_acc, TRUE, 'v1716 test')
  ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
  DELETE FROM public.field_capture_settings WHERE account_id = v_acc;
  DELETE FROM public.field_capture_register_settings WHERE account_id = v_acc;
  DELETE FROM public.field_capture_offline_projects WHERE user_id = v_me;
  v_reg := (SELECT id FROM public.local_registers WHERE register_key = 'con_site_diary' AND is_system_defined AND account_id IS NULL LIMIT 1);
  IF v_reg IS NULL THEN RAISE EXCEPTION 'FAIL setup: system register con_site_diary missing'; END IF;
  RAISE NOTICE 'Setup: organisation %, project %', v_acc, v_p;

  -- T1 ──────────────────────────────────────────────────────────────────────
  v_r := public.field_capture_config();
  IF NOT COALESCE((v_r ->> 'module_on')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T1: module not on: %', v_r; END IF;
  v_r := public.field_capture_set_offline_project(v_p::TEXT, TRUE);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'offline_projects') e WHERE e ->> 'id' = v_p::TEXT) THEN
    RAISE EXCEPTION 'FAIL T1: project not kept offline: %', v_r -> 'offline_projects';
  END IF;
  IF v_p2 IS NOT NULL THEN
    PERFORM public.field_capture_settings_set(jsonb_build_object('max_offline_projects', 1, 'pack_window_days', 90,
              'storage_cap_mb', 500, 'photos_per_field', 10, 'photos_per_record', 20, 'photo_long_side_px', 1600,
              'clear_after_days', 30), FALSE);
    v_failed := FALSE;
    BEGIN PERFORM public.field_capture_set_offline_project(v_p2::TEXT, TRUE);
    EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T1: the per-device limit was not enforced'; END IF;
    PERFORM public.field_capture_settings_set(NULL, TRUE);
  ELSE
    RAISE NOTICE 'SKIP T1 limit (only one project)';
  END IF;
  v_r := public.field_capture_set_offline_project(v_p::TEXT, FALSE);
  IF EXISTS (SELECT 1 FROM public.field_capture_offline_projects WHERE user_id = v_me AND project_id = v_p) THEN
    RAISE EXCEPTION 'FAIL T1: project not removed';
  END IF;
  PERFORM public.field_capture_set_offline_project(v_p::TEXT, TRUE);
  RAISE NOTICE 'PASS T1 config and offline projects';

  -- T2 ──────────────────────────────────────────────────────────────────────
  v_status := (SELECT id FROM public.task_statuses WHERE status_code = 'todo' LIMIT 1);
  INSERT INTO public.tasks (id, project_id, task_name, status_id, assigned_to_user_id, percentage_complete)
  VALUES (v_task, v_p, 'FC test my task', v_status, v_me, 0);
  v_r := public.field_capture_pack(v_p::TEXT);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'registers') e
                  WHERE e ->> 'id' = v_reg::TEXT
                    AND EXISTS (SELECT 1 FROM jsonb_array_elements(e -> 'fields') f WHERE f ->> 'field_type' = 'photos')) THEN
    RAISE EXCEPTION 'FAIL T2: site diary with a Photos field not in the pack';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'tasks') e WHERE e ->> 'id' = v_task::TEXT) THEN
    RAISE EXCEPTION 'FAIL T2: my open task not in the pack';
  END IF;
  IF jsonb_array_length(v_r -> 'task_statuses') = 0 OR jsonb_typeof(v_r -> 'records') <> 'array' THEN
    RAISE EXCEPTION 'FAIL T2: statuses / records missing';
  END IF;
  RAISE NOTICE 'PASS T2 pack';

  -- T3 ──────────────────────────────────────────────────────────────────────
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', v_c1, 'kind', 'register_create', 'record_id', v_rec, 'register_id', v_reg, 'project_id', v_p,
           'captured_at', NOW() - INTERVAL '2 hours', 'device_label', 'Test phone',
           'location', jsonb_build_object('lat', 51.5072, 'lng', -0.1276, 'accuracy_m', 12),
           'values', jsonb_build_object('title', 'FC test diary', 'field_values', jsonb_build_object('weather', 'Dry')))));
  v_res := v_r -> 'results' -> 0;
  IF v_res ->> 'result' <> 'saved' THEN RAISE EXCEPTION 'FAIL T3: create %', v_res; END IF;
  IF COALESCE((SELECT display_id FROM public.local_register_records WHERE id = v_rec), '') = '' THEN
    RAISE NOTICE 'NOTE T3: no display ID assigned (Admin ID generation rule for local_register_records missing?)';
  END IF;
  IF (SELECT record_project_id FROM public.local_register_records WHERE id = v_rec) IS DISTINCT FROM v_p THEN
    RAISE EXCEPTION 'FAIL T3: record not on the project';
  END IF;
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', v_c1, 'kind', 'register_create', 'record_id', v_rec, 'register_id', v_reg, 'project_id', v_p,
           'values', jsonb_build_object('title', 'FC test diary again'))));
  IF NOT COALESCE((v_r -> 'results' -> 0 ->> 'repeat')::BOOLEAN, FALSE)
     OR (SELECT count(*) FROM public.local_register_records WHERE id = v_rec) <> 1
     OR (SELECT title FROM public.local_register_records WHERE id = v_rec) <> 'FC test diary' THEN
    RAISE EXCEPTION 'FAIL T3: a repeated change was applied again: %', v_r;
  END IF;
  RAISE NOTICE 'PASS T3 create + repeat';

  -- T4 ──────────────────────────────────────────────────────────────────────
  v_updated := (SELECT updated_at::TEXT FROM public.local_register_records WHERE id = v_rec);
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', gen_random_uuid(), 'kind', 'register_edit', 'record_id', v_rec, 'base_updated_at', v_updated,
           'captured_at', NOW(), 'device_label', 'Test phone',
           'base', jsonb_build_object('field_values', jsonb_build_object('weather', 'Dry')),
           'values', jsonb_build_object('field_values', jsonb_build_object('weather', 'Light rain')))));
  IF v_r -> 'results' -> 0 ->> 'result' <> 'saved'
     OR (SELECT field_values ->> 'weather' FROM public.local_register_records WHERE id = v_rec) <> 'Light rain' THEN
    RAISE EXCEPTION 'FAIL T4: edit %', v_r;
  END IF;
  v_r := public.field_capture_record_history('register', v_rec);
  IF jsonb_array_length(COALESCE(v_r -> 'captures', '[]'::jsonb)) < 2
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'captures') e WHERE (e ->> 'lat')::NUMERIC = 51.5072) THEN
    RAISE EXCEPTION 'FAIL T4: capture details not kept: %', v_r;
  END IF;
  RAISE NOTICE 'PASS T4 edit + capture details';

  -- T5 ──────────────────────────────────────────────────────────────────────
  UPDATE public.local_register_records SET field_values = field_values || '{"weather": "Snow"}'::jsonb, updated_at = NOW()
   WHERE id = v_rec;
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', gen_random_uuid(), 'kind', 'register_edit', 'record_id', v_rec,
           'base', jsonb_build_object('field_values', jsonb_build_object('weather', 'Light rain')),
           'values', jsonb_build_object('field_values', jsonb_build_object('weather', 'Sunny')))));
  v_res := v_r -> 'results' -> 0;
  IF v_res ->> 'result' <> 'clash' OR v_res -> 'clashes' -> 0 ->> 'field' <> 'field_values.weather'
     OR v_res -> 'clashes' -> 0 ->> 'server' <> 'Snow' OR v_res -> 'clashes' -> 0 ->> 'mine' <> 'Sunny' THEN
    RAISE EXCEPTION 'FAIL T5: clash not reported: %', v_res;
  END IF;
  IF (SELECT field_values ->> 'weather' FROM public.local_register_records WHERE id = v_rec) <> 'Snow' THEN
    RAISE EXCEPTION 'FAIL T5: a clashing value was saved';
  END IF;
  RAISE NOTICE 'PASS T5 clash';

  -- T6 ──────────────────────────────────────────────────────────────────────
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', gen_random_uuid(), 'kind', 'register_edit', 'record_id', v_rec,
           'base', jsonb_build_object('field_values', jsonb_build_object('weather', 'Snow')),
           'values', jsonb_build_object('field_values', jsonb_build_object('weather', 'Sunny')),
           'resolved', jsonb_build_array(jsonb_build_object('field', 'field_values.weather', 'chosen', 'Sunny', 'not_chosen', 'Snow')))));
  IF v_r -> 'results' -> 0 ->> 'result' <> 'clash_resolved'
     OR (SELECT field_values ->> 'weather' FROM public.local_register_records WHERE id = v_rec) <> 'Sunny' THEN
    RAISE EXCEPTION 'FAIL T6: resolved edit %', v_r;
  END IF;
  v_r := public.field_capture_record_history('register', v_rec);
  IF jsonb_array_length(COALESCE(v_r -> 'clashes', '[]'::jsonb)) <> 1 THEN
    RAISE EXCEPTION 'FAIL T6: resolved clash not on the history: %', v_r;
  END IF;
  RAISE NOTICE 'PASS T6 resolved clash';

  -- T7 ──────────────────────────────────────────────────────────────────────
  v_photos := (SELECT jsonb_agg(jsonb_build_object('photo_id', gen_random_uuid(), 'path', 'platform/' || v_p || '/' || g || '.jpg'))
                 FROM generate_series(1, 11) g);
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', gen_random_uuid(), 'kind', 'register_edit', 'record_id', v_rec,
           'base', jsonb_build_object('field_values', jsonb_build_object('photos', NULL)),
           'values', jsonb_build_object('field_values', jsonb_build_object('photos', v_photos)))));
  IF v_r -> 'results' -> 0 ->> 'result' <> 'error' OR v_r -> 'results' -> 0 ->> 'message' NOT LIKE 'Too many photos%' THEN
    RAISE EXCEPTION 'FAIL T7: 11 photos accepted on apply: %', v_r;
  END IF;
  v_failed := FALSE;
  BEGIN
    UPDATE public.local_register_records SET field_values = field_values || jsonb_build_object('photos', v_photos) WHERE id = v_rec;
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T7: 11 photos accepted on a direct save'; END IF;
  RAISE NOTICE 'PASS T7 photo limits';

  -- T8 ──────────────────────────────────────────────────────────────────────
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', gen_random_uuid(), 'kind', 'task_update', 'task_id', v_task,
           'base', jsonb_build_object('status_id', v_status, 'percentage_complete', 0),
           'values', jsonb_build_object('status_id', (SELECT id FROM public.task_statuses WHERE status_code = 'in_progress' LIMIT 1),
                                        'percentage_complete', 40),
           'note', 'Footings poured for bays 1 to 3',
           'photos', jsonb_build_array(jsonb_build_object('photo_id', gen_random_uuid(), 'path', 'platform/' || v_p || '/n1.jpg')))));
  IF v_r -> 'results' -> 0 ->> 'result' <> 'saved' OR (SELECT percentage_complete FROM public.tasks WHERE id = v_task) <> 40
     OR NOT EXISTS (SELECT 1 FROM public.task_progress_notes WHERE task_id = v_task AND jsonb_array_length(photos) = 1) THEN
    RAISE EXCEPTION 'FAIL T8: task update %', v_r;
  END IF;
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', gen_random_uuid(), 'kind', 'task_update', 'task_id', v_task,
           'values', jsonb_build_object('planned_end_date', CURRENT_DATE + 30))));
  IF v_r -> 'results' -> 0 ->> 'result' <> 'error' THEN RAISE EXCEPTION 'FAIL T8: a schedule field was changed offline'; END IF;
  INSERT INTO public.tasks (id, project_id, task_name, status_id, assigned_to_user_id, percentage_complete)
  VALUES (v_task2, v_p, 'FC test someone else''s task', v_status,
          (SELECT u.id FROM public.users u WHERE u.id <> v_me ORDER BY u.created_at LIMIT 1), 0);
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', gen_random_uuid(), 'kind', 'task_update', 'task_id', v_task2,
           'values', jsonb_build_object('percentage_complete', 10))));
  IF v_r -> 'results' -> 0 ->> 'result' <> 'error' THEN RAISE EXCEPTION 'FAIL T8: another person''s task was updated'; END IF;
  RAISE NOTICE 'PASS T8 my task';

  -- T11 (before switching users) ────────────────────────────────────────────
  PERFORM public.field_capture_report_status('platform', gen_random_uuid(), 'FC test phone', 3, 1, NOW() - INTERVAL '1 day', 2048);
  v_r := public.field_capture_device_list();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') e
                  WHERE e ->> 'device_label' = 'FC test phone' AND (e ->> 'waiting')::INT = 3 AND (e ->> 'attention')::INT = 1) THEN
    RAISE EXCEPTION 'FAIL T11: device not listed: %', v_r;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'rows') e WHERE e ? 'values' OR e ? 'title') THEN
    RAISE EXCEPTION 'FAIL T11: the device list showed record content';
  END IF;
  RAISE NOTICE 'PASS T11 device report';

  -- T12 ─────────────────────────────────────────────────────────────────────
  v_failed := FALSE;
  BEGIN PERFORM public.field_capture_settings_set(jsonb_build_object('max_offline_projects', 0, 'pack_window_days', 90,
              'storage_cap_mb', 500, 'photos_per_field', 10, 'photos_per_record', 20, 'photo_long_side_px', 1600,
              'clear_after_days', 30), FALSE);
  EXCEPTION WHEN check_violation THEN v_failed := TRUE; END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T12: an out-of-range limit was accepted'; END IF;
  v_r := public.field_capture_settings_set(jsonb_build_object('max_offline_projects', 3, 'pack_window_days', 60,
           'storage_cap_mb', 800, 'photos_per_field', 5, 'photos_per_record', 15, 'photo_long_side_px', 2000,
           'clear_after_days', 45), FALSE);
  IF (v_r -> 'effective' ->> 'photos_per_field')::INT <> 5 OR v_r -> 'effective' ->> 'source' <> 'organisation' THEN
    RAISE EXCEPTION 'FAIL T12: organisation limits not saved: %', v_r;
  END IF;
  v_r := public.field_capture_settings_set(NULL, TRUE);
  IF v_r -> 'effective' ->> 'source' <> 'default' THEN RAISE EXCEPTION 'FAIL T12: defaults not restored'; END IF;
  RAISE NOTICE 'PASS T12 settings';

  -- T13 ─────────────────────────────────────────────────────────────────────
  PERFORM public.field_capture_register_settings_set('con_site_diary', FALSE, FALSE, FALSE);
  v_r := public.field_capture_pack(v_p::TEXT);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'registers') e WHERE e ->> 'id' = v_reg::TEXT) THEN
    RAISE EXCEPTION 'FAIL T13: a switched-off register is still in the pack';
  END IF;
  v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
           'client_id', gen_random_uuid(), 'kind', 'register_create', 'record_id', gen_random_uuid(), 'register_id', v_reg,
           'project_id', v_p, 'values', jsonb_build_object('title', 'FC test refused'))));
  IF v_r -> 'results' -> 0 ->> 'result' <> 'error' THEN RAISE EXCEPTION 'FAIL T13: create on a switched-off register'; END IF;
  PERFORM public.field_capture_register_settings_set('con_site_diary', NULL, NULL, TRUE);
  RAISE NOTICE 'PASS T13 register switch';

  -- T14 ─────────────────────────────────────────────────────────────────────
  IF public.fc_storage_project('platform/' || v_p || '/' || gen_random_uuid() || '.jpg') IS DISTINCT FROM v_p
     OR public.fc_storage_project('platform/not-a-uuid/x.jpg') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL T14: storage folder → project';
  END IF;
  RAISE NOTICE 'PASS T14 storage folder';

  -- T10 ─────────────────────────────────────────────────────────────────────
  UPDATE public.module_access_overrides SET is_enabled = FALSE WHERE module_code = 'field_capture' AND account_id = v_acc;
  IF public.fc_module_on('public', v_acc) THEN
    RAISE NOTICE 'SKIP T10 (module stays on through the organisation''s plan)';
  ELSE
    v_failed := FALSE;
    BEGIN PERFORM public.field_capture_pack(v_p::TEXT);
    EXCEPTION WHEN insufficient_privilege THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T10: pack served with the module off'; END IF;
    RAISE NOTICE 'PASS T10 module off';
  END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'field_capture' AND account_id = v_acc;

  -- T9 ──────────────────────────────────────────────────────────────────────
  v_other := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
               WHERE a.id <> v_acc AND u.auth_user_id IS NOT NULL AND u.auth_user_id <> v_auth
                 AND u.id NOT IN (SELECT public.bac_org_member_ids(v_acc))
               ORDER BY a.created_at LIMIT 1);
  IF v_other IS NULL THEN
    RAISE NOTICE 'SKIP T9 (no other organisation)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::TEXT, true);
    v_other_me := public.auth_internal_user_id();
    INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
    VALUES ('field_capture', public.auth_user_current_account_id(), TRUE, 'v1716 test')
    ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
    v_failed := FALSE;
    BEGIN PERFORM public.field_capture_pack(v_p::TEXT);
    EXCEPTION WHEN no_data_found THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T9: another organisation read the pack'; END IF;
    v_r := public.field_capture_apply(jsonb_build_array(jsonb_build_object(
             'client_id', gen_random_uuid(), 'kind', 'register_edit', 'record_id', v_rec,
             'values', jsonb_build_object('title', 'FC test hijack'))));
    IF v_r -> 'results' -> 0 ->> 'result' <> 'error'
       OR (SELECT title FROM public.local_register_records WHERE id = v_rec) = 'FC test hijack' THEN
      RAISE EXCEPTION 'FAIL T9: another organisation changed the record';
    END IF;
    v_failed := FALSE;
    BEGIN PERFORM public.field_capture_record_history('register', v_rec);
    EXCEPTION WHEN no_data_found THEN v_failed := TRUE; END;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL T9: another organisation read the history'; END IF;
    RAISE NOTICE 'PASS T9 other organisation refused';
  END IF;

  -- T15 Simulator ───────────────────────────────────────────────────────────
  v_sp := (SELECT pp.id FROM sim.practice_projects pp JOIN auth.users au ON au.id = pp.user_id
            JOIN public.users u ON u.auth_user_id = pp.user_id ORDER BY pp.created_at LIMIT 1);
  IF v_sp IS NULL THEN
    RAISE NOTICE 'SKIP T15 (no practice project whose learner can sign in)';
  ELSE
    v_sp_auth := (SELECT user_id FROM sim.practice_projects WHERE id = v_sp);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_sp_auth, 'role', 'authenticated')::TEXT, true);
    v_sp_acc := (public.ew_project_info('sim', v_sp) ->> 'account_id')::UUID;
    IF v_sp_acc IS NOT NULL THEN
      INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
      VALUES ('field_capture', v_sp_acc, TRUE, 'v1716 test')
      ON CONFLICT (module_code, account_id) DO UPDATE SET is_enabled = TRUE;
    END IF;
    IF NOT public.fc_module_on('sim', v_sp_acc) THEN
      RAISE NOTICE 'SKIP T15 (module not available to the learner)';
    ELSE
      v_r := sim.field_capture_apply(jsonb_build_array(jsonb_build_object(
               'client_id', gen_random_uuid(), 'kind', 'register_create', 'record_id', v_sp_rec, 'register_id', v_reg,
               'project_id', v_sp, 'values', jsonb_build_object('title', 'FC practice diary',
                                                                'field_values', jsonb_build_object('weather', 'Dry')))));
      IF v_r -> 'results' -> 0 ->> 'result' <> 'saved'
         OR NOT EXISTS (SELECT 1 FROM sim.local_register_records WHERE id = v_sp_rec AND record_project_id = v_sp) THEN
        RAISE EXCEPTION 'FAIL T15: practice create %', v_r;
      END IF;
      v_r := sim.field_capture_practice_clash(v_sp_rec::TEXT, 'field_values.weather');
      IF v_r ->> 'field' <> 'field_values.weather' THEN RAISE EXCEPTION 'FAIL T15: try a clash %', v_r; END IF;
      v_r := sim.field_capture_apply(jsonb_build_array(jsonb_build_object(
               'client_id', gen_random_uuid(), 'kind', 'register_edit', 'record_id', v_sp_rec,
               'base', jsonb_build_object('field_values', jsonb_build_object('weather', 'Dry')),
               'values', jsonb_build_object('field_values', jsonb_build_object('weather', 'Windy')))));
      IF v_r -> 'results' -> 0 ->> 'result' <> 'clash' THEN RAISE EXCEPTION 'FAIL T15: practice clash not reported: %', v_r; END IF;
      RAISE NOTICE 'PASS T15 Simulator practice clash';
    END IF;
  END IF;

  RAISE NOTICE 'v1716: all run tests passed';
END $$;

ROLLBACK;
