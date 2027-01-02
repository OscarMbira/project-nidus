-- ============================================================================
-- v1767 tests: v1375 Tracker sync (SQL v1760–v1766).
-- Everything runs in one transaction that ROLLS BACK at the end: nothing is kept.
-- Uses the first Platform organisation whose owner can sign in and that has a project (the owner counts as PMO
-- admin). Inside the transaction only: the module is switched on / off for that organisation (override), its tracker
-- connections are removed, test tasks are added and the tracker's answers are played by calling the worker
-- functions directly (no Jira or Azure DevOps is contacted).
--
-- Required columns checked before every insert:
--   module_access_overrides: module_code, account_id, is_enabled, reason
--   tasks: task_name (row_version, schedule_mode, constraint_type, is_level_pinned have defaults)
--   tracker_targets: connection_id, kind, parent_id, external_id, name
--
--   T1  module off → module_off
--   T2  connections: Jira waits for sign-in; bad Azure DevOps address, bad provider, duplicate name refused
--   T3  link refused while the connection is not connected; unknown tracker project refused
--   T4  link: status map from the tracker's statuses (todo / doing / done → task statuses); webhook waiting
--   T5  send: leaf tasks only (milestone, summary task skipped); links wait to send
--   T6  send result ok → linked with item key, snapshot, log row; retry keeps waiting; failed marks failed
--   T7  apply In progress → status, 50 %, actual start; guard refuses a tracker-owned edit in Nidus;
--       a Nidus name change queues an update
--   T8  older update ignored; Done → 100 %, actual finish; tracker title change → differs, name not overwritten
--   T9  assignee email not on the project → unchanged, with a note
--   T10 item deleted in the tracker → task unlinked, values kept
--   T11 task removed in Nidus → link unlinked, "removed" comment queued
--   T12 Send again only for a failed send; unlink project
--   T13 another organisation: the project is not found (rule 81)
--   T14 Simulator practice tracker: linked at once, a sent task becomes a card, moving it to Done updates the task
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_auth     UUID;
  v_acc      UUID;
  v_p        UUID;
  v_r        JSONB;
  v_jira     UUID;
  v_t1       UUID := gen_random_uuid();
  v_t2       UUID := gen_random_uuid();
  v_t3       UUID := gen_random_uuid();
  v_mile     UUID := gen_random_uuid();
  v_parent   UUID := gen_random_uuid();
  v_child    UUID := gen_random_uuid();
  v_l1       UUID;
  v_l2       UUID;
  v_l3       UUID;
  v_task     public.tasks;
  v_ok       BOOLEAN;
  v_out_auth UUID;
  v_sim_auth UUID;
  v_sim_acc  UUID;
  v_pp       UUID;
  v_st       UUID;
  v_item     UUID;
BEGIN
  -- Setup ───────────────────────────────────────────────────────────────────
  v_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
              WHERE u.auth_user_id IS NOT NULL AND COALESCE(a.is_deleted, FALSE) = FALSE
                AND COALESCE(a.product_edition, 'platform') <> 'planner'
                AND EXISTS (SELECT 1 FROM public.projects p WHERE p.account_id = a.id AND NOT COALESCE(p.is_deleted, FALSE))
              ORDER BY a.created_at LIMIT 1);
  IF v_auth IS NULL THEN RAISE NOTICE 'SKIP all (no organisation owner with a project)'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_auth, 'role', 'authenticated')::TEXT, true);
  v_acc := public.auth_user_current_account_id();
  v_p := (SELECT p.id FROM public.projects p WHERE p.account_id = v_acc AND NOT COALESCE(p.is_deleted, FALSE) ORDER BY p.created_at LIMIT 1);
  IF v_p IS NULL THEN RAISE NOTICE 'SKIP all (current organisation has no project)'; RETURN; END IF;
  DELETE FROM public.tracker_connections WHERE scope_id = v_acc;
  DELETE FROM public.module_access_overrides WHERE module_code = 'tracker_sync' AND account_id = v_acc;

  -- T1 module off ──────────────────────────────────────────────────────────
  INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason)
  VALUES ('tracker_sync', v_acc, FALSE, 'v1767 test');
  IF public.ts_connections() ->> 'reason' IS DISTINCT FROM 'module_off' THEN RAISE EXCEPTION 'FAIL T1: expected module_off'; END IF;
  IF public.ts_project_overview(v_p) ->> 'reason' IS DISTINCT FROM 'module_off' THEN RAISE EXCEPTION 'FAIL T1: overview not module_off'; END IF;
  UPDATE public.module_access_overrides SET is_enabled = TRUE WHERE module_code = 'tracker_sync' AND account_id = v_acc;
  IF NOT COALESCE((public.ts_connections() ->> 'ok')::BOOLEAN, FALSE) THEN RAISE EXCEPTION 'FAIL T1: module on but %', public.ts_connections(); END IF;
  RAISE NOTICE 'PASS T1 module switch';

  -- T2 connections ─────────────────────────────────────────────────────────
  v_r := public.ts_connection_create('Delivery Jira (v1767)', 'jira_cloud', NULL);
  IF NOT (v_r ->> 'ok')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T2: create %', v_r; END IF;
  v_jira := (v_r ->> 'id')::UUID;
  IF (SELECT c.status FROM public.tracker_connections c WHERE c.id = v_jira) <> 'pending' THEN RAISE EXCEPTION 'FAIL T2: not pending'; END IF;
  IF public.ts_connection_create('Delivery Jira (v1767)', 'jira_cloud', NULL) ->> 'reason' IS DISTINCT FROM 'name_taken' THEN RAISE EXCEPTION 'FAIL T2: duplicate name'; END IF;
  IF public.ts_connection_create('Boards (v1767)', 'azure_devops', 'not an address') ->> 'reason' IS DISTINCT FROM 'site_url_invalid' THEN RAISE EXCEPTION 'FAIL T2: bad address'; END IF;
  IF public.ts_connection_create('Other (v1767)', 'other', NULL) ->> 'reason' IS DISTINCT FROM 'provider_invalid' THEN RAISE EXCEPTION 'FAIL T2: bad provider'; END IF;
  IF NOT COALESCE((public.ts_connection_create('Boards (v1767)', 'azure_devops', 'https://dev.azure.com/example-org') ->> 'ok')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'FAIL T2: Azure DevOps create';
  END IF;
  RAISE NOTICE 'PASS T2 connections';

  -- T3 link refused until connected ────────────────────────────────────────
  IF public.ts_link_project(v_p, v_jira, '10001', 'Task', NULL, TRUE) ->> 'reason' IS DISTINCT FROM 'connection_not_ready' THEN
    RAISE EXCEPTION 'FAIL T3: link on a pending connection';
  END IF;
  -- Play a finished sign-in and a read of the tracker's projects.
  UPDATE public.tracker_connections SET status = 'connected', site_id = 'site-v1767', site_name = 'example', site_url = 'https://example.atlassian.example'
   WHERE id = v_jira;
  INSERT INTO public.tracker_targets (connection_id, kind, parent_id, external_id, name, extra, status_group)
  VALUES (v_jira, 'project', '', '10001', 'Website rebuild', '{"key":"WEB"}'::jsonb, NULL),
         (v_jira, 'item_type', '10001', 'Task', 'Task', '{}'::jsonb, NULL),
         (v_jira, 'status', '10001', 's-todo', 'To Do', '{}'::jsonb, 'todo'),
         (v_jira, 'status', '10001', 's-doing', 'In Progress', '{}'::jsonb, 'doing'),
         (v_jira, 'status', '10001', 's-done', 'Done', '{}'::jsonb, 'done');
  IF public.ts_link_project(v_p, v_jira, '99999', 'Task', NULL, TRUE) ->> 'reason' IS DISTINCT FROM 'target_unknown' THEN
    RAISE EXCEPTION 'FAIL T3: unknown target';
  END IF;
  RAISE NOTICE 'PASS T3 link refusals';

  -- T4 link ────────────────────────────────────────────────────────────────
  v_r := public.ts_link_project(v_p, v_jira, '10001', 'Task', NULL, TRUE);
  IF NOT (v_r ->> 'ok')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T4: link %', v_r; END IF;
  IF (SELECT count(*) FROM public.tracker_status_map m WHERE m.project_id = v_p) <> 3 THEN RAISE EXCEPTION 'FAIL T4: status map rows'; END IF;
  IF (SELECT s.status_code FROM public.tracker_status_map m JOIN public.task_statuses s ON s.id = m.nidus_status_id
       WHERE m.project_id = v_p AND m.tracker_status_id = 's-doing') IS DISTINCT FROM 'in_progress' THEN
    RAISE EXCEPTION 'FAIL T4: doing not mapped to in_progress';
  END IF;
  IF (SELECT l.hook_state FROM public.tracker_project_links l WHERE l.project_id = v_p) <> 'waiting' THEN RAISE EXCEPTION 'FAIL T4: hook state'; END IF;
  v_r := public.ts_project_overview(v_p);
  IF (v_r #>> '{link,target_project_key}') IS DISTINCT FROM 'WEB' OR NOT (v_r ->> 'can_edit')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T4: overview %', v_r; END IF;
  RAISE NOTICE 'PASS T4 link';

  -- T5 send: leaf tasks only ───────────────────────────────────────────────
  INSERT INTO public.tasks (id, project_id, task_name, planned_start_date, planned_end_date, schedule_mode)
  VALUES (v_t1, v_p, 'Build sign-up page (v1767)', CURRENT_DATE, CURRENT_DATE + 5, 'manual'),
         (v_t2, v_p, 'Write release notes (v1767)', CURRENT_DATE + 2, CURRENT_DATE + 4, 'manual'),
         (v_t3, v_p, 'Set up test data (v1767)', CURRENT_DATE, CURRENT_DATE + 1, 'manual'),
         (v_parent, v_p, 'Launch (v1767)', CURRENT_DATE, CURRENT_DATE + 9, 'manual');
  INSERT INTO public.tasks (id, project_id, task_name, is_milestone, planned_start_date, planned_end_date, schedule_mode)
  VALUES (v_mile, v_p, 'Go live (v1767)', TRUE, CURRENT_DATE + 9, CURRENT_DATE + 9, 'manual');
  INSERT INTO public.tasks (id, project_id, parent_task_id, task_name, planned_start_date, planned_end_date, schedule_mode)
  VALUES (v_child, v_p, v_parent, 'Launch checklist (v1767)', CURRENT_DATE, CURRENT_DATE + 3, 'manual');
  v_r := public.ts_send_tasks(v_p, ARRAY[v_t1, v_t2, v_t3, v_mile, v_parent]);
  IF (v_r ->> 'sent')::INTEGER <> 3 OR jsonb_array_length(v_r -> 'skipped') <> 2 THEN RAISE EXCEPTION 'FAIL T5: send %', v_r; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'skipped') s WHERE s ->> 'reason' = 'milestone')
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r -> 'skipped') s WHERE s ->> 'reason' = 'has_subtasks') THEN
    RAISE EXCEPTION 'FAIL T5: skip reasons %', v_r;
  END IF;
  v_l1 := (SELECT l.id FROM public.tracker_item_links l WHERE l.record_id = v_t1 AND l.state = 'pending');
  v_l2 := (SELECT l.id FROM public.tracker_item_links l WHERE l.record_id = v_t2 AND l.state = 'pending');
  v_l3 := (SELECT l.id FROM public.tracker_item_links l WHERE l.record_id = v_t3 AND l.state = 'pending');
  IF v_l1 IS NULL OR (SELECT l.send_state FROM public.tracker_item_links l WHERE l.id = v_l1) <> 'waiting' THEN RAISE EXCEPTION 'FAIL T5: not waiting'; END IF;
  IF public.ts_send_tasks(v_p, ARRAY[v_t1]) #>> '{skipped,0,reason}' IS DISTINCT FROM 'already_linked' THEN RAISE EXCEPTION 'FAIL T5: sent twice'; END IF;
  RAISE NOTICE 'PASS T5 send leaf tasks';

  -- T6 send results ────────────────────────────────────────────────────────
  v_r := public.ts_w_send_result(v_l1, 'ok', 'I-1', 'WEB-1', 'https://example.atlassian.example/browse/WEB-1', NULL,
                                 public.ts_task_payload(v_t1));
  IF (SELECT l.state || '/' || l.item_key FROM public.tracker_item_links l WHERE l.id = v_l1) <> 'linked/WEB-1' THEN RAISE EXCEPTION 'FAIL T6: not linked'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tracker_sync_log g WHERE g.link_id = v_l1 AND g.direction = 'out' AND g.result = 'ok') THEN RAISE EXCEPTION 'FAIL T6: no log row'; END IF;
  PERFORM public.ts_w_send_result(v_l2, 'ok', 'I-2', 'WEB-2', NULL, NULL, public.ts_task_payload(v_t2));
  IF (public.ts_w_send_result(v_l3, 'retry', NULL, NULL, NULL, 'Tracker busy') ->> 'final')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T6: retry was final'; END IF;
  PERFORM public.ts_w_send_result(v_l3, 'failed', NULL, NULL, NULL, 'Field "Team" is required.');
  IF (SELECT l.send_state FROM public.tracker_item_links l WHERE l.id = v_l3) <> 'failed' THEN RAISE EXCEPTION 'FAIL T6: not failed'; END IF;
  RAISE NOTICE 'PASS T6 send results';

  -- T7 apply In progress; guard; Nidus edit queues an update ───────────────
  v_r := public.ts_w_apply_item(v_jira, jsonb_build_object('id', 'I-1', 'key', 'WEB-1', 'title', 'Build sign-up page (v1767)',
           'status_id', 's-doing', 'status_name', 'In Progress', 'status_group', 'doing', 'updated_at', (NOW() - INTERVAL '1 hour')::TEXT));
  v_task := (SELECT t FROM public.tasks t WHERE t.id = v_t1);
  IF v_task.percentage_complete <> 50 OR v_task.actual_start_date IS NULL
     OR (SELECT s.status_code FROM public.task_statuses s WHERE s.id = v_task.status_id) <> 'in_progress' THEN
    RAISE EXCEPTION 'FAIL T7: apply %', v_r;
  END IF;
  v_ok := FALSE;
  BEGIN
    UPDATE public.tasks SET percentage_complete = 80 WHERE id = v_t1;
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM LIKE 'TRACKER_MANAGED:%';
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T7: guard did not refuse'; END IF;
  UPDATE public.tasks SET task_name = 'Build sign-up and log-in pages (v1767)' WHERE id = v_t1;
  IF (SELECT l.pending_op || '/' || l.send_state FROM public.tracker_item_links l WHERE l.id = v_l1) <> 'update/waiting' THEN
    RAISE EXCEPTION 'FAIL T7: name change not queued';
  END IF;
  PERFORM public.ts_w_send_result(v_l1, 'ok', NULL, NULL, NULL, NULL, public.ts_task_payload(v_t1));
  RAISE NOTICE 'PASS T7 apply, guard, update queued';

  -- T8 older ignored; Done; differs ───────────────────────────────────────
  IF public.ts_w_apply_item(v_jira, jsonb_build_object('id', 'I-1', 'status_group', 'todo', 'status_id', 's-todo',
       'updated_at', (NOW() - INTERVAL '2 hours')::TEXT)) ->> 'result' IS DISTINCT FROM 'ignored' THEN
    RAISE EXCEPTION 'FAIL T8: older not ignored';
  END IF;
  v_r := public.ts_w_apply_item(v_jira, jsonb_build_object('id', 'I-1', 'title', 'Sign-up page', 'status_id', 's-done',
           'status_name', 'Done', 'status_group', 'done', 'updated_at', NOW()::TEXT));
  v_task := (SELECT t FROM public.tasks t WHERE t.id = v_t1);
  IF v_task.percentage_complete <> 100 OR v_task.actual_end_date IS NULL THEN RAISE EXCEPTION 'FAIL T8: done %', v_r; END IF;
  IF v_task.task_name <> 'Build sign-up and log-in pages (v1767)' THEN RAISE EXCEPTION 'FAIL T8: name overwritten'; END IF;
  IF (SELECT l.differs ->> 'name' FROM public.tracker_item_links l WHERE l.id = v_l1) IS DISTINCT FROM 'Sign-up page' THEN RAISE EXCEPTION 'FAIL T8: differs'; END IF;
  IF NOT (public.ts_task_state(v_t1) ->> 'linked')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T8: task state'; END IF;
  RAISE NOTICE 'PASS T8 older ignored, done, differs';

  -- T9 assignee not on the project ─────────────────────────────────────────
  PERFORM public.ts_w_apply_item(v_jira, jsonb_build_object('id', 'I-2', 'title', 'Write release notes (v1767)', 'status_id', 's-todo',
            'status_group', 'todo', 'assignee_email', 'not.a.member@company.example', 'assignee_name', 'Contract Tester',
            'updated_at', NOW()::TEXT));
  IF (SELECT l.note FROM public.tracker_item_links l WHERE l.id = v_l2) NOT LIKE 'Assignee not on project:%' THEN RAISE EXCEPTION 'FAIL T9: no note'; END IF;
  IF (SELECT t.assigned_to_user_id FROM public.tasks t WHERE t.id = v_t2) IS NOT NULL THEN RAISE EXCEPTION 'FAIL T9: assignee changed'; END IF;
  RAISE NOTICE 'PASS T9 assignee note';

  -- T10 item deleted in the tracker ────────────────────────────────────────
  PERFORM public.ts_w_apply_item(v_jira, jsonb_build_object('id', 'I-1', 'deleted', TRUE, 'updated_at', NOW()::TEXT));
  IF (SELECT l.state || '/' || l.unlinked_reason FROM public.tracker_item_links l WHERE l.id = v_l1) <> 'unlinked/item_deleted' THEN
    RAISE EXCEPTION 'FAIL T10: not unlinked';
  END IF;
  IF (SELECT t.percentage_complete FROM public.tasks t WHERE t.id = v_t1) <> 100 THEN RAISE EXCEPTION 'FAIL T10: values lost'; END IF;
  UPDATE public.tasks SET percentage_complete = 90 WHERE id = v_t1; -- editable again
  RAISE NOTICE 'PASS T10 deleted in tracker';

  -- T11 task removed in Nidus ──────────────────────────────────────────────
  UPDATE public.tasks SET is_deleted = TRUE WHERE id = v_t2;
  IF (SELECT l.state || '/' || l.pending_op FROM public.tracker_item_links l WHERE l.id = v_l2) <> 'unlinked/removed' THEN
    RAISE EXCEPTION 'FAIL T11: removal not queued';
  END IF;
  RAISE NOTICE 'PASS T11 removed in Nidus';

  -- T12 Send again; unlink project ─────────────────────────────────────────
  IF public.ts_send_again(v_t1) ->> 'ok' IS NOT DISTINCT FROM 'true' THEN RAISE EXCEPTION 'FAIL T12: send again on an unlinked task'; END IF;
  v_r := public.ts_send_again(v_t3);
  IF NOT (v_r ->> 'ok')::BOOLEAN OR (SELECT l.send_state FROM public.tracker_item_links l WHERE l.id = v_l3) <> 'waiting' THEN
    RAISE EXCEPTION 'FAIL T12: send again %', v_r;
  END IF;
  v_r := public.ts_unlink_project(v_p);
  IF NOT (v_r ->> 'ok')::BOOLEAN OR EXISTS (SELECT 1 FROM public.tracker_project_links l WHERE l.project_id = v_p) THEN
    RAISE EXCEPTION 'FAIL T12: unlink project %', v_r;
  END IF;
  RAISE NOTICE 'PASS T12 send again, unlink project';

  -- T13 another organisation ───────────────────────────────────────────────
  v_out_auth := (SELECT u.auth_user_id FROM public.accounts a JOIN public.users u ON u.id = a.owner_user_id
                  WHERE u.auth_user_id IS NOT NULL AND a.id <> v_acc AND COALESCE(a.is_deleted, FALSE) = FALSE
                    AND NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = v_p
                                      AND p.id IN (SELECT pm.project_id FROM public.project_memberships pm JOIN public.users u2 ON u2.id = pm.user_id
                                                    WHERE u2.auth_user_id = u.auth_user_id))
                  ORDER BY a.created_at LIMIT 1);
  IF v_out_auth IS NULL THEN
    RAISE NOTICE 'SKIP T13 (no second organisation)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_out_auth, 'role', 'authenticated')::TEXT, true);
    IF public.ts_project_overview(v_p) ->> 'reason' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'FAIL T13: other organisation sees the project'; END IF;
    IF public.ts_task_state(v_t3) ->> 'linked' = 'true' THEN RAISE EXCEPTION 'FAIL T13: other organisation sees the task'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(public.ts_connections() -> 'connections', '[]'::jsonb)) c WHERE (c ->> 'id')::UUID = v_jira) THEN
      RAISE EXCEPTION 'FAIL T13: other organisation sees the connection';
    END IF;
    RAISE NOTICE 'PASS T13 other organisation';
  END IF;

  -- T14 Simulator practice tracker ─────────────────────────────────────────
  v_pp := (SELECT pp.id FROM sim.practice_projects pp
            WHERE EXISTS (SELECT 1 FROM sim.tasks t WHERE t.practice_project_id = pp.id AND NOT COALESCE(t.is_deleted, FALSE)
                             AND NOT COALESCE(t.is_milestone, FALSE)
                             AND NOT EXISTS (SELECT 1 FROM sim.tasks c WHERE c.parent_task_id = t.id AND NOT COALESCE(c.is_deleted, FALSE)))
            ORDER BY pp.created_at LIMIT 1);
  v_sim_auth := (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = v_pp);
  IF v_pp IS NULL OR v_sim_auth IS NULL THEN
    RAISE NOTICE 'SKIP T14 (no practice project with a leaf task)';
  ELSE
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_sim_auth, 'role', 'authenticated')::TEXT, true);
    v_sim_acc := public.ts_scope_account('sim', v_sim_auth);
    IF v_sim_acc IS NOT NULL THEN
      DELETE FROM public.module_access_overrides WHERE module_code = 'tracker_sync' AND account_id = v_sim_acc;
      INSERT INTO public.module_access_overrides (module_code, account_id, is_enabled, reason) VALUES ('tracker_sync', v_sim_acc, TRUE, 'v1767 test');
    END IF;
    DELETE FROM sim.tracker_project_links WHERE project_id = v_pp;
    v_r := sim.ts_project_overview(v_pp);
    IF NOT COALESCE((v_r ->> 'ok')::BOOLEAN, FALSE) THEN RAISE NOTICE 'SKIP T14 (module not available to the learner: %)', v_r ->> 'reason';
    ELSE
      v_r := sim.ts_link_project(v_pp, (v_r #>> '{connections,0,id}')::UUID, 'practice', 'Task', NULL, TRUE);
      IF NOT (v_r ->> 'ok')::BOOLEAN THEN RAISE EXCEPTION 'FAIL T14: link %', v_r; END IF;
      v_st := (SELECT t.id FROM sim.tasks t WHERE t.practice_project_id = v_pp AND NOT COALESCE(t.is_deleted, FALSE)
                 AND NOT COALESCE(t.is_milestone, FALSE)
                 AND NOT EXISTS (SELECT 1 FROM sim.tasks c WHERE c.parent_task_id = t.id AND NOT COALESCE(c.is_deleted, FALSE))
                 AND NOT EXISTS (SELECT 1 FROM sim.tracker_item_links l WHERE l.record_id = t.id AND l.state <> 'unlinked')
               ORDER BY t.created_at LIMIT 1);
      IF v_st IS NULL THEN RAISE NOTICE 'SKIP T14 rest (every leaf task is already linked)';
      ELSE
        v_r := sim.ts_send_tasks(v_pp, ARRAY[v_st]);
        IF (v_r ->> 'sent')::INTEGER <> 1 THEN RAISE EXCEPTION 'FAIL T14: send %', v_r; END IF;
        v_item := (SELECT i.id FROM sim.tracker_practice_items i JOIN sim.tracker_item_links l ON l.item_id = i.id::TEXT
                    WHERE l.record_id = v_st AND l.state = 'linked');
        IF v_item IS NULL THEN RAISE EXCEPTION 'FAIL T14: no card'; END IF;
        v_r := sim.ts_practice_change(v_item, '{"column":"done"}'::jsonb);
        IF (SELECT t.percentage_complete FROM sim.tasks t WHERE t.id = v_st) <> 100 THEN RAISE EXCEPTION 'FAIL T14: task not done %', v_r; END IF;
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(sim.ts_practice_board(v_pp) -> 'items') i WHERE i ->> 'column' = 'done') THEN
          RAISE EXCEPTION 'FAIL T14: board';
        END IF;
        RAISE NOTICE 'PASS T14 Simulator practice tracker';
      END IF;
    END IF;
  END IF;

  PERFORM set_config('request.jwt.claims', '', true);
  RAISE NOTICE 'ALL v1767 TESTS PASSED';
END $$;

ROLLBACK;
