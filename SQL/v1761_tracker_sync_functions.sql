-- =============================================================================
-- v1761 — v1375 Tracker sync — functions and task triggers (Platform / Planner public + Simulator sim)
-- PRD: projectprd/v1375_tracker_sync_PRD.md · Plan: projectplan/v1375_tracker_sync_plan.md
--
-- Part A  public.ts_* helpers taking p_schema ('public' | 'sim'): scope, module check, roles, settings, notices.
-- Part B  functions written once and created in both schemas from the same text (public.ts_* for Platform and
--         Planner, sim.ts_* for the Simulator). Placeholders: @S@ schema, @PT@ project table, @PC@ project column
--         of tasks, @MT@ project membership table, @MC@ its project column.
--           - page functions (project link, status map, send, unlink, task state, log)
--           - the apply path (T2 / T3): ts_w_apply_item — the only writer of tracker-owned task fields
--           - task triggers: guard (T3-1), queue a send on a name / planned date change (T4), removal (T3-4)
-- Part C  Platform / Planner only: connections (T6 / T7) with the tracker-connect Edge Function, worker entry
--         points (service role only): send, apply, backup check, hooks, token and connection problems.
-- Part D  Simulator only: the practice tracker (T9) — sending and applying happen at once, nothing outside.
--
-- Who may do what (T6, T10): connections — Account Owner or PMO Admin of the organisation (Planner: the account
-- owner); a project's link, status map, sending and unlinking — its project manager or a PMO admin (Planner: anyone
-- on the plan); task labels and the sync log — anyone on the project. Simulator: the learner owns their practice.
-- Every page function answers { ok: false, reason } instead of raising. The task guard raises (TRACKER_MANAGED).
-- Requires v1760, v1733 (dr_is_pm), v1725 (pe_fail), v1718 (ma_*), v1689 (module_available_for), v1592 / v1562 (bj_*).
-- Idempotent.
-- =============================================================================

-- ═════════════════════════════════════════════════════════════════════════════
-- Part A — helpers
-- ═════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.ts_fill(p_text TEXT, p_schema TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT replace(replace(replace(replace(replace(p_text,
           '@MC@', CASE WHEN p_schema = 'sim' THEN 'practice_project_id' ELSE 'project_id' END),
           '@MT@', CASE WHEN p_schema = 'sim' THEN 'sim.practice_project_memberships' ELSE 'public.project_memberships' END),
           '@PC@', CASE WHEN p_schema = 'sim' THEN 'practice_project_id' ELSE 'project_id' END),
           '@PT@', CASE WHEN p_schema = 'sim' THEN 'sim.practice_projects' ELSE 'public.projects' END),
           '@S@',  p_schema);
$$;

-- The organisation of a scope (sim: the learner's organisation, for the module check).
CREATE OR REPLACE FUNCTION public.ts_scope_account(p_schema TEXT, p_scope UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_scope IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN public.bj_user_account(public.bj_user_from_auth(p_scope))
              ELSE p_scope END;
$$;

-- Which app a scope uses: Simulator, Planner edition or Platform (T10).
CREATE OR REPLACE FUNCTION public.ts_app(p_schema TEXT, p_scope UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN 'simulator' ELSE public.ma_app('public', p_scope) END;
$$;

-- Module check for a scope and person (triggers and jobs pass the person who made the change, or NULL).
CREATE OR REPLACE FUNCTION public.ts_on(p_schema TEXT, p_scope UUID, p_auth UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT p_scope IS NOT NULL AND CASE
    WHEN p_schema = 'sim' THEN public.module_available_for('tracker_sync', 'simulator', COALESCE(p_auth, p_scope),
                                                           public.ts_scope_account('sim', p_scope))
    ELSE public.module_available_for('tracker_sync', public.ts_app('public', p_scope), p_auth, p_scope) END;
$$;

CREATE OR REPLACE FUNCTION public.ts_my_scope(p_schema TEXT)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN auth.uid()
              ELSE public.auth_user_current_account_id() END;
$$;

-- Account Owner or PMO Admin of an organisation (T6; v1609 integrations rule).
CREATE OR REPLACE FUNCTION public.ts_is_admin(p_account UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT p_account IS NOT NULL AND auth.uid() IS NOT NULL AND (
    p_account IN (SELECT public.auth_user_pmo_admin_account_ids())
    OR EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = p_account AND a.owner_user_id IS NOT NULL
                  AND a.owner_user_id = public.ma_me()));
$$;

CREATE OR REPLACE FUNCTION public.ts_can_manage(p_schema TEXT, p_scope UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_scope IS NULL OR auth.uid() IS NULL THEN FALSE
              WHEN p_schema = 'sim' THEN p_scope = auth.uid()
              ELSE public.ts_is_admin(p_scope) END;
$$;

-- Gate of the connections page: { ok, scope } or a failure.
CREATE OR REPLACE FUNCTION public.ts_gate(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_scope UUID;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  v_scope := public.ts_my_scope(p_schema);
  IF v_scope IS NULL THEN RETURN public.pe_fail('no_organisation'); END IF;
  IF NOT public.ts_on(p_schema, v_scope, auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
  IF NOT public.ts_can_manage(p_schema, v_scope) THEN RETURN public.pe_fail('not_allowed'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'scope', v_scope);
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_project_scope(p_schema TEXT, p_project UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = p_project)
              ELSE (SELECT p.account_id FROM public.projects p WHERE p.id = p_project) END;
$$;

CREATE OR REPLACE FUNCTION public.ts_can_see_project(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT p_project IS NOT NULL AND auth.uid() IS NOT NULL AND CASE
    WHEN p_schema = 'sim' THEN p_project IN (SELECT sim.auth_user_visible_practice_project_ids())
    ELSE p_project IN (SELECT public.auth_user_accessible_project_ids()) END;
$$;

-- Project link, status map, sending (T6, T10): the PM or a PMO admin; Planner: anyone on the plan;
-- Simulator: the learner who owns the practice project.
CREATE OR REPLACE FUNCTION public.ts_can_edit_project(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL OR auth.uid() IS NULL THEN FALSE
              WHEN p_schema = 'sim' THEN public.ts_project_scope('sim', p_project) = auth.uid()
              WHEN public.ts_app('public', public.ts_project_scope('public', p_project)) = 'planner'
                THEN p_project IN (SELECT public.auth_user_accessible_project_ids())
              ELSE public.dr_is_pm('public', p_project) END;
$$;

-- Gate of a project's Tracker sync page: { ok, scope, can_edit } or a failure.
CREATE OR REPLACE FUNCTION public.ts_project_gate(p_schema TEXT, p_project UUID, p_need_edit BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_scope UUID;
  v_edit  BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  IF p_project IS NULL OR NOT public.ts_can_see_project(p_schema, p_project) THEN RETURN public.pe_fail('not_found'); END IF;
  v_scope := public.ts_project_scope(p_schema, p_project);
  IF NOT public.ts_on(p_schema, v_scope, auth.uid()) THEN RETURN public.pe_fail('module_off'); END IF;
  v_edit := public.ts_can_edit_project(p_schema, p_project);
  IF p_need_edit AND NOT v_edit THEN RETURN public.pe_fail('not_allowed_project'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'scope', v_scope, 'can_edit', v_edit);
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_settings()
RETURNS public.tracker_settings
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT s FROM public.tracker_settings s ORDER BY s.created_at LIMIT 1;
$$;

-- Default Nidus task status for a tracker status group (T2): To Do / In Progress / Completed.
CREATE OR REPLACE FUNCTION public.ts_default_status(p_group TEXT)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT s.id FROM public.task_statuses s
   WHERE s.status_code = CASE p_group WHEN 'done' THEN 'completed' WHEN 'doing' THEN 'in_progress' ELSE 'todo' END
     AND COALESCE(s.is_deleted, FALSE) = FALSE
   ORDER BY s.status_order LIMIT 1;
$$;

-- People (public.users ids) who manage tracker connections of an organisation: owner and PMO / org admins.
CREATE OR REPLACE FUNCTION public.ts_manager_user_ids(p_account UUID)
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT a.owner_user_id FROM public.accounts a WHERE a.id = p_account AND a.owner_user_id IS NOT NULL
  UNION
  SELECT ur.user_id FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
   WHERE ur.is_active AND NOT COALESCE(ur.is_deleted, FALSE)
     AND r.role_name IN ('pmo_admin', 'org_admin', 'account_owner')
     AND ur.project_id IN (SELECT p.id FROM public.projects p WHERE p.account_id = p_account)
  UNION
  SELECT COALESCE(oi.accepted_by_user_id, oi.invited_user_id)
    FROM public.organisation_invitations oi JOIN public.roles r ON r.id = oi.role_id
   WHERE oi.organisation_id = p_account AND oi.invitation_status = 'accepted' AND NOT COALESCE(oi.is_deleted, FALSE)
     AND r.role_name IN ('pmo_admin', 'org_admin', 'account_owner')
     AND COALESCE(oi.accepted_by_user_id, oi.invited_user_id) IS NOT NULL;
$$;

-- The project manager (public.users id) of a project; the learner in the Simulator.
CREATE OR REPLACE FUNCTION public.ts_pm_user_id(p_schema TEXT, p_project UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN public.ma_user((SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = p_project))
              ELSE (SELECT p.project_manager_user_id FROM public.projects p WHERE p.id = p_project) END;
$$;

-- Where a notice opens.
CREATE OR REPLACE FUNCTION public.ts_page_path(p_schema TEXT, p_scope UUID, p_project UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE
    WHEN p_schema = 'sim' THEN '/simulator/practice-tracker-sync' || CASE WHEN p_project IS NOT NULL THEN '?projectId=' || p_project::TEXT ELSE '' END
    WHEN public.ts_app('public', p_scope) = 'planner' THEN
      CASE WHEN p_project IS NOT NULL THEN '/app/schedule/tracker-sync?projectId=' || p_project::TEXT ELSE '/app/settings/integrations/tracker-sync' END
    ELSE CASE WHEN p_project IS NOT NULL THEN '/pm/tracker-sync?projectId=' || p_project::TEXT
              ELSE '/platform/organisation/integrations/tracker-sync' END END;
$$;

-- In-app notice (and, for connection problems, one email per person per connection per day).
CREATE OR REPLACE FUNCTION public.ts_notify(p_schema TEXT, p_users UUID[], p_message_key TEXT, p_vars JSONB, p_url TEXT,
                                           p_email_key TEXT DEFAULT NULL, p_account UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_msg   public.background_job_messages;
  v_title TEXT;
  v_body  TEXT;
  v_user  RECORD;
  v_day   TEXT := to_char((NOW() AT TIME ZONE 'UTC')::DATE, 'YYYY-MM-DD');
BEGIN
  v_msg := (SELECT m FROM public.background_job_messages m WHERE m.message_key = p_message_key);
  IF v_msg.message_key IS NULL OR p_users IS NULL OR cardinality(p_users) = 0 THEN RETURN; END IF;
  v_title := public.bj_render(v_msg.title, p_vars);
  v_body := public.bj_render(v_msg.body, p_vars);
  INSERT INTO public.notifications (user_id, notification_type, notification_category, title, message,
                                    related_entity_type, delivery_method, action_url, action_label, notification_data)
  SELECT u.id, 'warning', 'tracker_sync', left(v_title, 200), v_body, 'tracker_sync', 'in_app', p_url, 'Open',
         jsonb_build_object('schema', p_schema, 'message_key', p_message_key, 'source', 'tracker_sync')
    FROM public.users u
   WHERE u.id = ANY (p_users) AND NOT COALESCE(u.is_deleted, FALSE);
  IF p_email_key IS NULL OR p_schema = 'sim' THEN RETURN; END IF;
  FOR v_user IN
    SELECT u.id, u.email FROM public.users u
     WHERE u.id = ANY (p_users) AND NOT COALESCE(u.is_deleted, FALSE) AND u.email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
  LOOP
    CONTINUE WHEN NOT public.bj_mark_once('tracker.notice', p_email_key || ':' || v_user.id::TEXT || ':' || v_day, p_account);
    PERFORM public.queue_email(v_user.email, v_title, NULL, v_body, p_email_key || ':' || v_user.id::TEXT || ':' || v_day, p_account, FALSE);
  END LOOP;
END;
$$;

-- Plain words for failure codes.
CREATE OR REPLACE FUNCTION public.ts_failure_text(p_code TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_code
    WHEN 'connection_paused' THEN 'The tracker connection is paused. It is sent when the connection is resumed.'
    WHEN 'connection_problem' THEN 'The tracker connection needs attention. It is sent when the connection works again.'
    WHEN 'too_many_tries' THEN 'The tracker did not accept this change after several tries.'
    WHEN 'item_deleted' THEN 'The item was deleted in the tracker, so the task was unlinked. Its last synced values are kept.'
    WHEN 'task_removed' THEN 'The task was removed from the plan, so it was unlinked.'
    WHEN 'project_unlinked' THEN 'The project was unlinked from the tracker.'
    WHEN 'unlinked_by_user' THEN 'Unlinked in Nidus.'
    WHEN 'connection_removed' THEN 'The tracker connection was removed.'
    ELSE NULL END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part B — both-schema functions
-- ═════════════════════════════════════════════════════════════════════════════
DO $do$
DECLARE
  s TEXT;
BEGIN
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP

    -- ── Sync log row ──────────────────────────────────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_log(p_link UUID, p_direction TEXT, p_changes JSONB, p_result TEXT, p_message TEXT)
      RETURNS VOID
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link @S@.tracker_item_links;
      BEGIN
        v_link := (SELECT l FROM @S@.tracker_item_links l WHERE l.id = p_link);
        IF v_link.id IS NULL THEN RETURN; END IF;
        INSERT INTO @S@.tracker_sync_log (scope_id, project_id, link_id, record_id, item_key, direction, changes, result, message)
        VALUES (v_link.scope_id, v_link.project_id, v_link.id, v_link.record_id, v_link.item_key, p_direction,
                COALESCE(p_changes, '{}'::jsonb), p_result, left(p_message, 500));
      END;
      $b$;$t$, s);

    -- ── A task that can be sent: not a milestone, no sub-tasks (T2) ───────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_leaf_reason(p_task UUID)
      RETURNS TEXT
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
        SELECT CASE
          WHEN t.id IS NULL OR COALESCE(t.is_deleted, FALSE) THEN 'task_missing'
          WHEN COALESCE(t.is_milestone, FALSE) THEN 'milestone'
          WHEN EXISTS (SELECT 1 FROM @S@.tasks c WHERE c.parent_task_id = t.id AND NOT COALESCE(c.is_deleted, FALSE)) THEN 'has_subtasks'
          ELSE NULL END
          FROM (SELECT p_task AS id) k LEFT JOIN @S@.tasks t ON t.id = k.id;
      $b$;$t$, s);

    -- ── What Nidus sends for a task: name, description (create only), planned dates (T2) ──
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_task_payload(p_task UUID)
      RETURNS JSONB
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
        SELECT jsonb_build_object('name', t.task_name, 'description', t.task_description,
                                  'start', to_char(t.planned_start_date, 'YYYY-MM-DD'), 'finish', to_char(t.planned_end_date, 'YYYY-MM-DD'),
                                  'code', t.task_code)
          FROM @S@.tasks t WHERE t.id = p_task;
      $b$;$t$, s);

    -- ── Queue a send (T4): merged while one is waiting; the worker reads the task when it runs ──
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_queue_send(p_link UUID, p_op TEXT)
      RETURNS VOID
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link @S@.tracker_item_links;
        v_conn @S@.tracker_connections;
      BEGIN
        v_link := (SELECT l FROM @S@.tracker_item_links l WHERE l.id = p_link FOR UPDATE);
        IF v_link.id IS NULL THEN RETURN; END IF;
        UPDATE @S@.tracker_item_links
           SET pending_op = CASE WHEN p_op = 'removed' THEN 'removed'
                                 WHEN pending_op = 'create' OR item_id IS NULL THEN 'create'
                                 ELSE p_op END,
               updated_at = NOW()
         WHERE id = p_link;
        IF v_link.send_state = 'waiting' THEN RETURN; END IF;
        UPDATE @S@.tracker_item_links SET send_state = 'waiting', send_tries = 0, send_error = NULL WHERE id = p_link;
        v_conn := (SELECT c FROM @S@.tracker_connections c WHERE c.id = v_link.connection_id);
        IF v_conn.provider = 'practice' THEN
          PERFORM sim.ts_practice_deliver(p_link);
        ELSIF v_conn.status = 'connected' THEN
          PERFORM public.enqueue_background_job('tracker.send', jsonb_build_object('schema', '@S@', 'link_id', p_link),
                                                NOW() + INTERVAL '15 seconds',
                                                'ts-send:' || p_link::TEXT || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::BIGINT::TEXT,
                                                public.ts_scope_account('@S@', v_link.scope_id));
        END IF;
        -- Paused or problem connections: the link stays waiting and is queued again when the connection works.
      END;
      $b$;$t$, s);

    -- ── Outcome of a send (worker, or the practice tracker at once) ───────────
    -- p_outcome: ok · retry (try again later) · failed (refused, stop) · gone (item deleted in the tracker).
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_w_send_result(p_link UUID, p_outcome TEXT, p_item_id TEXT DEFAULT NULL,
                                                     p_item_key TEXT DEFAULT NULL, p_item_url TEXT DEFAULT NULL,
                                                     p_message TEXT DEFAULT NULL, p_sent JSONB DEFAULT NULL)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link  @S@.tracker_item_links;
        v_op    TEXT;
        v_now   JSONB;
        v_task  TEXT;
        v_max   INTEGER := (public.ts_settings()).max_tries;
      BEGIN
        v_link := (SELECT l FROM @S@.tracker_item_links l WHERE l.id = p_link FOR UPDATE);
        IF v_link.id IS NULL THEN RETURN jsonb_build_object('final', TRUE, 'skip', 'not_found'); END IF;
        v_op := COALESCE(v_link.pending_op, 'update');
        v_task := COALESCE((SELECT t.task_name FROM @S@.tasks t WHERE t.id = v_link.record_id), 'A task');

        IF p_outcome = 'ok' THEN
          UPDATE @S@.tracker_item_links
             SET state = CASE WHEN v_op = 'removed' THEN 'unlinked' ELSE 'linked' END,
                 item_id = COALESCE(NULLIF(p_item_id, ''), item_id),
                 item_key = COALESCE(NULLIF(p_item_key, ''), item_key),
                 item_url = COALESCE(NULLIF(p_item_url, ''), item_url),
                 sent_snapshot = CASE WHEN v_op = 'removed' THEN sent_snapshot ELSE COALESCE(p_sent, sent_snapshot) END,
                 differs = CASE WHEN v_op = 'removed' THEN differs ELSE '{}'::jsonb END,
                 pending_op = NULL, send_state = 'idle', send_tries = 0, send_error = NULL, updated_at = NOW()
           WHERE id = p_link;
          PERFORM @S@.ts_log(p_link, 'out',
                             CASE WHEN v_op = 'removed' THEN jsonb_build_object('comment', 'Removed from the project plan in Nidus')
                                  ELSE COALESCE(p_sent, '{}'::jsonb) - 'description' - 'code' END,
                             'ok', CASE v_op WHEN 'create' THEN 'Created in the tracker' WHEN 'removed' THEN 'Comment added in the tracker'
                                             ELSE 'Updated in the tracker' END);
          -- An edit made while this send was on its way goes next (T4).
          IF v_op <> 'removed' THEN
            v_now := @S@.ts_task_payload(v_link.record_id);
            IF v_now IS NOT NULL AND p_sent IS NOT NULL
               AND ((v_now ->> 'name') IS DISTINCT FROM (p_sent ->> 'name') OR (v_now ->> 'start') IS DISTINCT FROM (p_sent ->> 'start')
                    OR (v_now ->> 'finish') IS DISTINCT FROM (p_sent ->> 'finish')) THEN
              PERFORM @S@.ts_queue_send(p_link, 'update');
            END IF;
          END IF;
          RETURN jsonb_build_object('final', TRUE, 'status', 'ok');
        END IF;

        IF p_outcome = 'gone' THEN
          UPDATE @S@.tracker_item_links
             SET state = 'unlinked', unlinked_at = NOW(), unlinked_reason = 'item_deleted', pending_op = NULL,
                 send_state = 'idle', send_error = NULL, updated_at = NOW()
           WHERE id = p_link;
          PERFORM @S@.ts_log(p_link, 'in', '{}'::jsonb, 'ok', public.ts_failure_text('item_deleted'));
          PERFORM public.ts_notify('@S@', ARRAY[public.ts_pm_user_id('@S@', v_link.project_id)], 'tracker_item_deleted',
                                   jsonb_build_object('item', COALESCE(v_link.item_key, 'An item'), 'task', v_task),
                                   public.ts_page_path('@S@', v_link.scope_id, v_link.project_id));
          RETURN jsonb_build_object('final', TRUE, 'status', 'unlinked');
        END IF;

        IF p_outcome = 'retry' AND v_link.send_tries + 1 < v_max THEN
          UPDATE @S@.tracker_item_links SET send_tries = send_tries + 1, send_error = left(p_message, 500), updated_at = NOW() WHERE id = p_link;
          RETURN jsonb_build_object('final', FALSE, 'status', 'retry');
        END IF;

        UPDATE @S@.tracker_item_links
           SET send_state = 'failed', send_tries = send_tries + 1,
               send_error = left(COALESCE(CASE WHEN p_outcome = 'retry' THEN public.ts_failure_text('too_many_tries') || ' ' END, '')
                                 || COALESCE(p_message, ''), 500),
               updated_at = NOW()
         WHERE id = p_link;
        PERFORM @S@.ts_log(p_link, 'out', '{}'::jsonb, 'failed', COALESCE(p_message, public.ts_failure_text('too_many_tries')));
        PERFORM public.ts_notify('@S@', ARRAY[public.ts_pm_user_id('@S@', v_link.project_id)], 'tracker_send_failed',
                                 jsonb_build_object('task', v_task, 'reason', COALESCE(p_message, public.ts_failure_text('too_many_tries'))),
                                 public.ts_page_path('@S@', v_link.scope_id, v_link.project_id));
        RETURN jsonb_build_object('final', TRUE, 'status', 'failed');
      END;
      $b$;$t$, s);

    -- ── Apply one tracker item to its linked task (T2, T3) ────────────────────
    -- p_item: { id, key, url, title, start, due, status_id, status_name, status_group (todo|doing|done),
    --           assignee_email, assignee_name, updated_at, deleted, work_done, work_left }
    -- start / due are only compared when the key is present (a tracker without that field leaves it out).
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_w_apply_item(p_connection UUID, p_item JSONB)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link     @S@.tracker_item_links;
        v_plink    @S@.tracker_project_links;
        v_task     @S@.tasks;
        v_upd      TIMESTAMPTZ;
        v_group    TEXT;
        v_status   UUID;
        v_pct      NUMERIC;
        v_done     NUMERIC;
        v_left     NUMERIC;
        v_start    DATE;
        v_end      DATE;
        v_assignee UUID;
        v_note     TEXT;
        v_email    TEXT;
        v_name     TEXT;
        v_n        INTEGER;
        v_changes  JSONB := '{}'::jsonb;
        v_differs  JSONB := '{}'::jsonb;
        v_sent     JSONB;
      BEGIN
        v_link := (SELECT l FROM @S@.tracker_item_links l
                    WHERE l.connection_id = p_connection AND l.item_id = (p_item ->> 'id') AND l.state = 'linked' FOR UPDATE);
        IF v_link.id IS NULL THEN RETURN jsonb_build_object('result', 'not_linked'); END IF;
        v_task := (SELECT t FROM @S@.tasks t WHERE t.id = v_link.record_id);
        IF v_task.id IS NULL OR COALESCE(v_task.is_deleted, FALSE) THEN
          UPDATE @S@.tracker_item_links SET state = 'unlinked', unlinked_at = NOW(), unlinked_reason = 'task_removed', updated_at = NOW()
           WHERE id = v_link.id;
          RETURN jsonb_build_object('result', 'task_missing');
        END IF;

        -- T3-3: deleted in the tracker → unlink, keep the values, tell the PM.
        IF COALESCE((p_item ->> 'deleted')::BOOLEAN, FALSE) THEN
          PERFORM @S@.ts_w_send_result(v_link.id, 'gone');
          RETURN jsonb_build_object('result', 'unlinked');
        END IF;

        -- T3-5: older than the last update applied → ignored.
        v_upd := COALESCE(NULLIF(p_item ->> 'updated_at', '')::TIMESTAMPTZ, NOW());
        IF v_link.last_item_updated_at IS NOT NULL AND v_upd <= v_link.last_item_updated_at THEN
          RETURN jsonb_build_object('result', 'ignored');
        END IF;

        v_plink := (SELECT p FROM @S@.tracker_project_links p WHERE p.project_id = v_link.project_id);
        v_group := CASE WHEN p_item ->> 'status_group' IN ('todo', 'doing', 'done') THEN p_item ->> 'status_group' ELSE 'todo' END;

        -- Status through the project's map; a status not seen before gets the default for its group and is added
        -- to the map so the PM can change it.
        v_status := (SELECT m.nidus_status_id FROM @S@.tracker_status_map m
                      WHERE m.project_id = v_link.project_id AND m.tracker_status_id = COALESCE(p_item ->> 'status_id', v_group));
        IF v_status IS NULL THEN
          v_status := public.ts_default_status(v_group);
          IF v_plink.project_id IS NOT NULL AND v_status IS NOT NULL THEN
            INSERT INTO @S@.tracker_status_map (project_id, tracker_status_id, tracker_status_name, status_group, nidus_status_id)
            VALUES (v_link.project_id, COALESCE(p_item ->> 'status_id', v_group), left(COALESCE(p_item ->> 'status_name', v_group), 120),
                    v_group, v_status)
            ON CONFLICT (project_id, tracker_status_id) DO NOTHING;
          END IF;
        END IF;

        -- % complete: real work when the tracker has it (Azure DevOps), else 0 / 50 / 100 by group.
        v_done := NULLIF(p_item ->> 'work_done', '')::NUMERIC;
        v_left := NULLIF(p_item ->> 'work_left', '')::NUMERIC;
        IF COALESCE(v_done, 0) + COALESCE(v_left, 0) > 0 THEN
          v_pct := LEAST(100, GREATEST(0, round(100 * COALESCE(v_done, 0) / (COALESCE(v_done, 0) + COALESCE(v_left, 0)))));
          IF v_group = 'done' THEN v_pct := 100; END IF;
        ELSE
          v_pct := CASE v_group WHEN 'todo' THEN 0 WHEN 'done' THEN 100
                                ELSE CASE WHEN COALESCE(v_plink.half_step_on, TRUE) THEN 50 ELSE v_task.percentage_complete END END;
        END IF;

        -- Actual dates: first move out of To Do starts it; Done finishes it; reopening clears the finish.
        v_start := v_task.actual_start_date;
        IF v_group <> 'todo' AND v_start IS NULL THEN v_start := v_upd::DATE; END IF;
        v_end := CASE WHEN v_group = 'done' THEN COALESCE(v_task.actual_end_date, v_upd::DATE) ELSE NULL END;
        IF v_end IS NOT NULL AND v_start IS NOT NULL AND v_end < v_start THEN v_start := v_end; END IF;

        -- Assignee: a project member with that email; Jira may hide the email, then an exact name held by exactly
        -- one member (plan decision 2). No match: unchanged, with a note.
        v_assignee := v_task.assigned_to_user_id;
        v_email := lower(NULLIF(btrim(COALESCE(p_item ->> 'assignee_email', '')), ''));
        v_name := NULLIF(btrim(COALESCE(p_item ->> 'assignee_name', '')), '');
        IF v_email IS NOT NULL THEN
          v_assignee := COALESCE((SELECT u.id FROM @MT@ m JOIN public.users u ON u.id = m.user_id
                                   WHERE m.@MC@ = v_link.project_id AND m.is_active AND lower(u.email) = v_email LIMIT 1), v_task.assigned_to_user_id);
          IF v_assignee IS NOT DISTINCT FROM v_task.assigned_to_user_id
             AND NOT EXISTS (SELECT 1 FROM @MT@ m JOIN public.users u ON u.id = m.user_id
                              WHERE m.@MC@ = v_link.project_id AND m.is_active AND lower(u.email) = v_email) THEN
            v_note := 'Assignee not on project: ' || COALESCE(v_name, v_email);
          END IF;
        ELSIF v_name IS NOT NULL THEN
          v_n := (SELECT count(*) FROM @MT@ m JOIN public.users u ON u.id = m.user_id
                   WHERE m.@MC@ = v_link.project_id AND m.is_active AND lower(btrim(u.full_name)) = lower(v_name));
          IF v_n = 1 THEN
            v_assignee := (SELECT u.id FROM @MT@ m JOIN public.users u ON u.id = m.user_id
                            WHERE m.@MC@ = v_link.project_id AND m.is_active AND lower(btrim(u.full_name)) = lower(v_name) LIMIT 1);
            IF v_assignee IS DISTINCT FROM v_task.assigned_to_user_id THEN v_changes := v_changes || jsonb_build_object('assignee_matched_by', 'name'); END IF;
          ELSE
            v_note := 'Assignee not on project: ' || v_name;
          END IF;
        END IF;

        IF v_status IS DISTINCT FROM v_task.status_id THEN v_changes := v_changes || jsonb_build_object('status', COALESCE(p_item ->> 'status_name', v_group)); END IF;
        IF v_pct IS DISTINCT FROM v_task.percentage_complete THEN v_changes := v_changes || jsonb_build_object('percentage_complete', v_pct); END IF;
        IF v_start IS DISTINCT FROM v_task.actual_start_date THEN v_changes := v_changes || jsonb_build_object('actual_start', v_start); END IF;
        IF v_end IS DISTINCT FROM v_task.actual_end_date THEN v_changes := v_changes || jsonb_build_object('actual_finish', v_end); END IF;
        IF v_assignee IS DISTINCT FROM v_task.assigned_to_user_id THEN
          v_changes := v_changes || jsonb_build_object('assignee', COALESCE(v_name, v_email, 'changed'));
        END IF;

        IF v_changes - 'assignee_matched_by' <> '{}'::jsonb THEN
          PERFORM set_config('nidus.tracker_apply', 'on', TRUE);
          UPDATE @S@.tasks
             SET status_id = v_status, percentage_complete = v_pct, actual_start_date = v_start, actual_end_date = v_end,
                 assigned_to_user_id = v_assignee, updated_at = NOW()
           WHERE id = v_task.id;
          PERFORM set_config('nidus.tracker_apply', 'off', TRUE);
        END IF;

        -- T3-2: Nidus-owned fields changed in the tracker → flag, never overwrite.
        v_sent := v_link.sent_snapshot;
        IF p_item ? 'title' AND (p_item ->> 'title') IS DISTINCT FROM (v_sent ->> 'name') AND v_sent ? 'name' THEN
          v_differs := v_differs || jsonb_build_object('name', p_item ->> 'title');
        END IF;
        IF p_item ? 'start' AND NULLIF(p_item ->> 'start', '') IS DISTINCT FROM NULLIF(v_sent ->> 'start', '') AND v_sent ? 'start' THEN
          v_differs := v_differs || jsonb_build_object('start', p_item ->> 'start');
        END IF;
        IF p_item ? 'due' AND NULLIF(p_item ->> 'due', '') IS DISTINCT FROM NULLIF(v_sent ->> 'finish', '') AND v_sent ? 'finish' THEN
          v_differs := v_differs || jsonb_build_object('finish', p_item ->> 'due');
        END IF;

        UPDATE @S@.tracker_item_links
           SET last_item_updated_at = v_upd, differs = v_differs, note = v_note,
               item_key = COALESCE(NULLIF(p_item ->> 'key', ''), item_key), item_url = COALESCE(NULLIF(p_item ->> 'url', ''), item_url),
               updated_at = NOW()
         WHERE id = v_link.id;
        UPDATE @S@.tracker_project_links SET last_applied_at = NOW() WHERE project_id = v_link.project_id;

        IF v_changes <> '{}'::jsonb OR v_differs IS DISTINCT FROM v_link.differs OR v_note IS DISTINCT FROM v_link.note THEN
          PERFORM @S@.ts_log(v_link.id, 'in',
                             v_changes || CASE WHEN v_differs <> '{}'::jsonb THEN jsonb_build_object('differs_in_tracker', v_differs) ELSE '{}'::jsonb END,
                             'ok', concat_ws(' · ',
                               CASE WHEN v_changes - 'assignee_matched_by' <> '{}'::jsonb THEN 'Progress taken from the tracker' END,
                               CASE WHEN v_changes ? 'assignee_matched_by' THEN 'Assignee matched by name' END,
                               CASE WHEN v_differs <> '{}'::jsonb THEN 'Differs in tracker: ' || (SELECT string_agg(k, ', ') FROM jsonb_object_keys(v_differs) k) END,
                               v_note));
        END IF;
        RETURN jsonb_build_object('result', 'applied', 'changes', v_changes, 'differs', v_differs);
      END;
      $b$;$t$, s);

    -- ── Task removed from the plan (T3-4) ─────────────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_task_removed(p_link UUID)
      RETURNS VOID
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link @S@.tracker_item_links;
      BEGIN
        v_link := (SELECT l FROM @S@.tracker_item_links l WHERE l.id = p_link);
        IF v_link.id IS NULL OR v_link.state = 'unlinked' THEN RETURN; END IF;
        IF v_link.state = 'pending' OR v_link.item_id IS NULL THEN
          UPDATE @S@.tracker_item_links SET state = 'unlinked', unlinked_at = NOW(), unlinked_reason = 'task_removed',
                 pending_op = NULL, send_state = 'idle', updated_at = NOW() WHERE id = p_link;
          RETURN;
        END IF;
        UPDATE @S@.tracker_item_links SET state = 'unlinked', unlinked_at = NOW(), unlinked_reason = 'task_removed', updated_at = NOW()
         WHERE id = p_link;
        PERFORM @S@.ts_log(p_link, 'out', '{}'::jsonb, 'ok', public.ts_failure_text('task_removed'));
        PERFORM @S@.ts_queue_send(p_link, 'removed');
      END;
      $b$;$t$, s);

    -- ── Task triggers ────────────────────────────────────────────────────────
    -- Guard (T3-1): tracker-owned fields of a linked task change only through ts_w_apply_item.
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_task_guard()
      RETURNS TRIGGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      BEGIN
        IF COALESCE(current_setting('nidus.tracker_apply', TRUE), '') = 'on' THEN RETURN NEW; END IF;
        IF NOT EXISTS (SELECT 1 FROM @S@.tracker_item_links l WHERE l.record_type = 'task' AND l.record_id = OLD.id AND l.state = 'linked') THEN
          RETURN NEW;
        END IF;
        IF NEW.status_id IS NOT DISTINCT FROM OLD.status_id
           AND NEW.percentage_complete IS NOT DISTINCT FROM OLD.percentage_complete
           AND NEW.actual_start_date IS NOT DISTINCT FROM OLD.actual_start_date
           AND NEW.actual_end_date IS NOT DISTINCT FROM OLD.actual_end_date
           AND NEW.assigned_to_user_id IS NOT DISTINCT FROM OLD.assigned_to_user_id THEN
          RETURN NEW;
        END IF;
        -- A task that gained sub-tasks is now a summary task: its roll-up is not blocked.
        IF EXISTS (SELECT 1 FROM @S@.tasks c WHERE c.parent_task_id = OLD.id AND NOT COALESCE(c.is_deleted, FALSE)) THEN RETURN NEW; END IF;
        IF NOT public.ts_on('@S@', public.ts_project_scope('@S@', OLD.@PC@), auth.uid()) THEN RETURN NEW; END IF;
        RAISE EXCEPTION 'TRACKER_MANAGED: Managed in tracker. Status, %% complete, actual dates and assignee of this task come from the tracker. Unlink the task to change them here.'
          USING ERRCODE = 'P0001';
      END;
      $b$;$t$, s);

    -- After an update: removal, or a change to a Nidus-owned field → send it (T4).
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_task_after()
      RETURNS TRIGGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link @S@.tracker_item_links;
      BEGIN
        IF COALESCE(current_setting('nidus.tracker_apply', TRUE), '') = 'on' THEN RETURN NULL; END IF;
        v_link := (SELECT l FROM @S@.tracker_item_links l WHERE l.record_type = 'task' AND l.record_id = NEW.id AND l.state <> 'unlinked');
        IF v_link.id IS NULL THEN RETURN NULL; END IF;
        IF (COALESCE(NEW.is_deleted, FALSE) AND NOT COALESCE(OLD.is_deleted, FALSE)) THEN
          PERFORM @S@.ts_task_removed(v_link.id);
          RETURN NULL;
        END IF;
        IF v_link.state = 'linked'
           AND (NEW.task_name IS DISTINCT FROM OLD.task_name OR NEW.planned_start_date IS DISTINCT FROM OLD.planned_start_date
                OR NEW.planned_end_date IS DISTINCT FROM OLD.planned_end_date)
           AND public.ts_on('@S@', v_link.scope_id, auth.uid()) THEN
          PERFORM @S@.ts_queue_send(v_link.id, 'update');
        END IF;
        RETURN NULL;
      END;
      $b$;$t$, s);

    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_task_deleted()
      RETURNS TRIGGER
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link UUID;
      BEGIN
        v_link := (SELECT l.id FROM @S@.tracker_item_links l WHERE l.record_type = 'task' AND l.record_id = OLD.id AND l.state <> 'unlinked');
        IF v_link IS NOT NULL THEN PERFORM @S@.ts_task_removed(v_link); END IF;
        RETURN NULL;
      END;
      $b$;$t$, s);

    EXECUTE public.ts_fill($t$
      DROP TRIGGER IF EXISTS trg_ts_task_guard ON @S@.tasks;
      CREATE TRIGGER trg_ts_task_guard BEFORE UPDATE ON @S@.tasks FOR EACH ROW EXECUTE FUNCTION @S@.ts_task_guard();
      DROP TRIGGER IF EXISTS trg_ts_task_after ON @S@.tasks;
      CREATE TRIGGER trg_ts_task_after AFTER UPDATE ON @S@.tasks FOR EACH ROW EXECUTE FUNCTION @S@.ts_task_after();
      DROP TRIGGER IF EXISTS trg_ts_task_deleted ON @S@.tasks;
      CREATE TRIGGER trg_ts_task_deleted AFTER DELETE ON @S@.tasks FOR EACH ROW EXECUTE FUNCTION @S@.ts_task_deleted();
    $t$, s);

    -- ── Page: a project's Tracker sync overview ───────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_project_overview(p_project UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate  JSONB := public.ts_project_gate('@S@', p_project, FALSE);
        v_scope UUID;
        v_link  JSONB;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_scope := (v_gate ->> 'scope')::UUID;
        IF '@S@' = 'sim' THEN PERFORM sim.ts_ensure_practice(v_scope); END IF;
        v_link := (SELECT jsonb_build_object(
                     'connection_id', l.connection_id, 'connection_name', c.name, 'connection_reference', c.connection_reference,
                     'provider', c.provider, 'connection_status', c.status, 'target_project_id', l.target_project_id,
                     'target_project_key', l.target_project_key, 'target_project_name', l.target_project_name,
                     'item_type', l.item_type, 'area_path', l.area_path, 'half_step_on', l.half_step_on,
                     'hook_state', l.hook_state, 'hook_note', l.hook_note, 'last_applied_at', l.last_applied_at,
                     'linked_at', l.linked_at, 'linked_by', public.bac_user_name(l.linked_by),
                     'updated_at', l.updated_at, 'updated_by', public.bac_user_name(l.updated_by),
                     'check_minutes', (public.ts_settings()).check_minutes)
                     FROM @S@.tracker_project_links l JOIN @S@.tracker_connections c ON c.id = l.connection_id
                    WHERE l.project_id = p_project);
        RETURN jsonb_build_object(
          'ok', TRUE, 'can_edit', (v_gate ->> 'can_edit')::BOOLEAN, 'app', public.ts_app('@S@', v_scope),
          'project_name', (SELECT p.project_name FROM @PT@ p WHERE p.id = p_project),
          'link', v_link,
          'connections', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'provider', c.provider,
                                                                       'status', c.status, 'reference', c.connection_reference)
                                                    ORDER BY lower(c.name), c.created_at)
                                     FROM @S@.tracker_connections c WHERE c.scope_id = v_scope AND c.status <> 'removed'), '[]'::jsonb),
          'statuses', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.status_name, 'code', s.status_code) ORDER BY s.status_order)
                                  FROM public.task_statuses s WHERE COALESCE(s.is_active, TRUE) AND NOT COALESCE(s.is_deleted, FALSE)), '[]'::jsonb),
          'status_map', COALESCE((SELECT jsonb_agg(jsonb_build_object('tracker_status_id', m.tracker_status_id, 'tracker_status_name', m.tracker_status_name,
                                                                      'status_group', m.status_group, 'nidus_status_id', m.nidus_status_id)
                                                   ORDER BY CASE m.status_group WHEN 'todo' THEN 1 WHEN 'doing' THEN 2 ELSE 3 END, lower(m.tracker_status_name))
                                    FROM @S@.tracker_status_map m WHERE m.project_id = p_project), '[]'::jsonb),
          'counts', (SELECT jsonb_build_object('linked', count(*) FILTER (WHERE i.state = 'linked'),
                                               'pending', count(*) FILTER (WHERE i.state = 'pending'),
                                               'failed', count(*) FILTER (WHERE i.send_state = 'failed' AND i.state <> 'unlinked'),
                                               'differs', count(*) FILTER (WHERE i.state = 'linked' AND i.differs <> '{}'::jsonb))
                       FROM @S@.tracker_item_links i WHERE i.project_id = p_project));
      END;
      $b$;$t$, s);

    -- ── Page: the tracker's lists for the link form ───────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_targets(p_project UUID, p_connection UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ts_project_gate('@S@', p_project, TRUE);
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        IF NOT EXISTS (SELECT 1 FROM @S@.tracker_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID
                          AND c.status <> 'removed') THEN
          RETURN public.pe_fail('connection_unknown');
        END IF;
        RETURN jsonb_build_object('ok', TRUE, 'targets', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('kind', t.kind, 'parent_id', t.parent_id, 'id', t.external_id, 'name', t.name,
                                              'status_group', t.status_group, 'extra', t.extra) ORDER BY t.kind, lower(t.name))
            FROM (SELECT * FROM @S@.tracker_targets x WHERE x.connection_id = p_connection ORDER BY x.kind, x.name LIMIT 3000) t), '[]'::jsonb));
      END;
      $b$;$t$, s);

    -- ── Page: link the project to a tracker target (T6) ───────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_link_project(p_project UUID, p_connection UUID, p_target_project_id TEXT,
                                                    p_item_type TEXT DEFAULT NULL, p_area_path TEXT DEFAULT NULL,
                                                    p_half_step_on BOOLEAN DEFAULT TRUE)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate   JSONB := public.ts_project_gate('@S@', p_project, TRUE);
        v_scope  UUID;
        v_conn   @S@.tracker_connections;
        v_target @S@.tracker_targets;
        v_old    @S@.tracker_project_links;
        v_new    BOOLEAN;
        v_type   TEXT;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_scope := (v_gate ->> 'scope')::UUID;
        v_conn := (SELECT c FROM @S@.tracker_connections c WHERE c.id = p_connection AND c.scope_id = v_scope AND c.status <> 'removed');
        IF v_conn.id IS NULL THEN RETURN public.pe_fail('connection_unknown'); END IF;
        IF v_conn.status NOT IN ('connected', 'paused') THEN RETURN public.pe_fail('connection_not_ready'); END IF;
        v_target := (SELECT t FROM @S@.tracker_targets t WHERE t.connection_id = v_conn.id AND t.kind = 'project'
                        AND t.external_id = p_target_project_id LIMIT 1);
        IF v_target.id IS NULL THEN RETURN public.pe_fail('target_unknown'); END IF;
        v_type := COALESCE(NULLIF(btrim(COALESCE(p_item_type, '')), ''), 'Task');
        IF char_length(v_type) > 120 OR char_length(COALESCE(p_area_path, '')) > 400 THEN RETURN public.pe_fail('value_invalid'); END IF;

        v_old := (SELECT l FROM @S@.tracker_project_links l WHERE l.project_id = p_project FOR UPDATE);
        v_new := v_old.project_id IS NULL OR v_old.connection_id <> v_conn.id OR v_old.target_project_id <> v_target.external_id;
        IF v_old.project_id IS NOT NULL AND v_new
           AND EXISTS (SELECT 1 FROM @S@.tracker_item_links i WHERE i.project_id = p_project AND i.state <> 'unlinked') THEN
          RETURN public.pe_fail('link_has_items');
        END IF;

        INSERT INTO @S@.tracker_project_links (project_id, connection_id, target_project_id, target_project_key, target_project_name,
                                               item_type, area_path, half_step_on, hook_state, linked_by, linked_at, updated_by, updated_at)
        VALUES (p_project, v_conn.id, v_target.external_id, NULLIF(v_target.extra ->> 'key', ''), v_target.name, v_type,
                NULLIF(btrim(COALESCE(p_area_path, '')), ''), COALESCE(p_half_step_on, TRUE),
                CASE WHEN v_conn.provider = 'practice' THEN 'active' ELSE 'waiting' END, auth.uid(), NOW(), auth.uid(), NOW())
        ON CONFLICT (project_id) DO UPDATE SET
          connection_id = EXCLUDED.connection_id, target_project_id = EXCLUDED.target_project_id,
          target_project_key = EXCLUDED.target_project_key, target_project_name = EXCLUDED.target_project_name,
          item_type = EXCLUDED.item_type, area_path = EXCLUDED.area_path, half_step_on = EXCLUDED.half_step_on,
          hook_state = CASE WHEN v_new THEN EXCLUDED.hook_state ELSE @S@.tracker_project_links.hook_state END,
          updated_by = auth.uid(), updated_at = NOW();

        IF v_new THEN
          DELETE FROM @S@.tracker_status_map WHERE project_id = p_project;
          INSERT INTO @S@.tracker_status_map (project_id, tracker_status_id, tracker_status_name, status_group, nidus_status_id, updated_by)
          SELECT p_project, t.external_id, left(t.name, 120), COALESCE(t.status_group, 'todo'),
                 public.ts_default_status(COALESCE(t.status_group, 'todo')), auth.uid()
            FROM @S@.tracker_targets t
           WHERE t.connection_id = v_conn.id AND t.kind = 'status' AND (t.parent_id = v_target.external_id OR t.parent_id = '')
          ON CONFLICT (project_id, tracker_status_id) DO NOTHING;
          -- Register the webhook / service hook (Platform / Planner), removing the old one first.
          IF v_conn.provider <> 'practice' THEN
            IF v_old.hook_id IS NOT NULL THEN
              PERFORM public.enqueue_background_job('tracker.hook', jsonb_build_object('action', 'remove', 'connection_id', v_old.connection_id,
                                                    'hook_id', v_old.hook_id), NULL,
                                                    'ts-hook-remove:' || v_old.hook_id || ':' || v_old.connection_id::TEXT,
                                                    public.ts_scope_account('@S@', v_scope));
            END IF;
            UPDATE @S@.tracker_project_links SET hook_id = NULL, hook_secret_hash = NULL, hook_note = NULL WHERE project_id = p_project;
            PERFORM public.enqueue_background_job('tracker.hook', jsonb_build_object('action', 'register', 'project_id', p_project), NULL,
                                                  'ts-hook:' || p_project::TEXT || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::BIGINT::TEXT,
                                                  public.ts_scope_account('@S@', v_scope));
          END IF;
        END IF;
        RETURN jsonb_build_object('ok', TRUE, 'project_id', p_project, 'new_target', v_new);
      END;
      $b$;$t$, s);

    -- ── Page: remove the project link (T6) ────────────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_unlink_project(p_project UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ts_project_gate('@S@', p_project, TRUE);
        v_old  @S@.tracker_project_links;
        v_n    INTEGER;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_old := (SELECT l FROM @S@.tracker_project_links l WHERE l.project_id = p_project FOR UPDATE);
        IF v_old.project_id IS NULL THEN RETURN public.pe_fail('not_linked'); END IF;
        v_n := (SELECT count(*) FROM @S@.tracker_item_links i WHERE i.project_id = p_project AND i.state <> 'unlinked');
        UPDATE @S@.tracker_item_links
           SET state = 'unlinked', unlinked_at = NOW(), unlinked_reason = 'project_unlinked', pending_op = NULL,
               send_state = 'idle', updated_at = NOW()
         WHERE project_id = p_project AND state <> 'unlinked';
        IF v_old.hook_id IS NOT NULL THEN
          PERFORM public.enqueue_background_job('tracker.hook', jsonb_build_object('action', 'remove', 'connection_id', v_old.connection_id,
                                                'hook_id', v_old.hook_id), NULL,
                                                'ts-hook-remove:' || v_old.hook_id || ':' || v_old.connection_id::TEXT,
                                                public.ts_scope_account('@S@', (v_gate ->> 'scope')::UUID));
        END IF;
        DELETE FROM @S@.tracker_project_links WHERE project_id = p_project;
        RETURN jsonb_build_object('ok', TRUE, 'unlinked', v_n);
      END;
      $b$;$t$, s);

    -- ── Page: status map (T2) ─────────────────────────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_set_status_map(p_project UUID, p_rows JSONB)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ts_project_gate('@S@', p_project, TRUE);
        v_row  JSONB;
        v_n    INTEGER := 0;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        IF jsonb_typeof(p_rows) <> 'array' THEN RETURN public.pe_fail('value_invalid'); END IF;
        FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
          IF NOT EXISTS (SELECT 1 FROM public.task_statuses s WHERE s.id::TEXT = v_row ->> 'nidus_status_id' AND NOT COALESCE(s.is_deleted, FALSE)) THEN
            RETURN public.pe_fail('status_unknown');
          END IF;
          UPDATE @S@.tracker_status_map
             SET nidus_status_id = (v_row ->> 'nidus_status_id')::UUID, updated_by = auth.uid(), updated_at = NOW()
           WHERE project_id = p_project AND tracker_status_id = v_row ->> 'tracker_status_id';
          v_n := v_n + 1;
        END LOOP;
        RETURN jsonb_build_object('ok', TRUE, 'saved', v_n);
      END;
      $b$;$t$, s);

    -- ── Page: tasks to send (send picker) ─────────────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_send_candidates(p_project UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ts_project_gate('@S@', p_project, FALSE);
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        RETURN jsonb_build_object('ok', TRUE, 'can_edit', (v_gate ->> 'can_edit')::BOOLEAN, 'tasks', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
                   'id', t.id, 'code', t.task_code, 'name', t.task_name, 'parent_id', t.parent_task_id,
                   'parent_name', (SELECT p.task_name FROM @S@.tasks p WHERE p.id = t.parent_task_id),
                   'start', t.planned_start_date, 'finish', t.planned_end_date, 'outline', t.wbs_code,
                   'not_sendable', @S@.ts_leaf_reason(t.id),
                   'link_state', l.state, 'item_key', l.item_key, 'send_state', l.send_state)
                   ORDER BY t.outline_position NULLS LAST, t.wbs_code NULLS LAST, lower(t.task_name), t.created_at)
            FROM @S@.tasks t
            LEFT JOIN @S@.tracker_item_links l ON l.record_type = 'task' AND l.record_id = t.id AND l.state <> 'unlinked'
           WHERE t.@PC@ = p_project AND NOT COALESCE(t.is_deleted, FALSE)), '[]'::jsonb));
      END;
      $b$;$t$, s);

    -- ── Page: send leaf tasks (T2) ────────────────────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_send_tasks(p_project UUID, p_task_ids UUID[])
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate    JSONB := public.ts_project_gate('@S@', p_project, TRUE);
        v_scope   UUID;
        v_plink   @S@.tracker_project_links;
        v_conn    @S@.tracker_connections;
        v_task    UUID;
        v_reason  TEXT;
        v_link    UUID;
        v_sent    INTEGER := 0;
        v_skipped JSONB := '[]'::jsonb;
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        v_scope := (v_gate ->> 'scope')::UUID;
        v_plink := (SELECT l FROM @S@.tracker_project_links l WHERE l.project_id = p_project);
        IF v_plink.project_id IS NULL THEN RETURN public.pe_fail('not_linked'); END IF;
        v_conn := (SELECT c FROM @S@.tracker_connections c WHERE c.id = v_plink.connection_id);
        IF v_conn.status = 'removed' THEN RETURN public.pe_fail('connection_removed'); END IF;
        IF p_task_ids IS NULL OR cardinality(p_task_ids) = 0 THEN RETURN public.pe_fail('nothing_chosen'); END IF;
        IF cardinality(p_task_ids) > 500 THEN RETURN public.pe_fail('too_many_tasks'); END IF;
        FOREACH v_task IN ARRAY p_task_ids LOOP
          IF NOT EXISTS (SELECT 1 FROM @S@.tasks t WHERE t.id = v_task AND t.@PC@ = p_project) THEN
            v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_task, 'reason', 'task_missing'));
            CONTINUE;
          END IF;
          v_reason := @S@.ts_leaf_reason(v_task);
          IF v_reason IS NULL AND EXISTS (SELECT 1 FROM @S@.tracker_item_links l WHERE l.record_type = 'task' AND l.record_id = v_task AND l.state <> 'unlinked') THEN
            v_reason := 'already_linked';
          END IF;
          IF v_reason IS NOT NULL THEN
            v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', v_task, 'reason', v_reason,
                                       'name', (SELECT t.task_name FROM @S@.tasks t WHERE t.id = v_task)));
            CONTINUE;
          END IF;
          INSERT INTO @S@.tracker_item_links (scope_id, project_id, connection_id, record_type, record_id, state, pending_op, linked_by)
          VALUES (v_scope, p_project, v_conn.id, 'task', v_task, 'pending', 'create', auth.uid());
          v_link := (SELECT l.id FROM @S@.tracker_item_links l WHERE l.record_type = 'task' AND l.record_id = v_task AND l.state = 'pending');
          PERFORM @S@.ts_queue_send(v_link, 'create');
          v_sent := v_sent + 1;
        END LOOP;
        RETURN jsonb_build_object('ok', TRUE, 'sent', v_sent, 'skipped', v_skipped, 'connection_status', v_conn.status);
      END;
      $b$;$t$, s);

    -- ── Page: unlink one task (T3-1) ──────────────────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_unlink_task(p_task UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link @S@.tracker_item_links;
        v_gate JSONB;
      BEGIN
        v_link := (SELECT l FROM @S@.tracker_item_links l WHERE l.record_type = 'task' AND l.record_id = p_task AND l.state <> 'unlinked');
        IF v_link.id IS NULL THEN RETURN public.pe_fail('not_linked'); END IF;
        v_gate := public.ts_project_gate('@S@', v_link.project_id, TRUE);
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        UPDATE @S@.tracker_item_links
           SET state = 'unlinked', unlinked_at = NOW(), unlinked_reason = 'unlinked_by_user', pending_op = NULL,
               send_state = 'idle', updated_at = NOW()
         WHERE id = v_link.id;
        PERFORM @S@.ts_log(v_link.id, 'out', '{}'::jsonb, 'ok', public.ts_failure_text('unlinked_by_user'));
        RETURN jsonb_build_object('ok', TRUE);
      END;
      $b$;$t$, s);

    -- ── Page: send again after a failure ──────────────────────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_send_again(p_task UUID)
      RETURNS JSONB
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link @S@.tracker_item_links;
        v_gate JSONB;
      BEGIN
        v_link := (SELECT l FROM @S@.tracker_item_links l WHERE l.record_type = 'task' AND l.record_id = p_task AND l.state <> 'unlinked');
        IF v_link.id IS NULL THEN RETURN public.pe_fail('not_linked'); END IF;
        v_gate := public.ts_project_gate('@S@', v_link.project_id, TRUE);
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        IF v_link.send_state <> 'failed' THEN RETURN public.pe_fail('not_failed'); END IF;
        UPDATE @S@.tracker_item_links SET send_state = 'idle' WHERE id = v_link.id;
        PERFORM @S@.ts_queue_send(v_link.id, COALESCE(v_link.pending_op, 'update'));
        RETURN jsonb_build_object('ok', TRUE);
      END;
      $b$;$t$, s);

    -- ── Task form / grid: link state of one task, or of all tasks of a project ──
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_task_state(p_task UUID)
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_link    @S@.tracker_item_links;
        v_project UUID;
        v_scope   UUID;
      BEGIN
        v_project := (SELECT t.@PC@ FROM @S@.tasks t WHERE t.id = p_task);
        IF v_project IS NULL OR NOT public.ts_can_see_project('@S@', v_project) THEN RETURN public.pe_fail('not_found'); END IF;
        v_scope := public.ts_project_scope('@S@', v_project);
        IF NOT public.ts_on('@S@', v_scope, auth.uid()) THEN RETURN jsonb_build_object('ok', TRUE, 'module', FALSE, 'linked', FALSE); END IF;
        v_link := (SELECT l FROM @S@.tracker_item_links l WHERE l.record_type = 'task' AND l.record_id = p_task AND l.state <> 'unlinked');
        IF v_link.id IS NULL THEN RETURN jsonb_build_object('ok', TRUE, 'module', TRUE, 'linked', FALSE,
                                                             'can_edit', public.ts_can_edit_project('@S@', v_project)); END IF;
        RETURN jsonb_build_object('ok', TRUE, 'module', TRUE, 'linked', v_link.state = 'linked', 'pending', v_link.state = 'pending',
                                  'item_key', v_link.item_key, 'item_url', v_link.item_url, 'differs', v_link.differs, 'note', v_link.note,
                                  'send_state', v_link.send_state, 'send_error', v_link.send_error,
                                  'sent', v_link.sent_snapshot - 'description' - 'code',
                                  'provider', (SELECT c.provider FROM @S@.tracker_connections c WHERE c.id = v_link.connection_id),
                                  'can_edit', public.ts_can_edit_project('@S@', v_project));
      END;
      $b$;$t$, s);

    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_project_task_links(p_project UUID)
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      BEGIN
        IF NOT public.ts_can_see_project('@S@', p_project) THEN RETURN public.pe_fail('not_found'); END IF;
        IF NOT public.ts_on('@S@', public.ts_project_scope('@S@', p_project), auth.uid()) THEN
          RETURN jsonb_build_object('ok', TRUE, 'module', FALSE, 'links', '[]'::jsonb);
        END IF;
        RETURN jsonb_build_object('ok', TRUE, 'module', TRUE, 'links', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('task_id', l.record_id, 'state', l.state, 'item_key', l.item_key, 'item_url', l.item_url,
                                              'differs', l.differs <> '{}'::jsonb, 'note', l.note, 'send_state', l.send_state))
            FROM @S@.tracker_item_links l WHERE l.project_id = p_project AND l.state <> 'unlinked'), '[]'::jsonb));
      END;
      $b$;$t$, s);

    -- ── Page: sync log (newest first, up to 2,000 rows) ───────────────────────
    EXECUTE public.ts_fill($t$
      CREATE OR REPLACE FUNCTION @S@.ts_log_list(p_project UUID)
      RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_gate JSONB := public.ts_project_gate('@S@', p_project, FALSE);
      BEGIN
        IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
        RETURN jsonb_build_object('ok', TRUE, 'rows', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id', g.id, 'at', g.created_at, 'direction', g.direction, 'result', g.result,
                                              'message', g.message, 'changes', g.changes, 'item_key', g.item_key,
                                              'task_id', g.record_id, 'task_code', t.task_code, 'task_name', t.task_name)
                           ORDER BY g.created_at DESC)
            FROM (SELECT * FROM @S@.tracker_sync_log x WHERE x.project_id = p_project ORDER BY x.created_at DESC LIMIT 2000) g
            LEFT JOIN @S@.tasks t ON t.id = g.record_id), '[]'::jsonb));
      END;
      $b$;$t$, s);

  END LOOP;
END $do$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part C — Platform / Planner: connections and worker entry points
-- ═════════════════════════════════════════════════════════════════════════════

-- Connections page (T6).
CREATE OR REPLACE FUNCTION public.ts_connections()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ts_gate('public');
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  RETURN jsonb_build_object('ok', TRUE, 'app', public.ts_app('public', (v_gate ->> 'scope')::UUID), 'connections', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', c.id, 'reference', c.connection_reference, 'name', c.name, 'provider', c.provider, 'status', c.status,
             'site_url', c.site_url, 'site_name', c.site_name, 'pat_expires_on', c.pat_expires_on,
             'last_check_at', c.last_check_at, 'last_success_at', c.last_success_at, 'last_error', c.last_error,
             'failure_count', c.failure_count, 'created_at', c.created_at, 'updated_at', c.updated_at,
             'projects', (SELECT count(*) FROM public.tracker_project_links l WHERE l.connection_id = c.id),
             'linked_tasks', (SELECT count(*) FROM public.tracker_item_links i WHERE i.connection_id = c.id AND i.state = 'linked'))
             ORDER BY lower(c.name), c.created_at)
      FROM public.tracker_connections c
     WHERE c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed'), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_connection_create(p_name TEXT, p_provider TEXT, p_site_url TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate  JSONB := public.ts_gate('public');
  v_scope UUID;
  v_url   TEXT := NULLIF(regexp_replace(btrim(COALESCE(p_site_url, '')), '/+$', ''), '');
  v_id    UUID := gen_random_uuid();
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_scope := (v_gate ->> 'scope')::UUID;
  IF p_provider NOT IN ('jira_cloud', 'azure_devops') THEN RETURN public.pe_fail('provider_invalid'); END IF;
  IF char_length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 120 THEN RETURN public.pe_fail('name_invalid'); END IF;
  IF EXISTS (SELECT 1 FROM public.tracker_connections c WHERE c.scope_id = v_scope AND c.status <> 'removed'
                AND lower(btrim(c.name)) = lower(btrim(p_name))) THEN
    RETURN public.pe_fail('name_taken');
  END IF;
  IF p_provider = 'azure_devops' AND (v_url IS NULL OR v_url !~* '^https://(dev\.azure\.com/[A-Za-z0-9][A-Za-z0-9._-]*|[A-Za-z0-9][A-Za-z0-9-]*\.visualstudio\.com)$') THEN
    RETURN public.pe_fail('site_url_invalid');
  END IF;
  INSERT INTO public.tracker_connections (id, scope_id, connection_reference, name, provider, status, site_url, created_by, updated_by)
  VALUES (v_id, v_scope, '', btrim(p_name), p_provider, 'pending', CASE WHEN p_provider = 'azure_devops' THEN v_url END, auth.uid(), auth.uid());
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id,
                            'reference', (SELECT c.connection_reference FROM public.tracker_connections c WHERE c.id = v_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_connection_rename(p_connection UUID, p_name TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ts_gate('public');
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  IF char_length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 120 THEN RETURN public.pe_fail('name_invalid'); END IF;
  IF EXISTS (SELECT 1 FROM public.tracker_connections c WHERE c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed'
                AND c.id <> p_connection AND lower(btrim(c.name)) = lower(btrim(p_name))) THEN
    RETURN public.pe_fail('name_taken');
  END IF;
  UPDATE public.tracker_connections SET name = btrim(p_name), updated_by = auth.uid(), updated_at = NOW()
   WHERE id = p_connection AND scope_id = (v_gate ->> 'scope')::UUID AND status <> 'removed';
  IF NOT FOUND THEN RETURN public.pe_fail('not_found'); END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Queue the waiting sends of a connection again (after resume, reconnect or a new token).
CREATE OR REPLACE FUNCTION public.ts_requeue_waiting(p_connection UUID)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_link UUID;
  v_n    INTEGER := 0;
BEGIN
  FOR v_link IN SELECT l.id FROM public.tracker_item_links l
                 WHERE l.connection_id = p_connection AND l.send_state = 'waiting' LOOP
    UPDATE public.tracker_item_links SET send_state = 'idle' WHERE id = v_link;
    PERFORM public.ts_queue_send(v_link, COALESCE((SELECT l.pending_op FROM public.tracker_item_links l WHERE l.id = v_link), 'update'));
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_connection_set_paused(p_connection UUID, p_paused BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ts_gate('public');
  v_conn public.tracker_connections;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF p_paused THEN
    IF v_conn.status <> 'connected' THEN RETURN public.pe_fail('connection_not_ready'); END IF;
    UPDATE public.tracker_connections SET status = 'paused', updated_by = auth.uid(), updated_at = NOW() WHERE id = p_connection;
    RETURN jsonb_build_object('ok', TRUE, 'status', 'paused');
  END IF;
  IF v_conn.status <> 'paused' THEN RETURN public.pe_fail('not_paused'); END IF;
  UPDATE public.tracker_connections SET status = 'connected', updated_by = auth.uid(), updated_at = NOW() WHERE id = p_connection;
  RETURN jsonb_build_object('ok', TRUE, 'status', 'connected', 'requeued', public.ts_requeue_waiting(p_connection));
END;
$$;

-- Remove a connection: its projects are unlinked, their tasks keep their values (story 7).
CREATE OR REPLACE FUNCTION public.ts_connection_remove(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ts_gate('public');
  v_conn public.tracker_connections;
  v_hook RECORD;
  v_n    INTEGER;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  v_n := (SELECT count(*) FROM public.tracker_project_links l WHERE l.connection_id = p_connection);
  UPDATE public.tracker_item_links
     SET state = 'unlinked', unlinked_at = NOW(), unlinked_reason = 'connection_removed', pending_op = NULL, send_state = 'idle', updated_at = NOW()
   WHERE connection_id = p_connection AND state <> 'unlinked';
  -- Hooks can only be removed while the token still exists: do it now through the queue, then drop the token.
  FOR v_hook IN SELECT l.hook_id FROM public.tracker_project_links l WHERE l.connection_id = p_connection AND l.hook_id IS NOT NULL LOOP
    PERFORM public.enqueue_background_job('tracker.hook', jsonb_build_object('action', 'remove', 'connection_id', p_connection,
                                          'hook_id', v_hook.hook_id, 'then_forget', TRUE), NULL,
                                          'ts-hook-remove:' || v_hook.hook_id || ':' || p_connection::TEXT, v_conn.scope_id);
  END LOOP;
  DELETE FROM public.tracker_project_links WHERE connection_id = p_connection;
  UPDATE public.tracker_connections SET status = 'removed', removed_at = NOW(), updated_by = auth.uid(), updated_at = NOW() WHERE id = p_connection;
  IF NOT EXISTS (SELECT 1 FROM public.background_job_queue q WHERE q.job_code = 'tracker.hook' AND q.status IN ('pending', 'running')
                    AND q.payload ->> 'connection_id' = p_connection::TEXT) THEN
    DELETE FROM public.tracker_connection_tokens WHERE connection_id = p_connection;
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'projects_unlinked', v_n);
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_sync_now(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ts_gate('public');
  v_conn public.tracker_connections;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF v_conn.status <> 'connected' THEN RETURN public.pe_fail('connection_not_ready'); END IF;
  PERFORM public.enqueue_background_job('tracker.sync_now', jsonb_build_object('connection_id', p_connection), NULL,
                                        'ts-now:' || p_connection::TEXT || ':' || (extract(epoch FROM clock_timestamp()) * 1000)::BIGINT::TEXT,
                                        v_conn.scope_id);
  RETURN jsonb_build_object('ok', TRUE, 'requeued', public.ts_requeue_waiting(p_connection));
END;
$$;

-- Start connecting (Jira sign-in, or an Azure DevOps token): a one-time state for tracker-connect.
CREATE OR REPLACE FUNCTION public.ts_connect_begin(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate  JSONB := public.ts_gate('public');
  v_conn  public.tracker_connections;
  v_state TEXT;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  v_state := v_conn.provider || '.' || replace(gen_random_uuid()::TEXT, '-', '') || replace(gen_random_uuid()::TEXT, '-', '');
  DELETE FROM public.tracker_connect_states WHERE expires_at < NOW() - INTERVAL '1 day';
  INSERT INTO public.tracker_connect_states (state, connection_id, auth_user_id) VALUES (v_state, v_conn.id, auth.uid());
  RETURN jsonb_build_object('ok', TRUE, 'state', v_state, 'provider', v_conn.provider, 'connection_id', v_conn.id, 'site_url', v_conn.site_url);
END;
$$;

-- Finish connecting (service role, from tracker-connect). p_pat_expires_on: Azure DevOps token expiry.
CREATE OR REPLACE FUNCTION public.ts_connect_complete(p_state TEXT, p_auth UUID, p_site_id TEXT, p_site_name TEXT, p_site_url TEXT,
                                                     p_token_box TEXT, p_expires_at TIMESTAMPTZ, p_pat_expires_on DATE DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_st   public.tracker_connect_states;
  v_conn public.tracker_connections;
BEGIN
  v_st := (SELECT s FROM public.tracker_connect_states s WHERE s.state = p_state FOR UPDATE);
  IF v_st.state IS NULL OR v_st.used_at IS NOT NULL OR v_st.expires_at < NOW() OR v_st.auth_user_id IS DISTINCT FROM p_auth THEN
    RETURN public.pe_fail('state_invalid');
  END IF;
  IF NULLIF(btrim(COALESCE(p_token_box, '')), '') IS NULL THEN RETURN public.pe_fail('token_missing'); END IF;
  UPDATE public.tracker_connect_states SET used_at = NOW() WHERE state = v_st.state;
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = v_st.connection_id AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF v_conn.provider = 'azure_devops' AND (p_pat_expires_on IS NULL OR p_pat_expires_on < CURRENT_DATE) THEN
    RETURN public.pe_fail('pat_expiry_invalid');
  END IF;
  -- The same Jira site twice in one organisation would double every update.
  IF v_conn.provider = 'jira_cloud' AND EXISTS (SELECT 1 FROM public.tracker_connections c WHERE c.scope_id = v_conn.scope_id
        AND c.id <> v_conn.id AND c.status <> 'removed' AND c.site_id = NULLIF(p_site_id, '')) THEN
    RETURN public.pe_fail('site_already_connected');
  END IF;
  UPDATE public.tracker_connections
     SET status = 'connected', site_id = COALESCE(NULLIF(p_site_id, ''), site_id), site_name = left(COALESCE(NULLIF(p_site_name, ''), site_name), 200),
         site_url = COALESCE(NULLIF(p_site_url, ''), site_url), pat_expires_on = COALESCE(p_pat_expires_on, pat_expires_on),
         reminded_days = '{}', failure_count = 0, last_error = NULL, updated_at = NOW()
   WHERE id = v_conn.id;
  INSERT INTO public.tracker_connection_tokens (connection_id, token_box, expires_at, updated_at)
  VALUES (v_conn.id, p_token_box, p_expires_at, NOW())
  ON CONFLICT (connection_id) DO UPDATE SET token_box = EXCLUDED.token_box, expires_at = EXCLUDED.expires_at, updated_at = NOW();
  RETURN jsonb_build_object('ok', TRUE, 'connection_id', v_conn.id, 'reference', v_conn.connection_reference,
                            'requeued', public.ts_requeue_waiting(v_conn.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_connection_can_manage(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ts_gate('public');
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tracker_connections c WHERE c.id = p_connection AND c.scope_id = (v_gate ->> 'scope')::UUID
                    AND c.status <> 'removed') THEN
    RETURN public.pe_fail('not_found');
  END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Can the signed-in person refresh a connection's lists from a project page (the PM)? Either a connection admin or
-- the editor of a project in the same organisation.
CREATE OR REPLACE FUNCTION public.ts_connection_can_refresh(p_connection UUID, p_project UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_conn public.tracker_connections;
BEGIN
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = p_connection AND c.status <> 'removed');
  IF v_conn.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  IF public.ts_can_manage('public', v_conn.scope_id) THEN RETURN jsonb_build_object('ok', TRUE); END IF;
  IF p_project IS NOT NULL AND public.ts_project_scope('public', p_project) = v_conn.scope_id
     AND public.ts_can_edit_project('public', p_project) THEN
    RETURN jsonb_build_object('ok', TRUE);
  END IF;
  RETURN public.pe_fail('not_allowed');
END;
$$;

-- Connection facts and sealed token (service role only).
CREATE OR REPLACE FUNCTION public.ts_w_connection_context(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_conn public.tracker_connections;
BEGIN
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = p_connection);
  IF v_conn.id IS NULL THEN RETURN jsonb_build_object('skip', 'not_found'); END IF;
  RETURN jsonb_build_object(
    'connection', jsonb_build_object('id', v_conn.id, 'provider', v_conn.provider, 'status', v_conn.status, 'site_id', v_conn.site_id,
                                     'site_url', v_conn.site_url, 'scope_id', v_conn.scope_id, 'last_check_at', v_conn.last_check_at),
    'token_box', (SELECT t.token_box FROM public.tracker_connection_tokens t WHERE t.connection_id = v_conn.id),
    'token_expires_at', (SELECT t.expires_at FROM public.tracker_connection_tokens t WHERE t.connection_id = v_conn.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_targets_save(p_connection UUID, p_targets JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_n INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tracker_connections c WHERE c.id = p_connection AND c.status <> 'removed') THEN
    RETURN public.pe_fail('not_found');
  END IF;
  IF jsonb_typeof(p_targets) <> 'array' THEN RETURN public.pe_fail('value_invalid'); END IF;
  DELETE FROM public.tracker_targets WHERE connection_id = p_connection;
  INSERT INTO public.tracker_targets (connection_id, kind, parent_id, external_id, name, extra, status_group)
  SELECT p_connection, x ->> 'kind', COALESCE(x ->> 'parent_id', ''), x ->> 'id', left(COALESCE(x ->> 'name', x ->> 'id'), 300),
         COALESCE(x -> 'extra', '{}'::jsonb),
         CASE WHEN x ->> 'status_group' IN ('todo', 'doing', 'done') THEN x ->> 'status_group' END
    FROM jsonb_array_elements(p_targets) x
   WHERE x ->> 'kind' IN ('project', 'item_type', 'area_path', 'status') AND NULLIF(x ->> 'id', '') IS NOT NULL
  ON CONFLICT (connection_id, kind, parent_id, external_id) DO NOTHING;
  v_n := (SELECT count(*) FROM public.tracker_targets t WHERE t.connection_id = p_connection);
  RETURN jsonb_build_object('ok', TRUE, 'saved', v_n);
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_w_token_save(p_connection UUID, p_token_box TEXT, p_expires_at TIMESTAMPTZ)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  UPDATE public.tracker_connection_tokens SET token_box = p_token_box, expires_at = p_expires_at, updated_at = NOW()
   WHERE connection_id = p_connection;
$$;

-- A connection stopped working (T11): token refused → needs_token (Azure DevOps) / needs_attention (Jira, other).
CREATE OR REPLACE FUNCTION public.ts_w_connection_problem(p_connection UUID, p_kind TEXT, p_message TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_conn public.tracker_connections;
BEGIN
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = p_connection AND c.status IN ('connected', 'needs_attention', 'needs_token'));
  IF v_conn.id IS NULL THEN RETURN; END IF;
  UPDATE public.tracker_connections
     SET status = CASE WHEN p_kind = 'auth' AND provider = 'azure_devops' THEN 'needs_token'
                       WHEN p_kind IN ('auth', 'gone') THEN 'needs_attention' ELSE status END,
         failure_count = failure_count + 1, last_error = left(p_message, 500), updated_at = NOW()
   WHERE id = p_connection;
  -- Tell the admins only when it stops working, not on every failed check.
  IF p_kind IN ('auth', 'gone') OR v_conn.failure_count + 1 = 3 THEN
    PERFORM public.ts_notify('public', ARRAY(SELECT public.ts_manager_user_ids(v_conn.scope_id)), 'tracker_connection_problem',
                             jsonb_build_object('connection', v_conn.name, 'reason', COALESCE(p_message, 'The tracker is not answering.')),
                             public.ts_page_path('public', v_conn.scope_id, NULL), 'ts-problem:' || v_conn.id::TEXT, v_conn.scope_id);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_w_connection_ok(p_connection UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_was TEXT := (SELECT c.status FROM public.tracker_connections c WHERE c.id = p_connection);
BEGIN
  UPDATE public.tracker_connections
     SET status = CASE WHEN status = 'needs_attention' THEN 'connected' ELSE status END,
         failure_count = 0, last_error = NULL, last_success_at = NOW(), updated_at = NOW()
   WHERE id = p_connection;
  IF v_was = 'needs_attention' THEN PERFORM public.ts_requeue_waiting(p_connection); END IF;
END;
$$;

-- What one send needs (worker). Skips while the connection is paused or has a problem (the link stays waiting).
CREATE OR REPLACE FUNCTION public.ts_w_send_context(p_link UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_link  public.tracker_item_links;
  v_plink public.tracker_project_links;
  v_ctx   JSONB;
BEGIN
  v_link := (SELECT l FROM public.tracker_item_links l WHERE l.id = p_link);
  IF v_link.id IS NULL OR v_link.send_state <> 'waiting' THEN RETURN jsonb_build_object('skip', 'not_waiting'); END IF;
  v_ctx := public.ts_w_connection_context(v_link.connection_id);
  IF v_ctx ? 'skip' THEN RETURN v_ctx; END IF;
  IF v_ctx #>> '{connection,status}' <> 'connected' THEN RETURN jsonb_build_object('skip', 'connection_' || (v_ctx #>> '{connection,status}')); END IF;
  IF NOT public.ts_on('public', v_link.scope_id, NULL) THEN RETURN jsonb_build_object('skip', 'module_off'); END IF;
  v_plink := (SELECT p FROM public.tracker_project_links p WHERE p.project_id = v_link.project_id);
  IF COALESCE(v_link.pending_op, 'update') <> 'removed' AND v_plink.project_id IS NULL THEN RETURN jsonb_build_object('skip', 'project_unlinked'); END IF;
  RETURN v_ctx || jsonb_build_object(
    'op', COALESCE(v_link.pending_op, 'update'),
    'link', jsonb_build_object('id', v_link.id, 'item_id', v_link.item_id, 'item_key', v_link.item_key),
    'task', public.ts_task_payload(v_link.record_id),
    'target', jsonb_build_object('project_id', v_plink.target_project_id, 'project_key', v_plink.target_project_key,
                                 'item_type', v_plink.item_type, 'area_path', v_plink.area_path));
END;
$$;

-- Hook registration context (worker).
CREATE OR REPLACE FUNCTION public.ts_w_hook_context(p_project UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_plink public.tracker_project_links;
  v_ctx   JSONB;
BEGIN
  v_plink := (SELECT p FROM public.tracker_project_links p WHERE p.project_id = p_project);
  IF v_plink.project_id IS NULL THEN RETURN jsonb_build_object('skip', 'project_unlinked'); END IF;
  v_ctx := public.ts_w_connection_context(v_plink.connection_id);
  IF v_ctx ? 'skip' THEN RETURN v_ctx; END IF;
  IF v_ctx #>> '{connection,status}' NOT IN ('connected', 'paused') THEN RETURN jsonb_build_object('skip', 'connection_' || (v_ctx #>> '{connection,status}')); END IF;
  RETURN v_ctx || jsonb_build_object('target', jsonb_build_object('project_id', v_plink.target_project_id, 'project_key', v_plink.target_project_key,
                                                                  'hook_id', v_plink.hook_id, 'hook_state', v_plink.hook_state));
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_w_hook_result(p_project UUID, p_state TEXT, p_hook_id TEXT, p_secret_hash TEXT, p_note TEXT)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  UPDATE public.tracker_project_links
     SET hook_state = CASE WHEN p_state IN ('active', 'backup_only') THEN p_state ELSE hook_state END,
         hook_id = COALESCE(NULLIF(p_hook_id, ''), hook_id),
         hook_secret_hash = COALESCE(NULLIF(p_secret_hash, ''), hook_secret_hash),
         hook_note = left(p_note, 300), hook_renewed_at = NOW(), updated_at = NOW()
   WHERE project_id = p_project;
$$;

-- Once a hook removal ran (or could not), a removed connection's token can go.
CREATE OR REPLACE FUNCTION public.ts_w_forget_token(p_connection UUID)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  DELETE FROM public.tracker_connection_tokens t
   WHERE t.connection_id = p_connection
     AND EXISTS (SELECT 1 FROM public.tracker_connections c WHERE c.id = p_connection AND c.status = 'removed')
     AND NOT EXISTS (SELECT 1 FROM public.tracker_project_links l WHERE l.connection_id = p_connection);
$$;

-- An inbound webhook call (tracker-hook, service role): find the link by the secret's hash and queue a read of the
-- item. The call is only a hint — the worker reads the item through the API before anything changes.
CREATE OR REPLACE FUNCTION public.ts_w_hook_received(p_secret_hash TEXT, p_item_id TEXT, p_updated TEXT, p_deleted BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_plink public.tracker_project_links;
  v_conn  public.tracker_connections;
BEGIN
  IF NULLIF(p_secret_hash, '') IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'unknown'); END IF;
  v_plink := (SELECT p FROM public.tracker_project_links p WHERE p.hook_secret_hash = p_secret_hash);
  IF v_plink.project_id IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'unknown'); END IF;
  v_conn := (SELECT c FROM public.tracker_connections c WHERE c.id = v_plink.connection_id);
  IF v_conn.status <> 'connected' OR NULLIF(btrim(COALESCE(p_item_id, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', TRUE, 'queued', FALSE);
  END IF;
  -- Only items linked to a task are read.
  IF NOT EXISTS (SELECT 1 FROM public.tracker_item_links l WHERE l.connection_id = v_conn.id AND l.item_id = btrim(p_item_id) AND l.state = 'linked') THEN
    RETURN jsonb_build_object('ok', TRUE, 'queued', FALSE);
  END IF;
  PERFORM public.enqueue_background_job('tracker.apply', jsonb_build_object('connection_id', v_conn.id, 'item_id', btrim(p_item_id),
                                        'deleted', COALESCE(p_deleted, FALSE)), NULL,
                                        'ts-apply:' || v_conn.id::TEXT || ':' || btrim(p_item_id) || ':' || left(COALESCE(p_updated, ''), 40)
                                          || CASE WHEN COALESCE(p_deleted, FALSE) THEN ':deleted' ELSE '' END,
                                        v_conn.scope_id);
  RETURN jsonb_build_object('ok', TRUE, 'queued', TRUE);
END;
$$;

-- Apply a batch of items read from a tracker (worker: apply job, backup check).
CREATE OR REPLACE FUNCTION public.ts_w_apply_items(p_connection UUID, p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_item JSONB;
  v_res  JSONB;
  v_app  INTEGER := 0;
  v_ign  INTEGER := 0;
BEGIN
  IF jsonb_typeof(p_items) <> 'array' THEN RETURN jsonb_build_object('applied', 0); END IF;
  IF NOT public.ts_on('public', (SELECT c.scope_id FROM public.tracker_connections c WHERE c.id = p_connection), NULL) THEN
    RETURN jsonb_build_object('applied', 0, 'skipped', 'module_off');
  END IF;
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_res := public.ts_w_apply_item(p_connection, v_item);
    IF v_res ->> 'result' IN ('applied', 'unlinked') THEN v_app := v_app + 1; ELSE v_ign := v_ign + 1; END IF;
  END LOOP;
  RETURN jsonb_build_object('applied', v_app, 'ignored', v_ign);
END;
$$;

-- Connections due a backup check (T4): connected, with at least one project link, last check older than the interval.
CREATE OR REPLACE FUNCTION public.ts_w_due_checks()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('connection_id', c.id, 'provider', c.provider)), '[]'::jsonb)
    FROM public.tracker_connections c
   WHERE c.status = 'connected'
     AND EXISTS (SELECT 1 FROM public.tracker_project_links l WHERE l.connection_id = c.id)
     AND (c.last_check_at IS NULL OR c.last_check_at < NOW() - make_interval(mins => (public.ts_settings()).check_minutes) + INTERVAL '30 seconds');
$$;

-- What one check needs: since when, how many, which tracker projects.
CREATE OR REPLACE FUNCTION public.ts_w_check_context(p_connection UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_ctx JSONB := public.ts_w_connection_context(p_connection);
BEGIN
  IF v_ctx ? 'skip' THEN RETURN v_ctx; END IF;
  IF v_ctx #>> '{connection,status}' <> 'connected' THEN RETURN jsonb_build_object('skip', 'connection_' || (v_ctx #>> '{connection,status}')); END IF;
  IF NOT public.ts_on('public', (v_ctx #>> '{connection,scope_id}')::UUID, NULL) THEN RETURN jsonb_build_object('skip', 'module_off'); END IF;
  RETURN v_ctx || jsonb_build_object(
    'since', COALESCE((v_ctx #>> '{connection,last_check_at}')::TIMESTAMPTZ, NOW() - INTERVAL '1 day') - INTERVAL '2 minutes',
    'limit', (public.ts_settings()).items_per_check,
    'targets', COALESCE((SELECT jsonb_agg(DISTINCT jsonb_build_object('project_id', l.target_project_id, 'project_key', l.target_project_key))
                           FROM public.tracker_project_links l WHERE l.connection_id = p_connection), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_w_check_done(p_connection UUID, p_checked_at TIMESTAMPTZ)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  UPDATE public.tracker_connections SET last_check_at = p_checked_at, updated_at = NOW() WHERE id = p_connection;
$$;

-- Jira webhooks older than 20 days (they expire after 30) — for tracker.renew_hooks.
CREATE OR REPLACE FUNCTION public.ts_w_renew_due()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('project_id', l.project_id, 'connection_id', l.connection_id)), '[]'::jsonb)
    FROM public.tracker_project_links l JOIN public.tracker_connections c ON c.id = l.connection_id
   WHERE c.provider = 'jira_cloud' AND c.status = 'connected' AND l.hook_state = 'active' AND l.hook_id IS NOT NULL
     AND (l.hook_renewed_at IS NULL OR l.hook_renewed_at < NOW() - INTERVAL '20 days');
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part D — Simulator practice tracker (T9)
-- ═════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION sim.ts_ensure_practice(p_scope UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_conn UUID;
BEGIN
  IF p_scope IS NULL THEN RETURN NULL; END IF;
  v_conn := (SELECT c.id FROM sim.tracker_connections c WHERE c.scope_id = p_scope AND c.status <> 'removed' LIMIT 1);
  IF v_conn IS NULL THEN
    v_conn := gen_random_uuid();
    INSERT INTO sim.tracker_connections (id, scope_id, connection_reference, name, provider, status, site_name, created_by)
    VALUES (v_conn, p_scope, '', 'Practice tracker', 'practice', 'connected', 'Practice tracker', p_scope)
    ON CONFLICT DO NOTHING;
    v_conn := (SELECT c.id FROM sim.tracker_connections c WHERE c.scope_id = p_scope AND c.status <> 'removed' LIMIT 1);
  END IF;
  INSERT INTO sim.tracker_targets (connection_id, kind, parent_id, external_id, name, extra, status_group)
  VALUES (v_conn, 'project', '', 'practice', 'Practice board', jsonb_build_object('key', 'PT'), NULL),
         (v_conn, 'item_type', 'practice', 'Task', 'Task', '{}'::jsonb, NULL),
         (v_conn, 'status', 'practice', 'todo', 'To Do', '{}'::jsonb, 'todo'),
         (v_conn, 'status', 'practice', 'doing', 'In Progress', '{}'::jsonb, 'doing'),
         (v_conn, 'status', 'practice', 'done', 'Done', '{}'::jsonb, 'done')
  ON CONFLICT (connection_id, kind, parent_id, external_id) DO NOTHING;
  RETURN v_conn;
END;
$$;

CREATE OR REPLACE FUNCTION sim.ts_practice_item_json(p_item UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT jsonb_build_object(
           'id', i.id::TEXT, 'key', 'PT-' || i.item_no, 'title', i.title,
           'start', to_char(i.start_date, 'YYYY-MM-DD'), 'due', to_char(i.due_date, 'YYYY-MM-DD'),
           'status_id', i.column_code, 'status_group', i.column_code,
           'status_name', CASE i.column_code WHEN 'todo' THEN 'To Do' WHEN 'doing' THEN 'In Progress' ELSE 'Done' END,
           'assignee_email', i.assignee_email, 'assignee_name', i.assignee_name,
           'updated_at', i.updated_at, 'deleted', i.is_deleted)
    FROM sim.tracker_practice_items i WHERE i.id = p_item;
$$;

-- Deliver a queued send to the practice board at once (the practice adapter).
CREATE OR REPLACE FUNCTION sim.ts_practice_deliver(p_link UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_link sim.tracker_item_links;
  v_task JSONB;
  v_item sim.tracker_practice_items;
  v_no   INTEGER;
  v_id   UUID;
BEGIN
  v_link := (SELECT l FROM sim.tracker_item_links l WHERE l.id = p_link);
  IF v_link.id IS NULL THEN RETURN; END IF;
  v_task := sim.ts_task_payload(v_link.record_id);
  IF v_link.pending_op = 'removed' THEN
    UPDATE sim.tracker_practice_items
       SET description = left(concat_ws(E'\n\n', NULLIF(description, ''), 'Removed from the project plan in Nidus.'), 4000)
     WHERE id::TEXT = v_link.item_id;
    PERFORM sim.ts_w_send_result(p_link, 'ok');
    RETURN;
  END IF;
  IF v_task IS NULL THEN PERFORM sim.ts_w_send_result(p_link, 'failed', NULL, NULL, NULL, 'The task no longer exists.'); RETURN; END IF;
  IF v_link.item_id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('ts-practice-no:' || v_link.scope_id::TEXT));
    v_no := COALESCE((SELECT max(i.item_no) FROM sim.tracker_practice_items i WHERE i.scope_id = v_link.scope_id), 0) + 1;
    v_id := gen_random_uuid();
    INSERT INTO sim.tracker_practice_items (id, scope_id, connection_id, project_id, item_no, title, description, start_date, due_date)
    VALUES (v_id, v_link.scope_id, v_link.connection_id, v_link.project_id, v_no, left(COALESCE(v_task ->> 'name', 'Task'), 255),
            v_task ->> 'description', NULLIF(v_task ->> 'start', '')::DATE, NULLIF(v_task ->> 'finish', '')::DATE);
    PERFORM sim.ts_w_send_result(p_link, 'ok', v_id::TEXT, 'PT-' || v_no, NULL, NULL, v_task);
    UPDATE sim.tracker_item_links SET last_item_updated_at = (SELECT i.updated_at FROM sim.tracker_practice_items i WHERE i.id = v_id)
     WHERE id = p_link;
    RETURN;
  END IF;
  v_item := (SELECT i FROM sim.tracker_practice_items i WHERE i.id::TEXT = v_link.item_id);
  IF v_item.id IS NULL OR v_item.is_deleted THEN PERFORM sim.ts_w_send_result(p_link, 'gone'); RETURN; END IF;
  UPDATE sim.tracker_practice_items
     SET title = left(COALESCE(v_task ->> 'name', title), 255), start_date = NULLIF(v_task ->> 'start', '')::DATE,
         due_date = NULLIF(v_task ->> 'finish', '')::DATE
   WHERE id = v_item.id;
  PERFORM sim.ts_w_send_result(p_link, 'ok', NULL, NULL, NULL, NULL, v_task);
END;
$$;

-- The practice board (learner).
CREATE OR REPLACE FUNCTION sim.ts_practice_board(p_project UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_gate JSONB := public.ts_project_gate('sim', p_project, FALSE);
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  RETURN jsonb_build_object('ok', TRUE, 'can_edit', (v_gate ->> 'can_edit')::BOOLEAN,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
               'id', i.id, 'key', 'PT-' || i.item_no, 'title', i.title, 'column', i.column_code, 'start', i.start_date, 'due', i.due_date,
               'assignee_email', i.assignee_email, 'assignee_name', i.assignee_name, 'updated_at', i.updated_at,
               'task_id', l.record_id, 'task_code', t.task_code, 'task_name', t.task_name, 'linked', l.state = 'linked')
               ORDER BY i.item_no)
        FROM sim.tracker_practice_items i
        LEFT JOIN sim.tracker_item_links l ON l.item_id = i.id::TEXT AND l.connection_id = i.connection_id AND l.state = 'linked'
        LEFT JOIN sim.tasks t ON t.id = l.record_id
       WHERE i.project_id = p_project AND NOT i.is_deleted), '[]'::jsonb),
    'team', COALESCE((SELECT jsonb_agg(jsonb_build_object('email', u.email, 'name', COALESCE(u.full_name, u.email)) ORDER BY lower(COALESCE(u.full_name, u.email)))
        FROM sim.practice_project_memberships m JOIN public.users u ON u.id = m.user_id
       WHERE m.practice_project_id = p_project AND m.is_active AND u.email IS NOT NULL), '[]'::jsonb));
END;
$$;

-- One board change, applied like a webhook (T9): the item changes, then the linked task follows.
CREATE OR REPLACE FUNCTION sim.ts_practice_change(p_item UUID, p_change JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_item sim.tracker_practice_items;
  v_gate JSONB;
  v_res  JSONB;
BEGIN
  v_item := (SELECT i FROM sim.tracker_practice_items i WHERE i.id = p_item AND NOT i.is_deleted FOR UPDATE);
  IF v_item.id IS NULL THEN RETURN public.pe_fail('not_found'); END IF;
  v_gate := public.ts_project_gate('sim', v_item.project_id, TRUE);
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  IF p_change ? 'column' AND p_change ->> 'column' NOT IN ('todo', 'doing', 'done') THEN RETURN public.pe_fail('value_invalid'); END IF;
  IF p_change ? 'title' AND char_length(btrim(COALESCE(p_change ->> 'title', ''))) NOT BETWEEN 1 AND 255 THEN RETURN public.pe_fail('name_invalid'); END IF;
  IF p_change ? 'assignee_email' AND char_length(COALESCE(p_change ->> 'assignee_email', '')) > 254 THEN RETURN public.pe_fail('value_invalid'); END IF;
  UPDATE sim.tracker_practice_items
     SET column_code = CASE WHEN p_change ? 'column' THEN p_change ->> 'column' ELSE column_code END,
         title = CASE WHEN p_change ? 'title' THEN btrim(p_change ->> 'title') ELSE title END,
         assignee_email = CASE WHEN p_change ? 'assignee_email' THEN NULLIF(btrim(p_change ->> 'assignee_email'), '') ELSE assignee_email END,
         assignee_name = CASE WHEN p_change ? 'assignee_name' THEN NULLIF(btrim(p_change ->> 'assignee_name'), '') ELSE assignee_name END,
         start_date = CASE WHEN p_change ? 'start' THEN NULLIF(p_change ->> 'start', '')::DATE ELSE start_date END,
         due_date = CASE WHEN p_change ? 'due' THEN NULLIF(p_change ->> 'due', '')::DATE ELSE due_date END,
         is_deleted = CASE WHEN COALESCE((p_change ->> 'delete')::BOOLEAN, FALSE) THEN TRUE ELSE is_deleted END,
         updated_at = clock_timestamp()
   WHERE id = p_item;
  v_res := sim.ts_w_apply_item(v_item.connection_id, sim.ts_practice_item_json(p_item));
  RETURN jsonb_build_object('ok', TRUE, 'result', v_res ->> 'result', 'changes', v_res -> 'changes', 'differs', v_res -> 'differs');
END;
$$;

-- "Simulate a busy week": about a third of the open items move forward one column.
CREATE OR REPLACE FUNCTION sim.ts_practice_busy_week(p_project UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_gate  JSONB := public.ts_project_gate('sim', p_project, TRUE);
  v_item  RECORD;
  v_open  INTEGER;
  v_take  INTEGER;
  v_moved INTEGER := 0;
BEGIN
  IF NOT (v_gate ->> 'ok')::BOOLEAN THEN RETURN v_gate; END IF;
  v_open := (SELECT count(*) FROM sim.tracker_practice_items i WHERE i.project_id = p_project AND NOT i.is_deleted AND i.column_code <> 'done');
  IF v_open = 0 THEN RETURN jsonb_build_object('ok', TRUE, 'moved', 0); END IF;
  v_take := GREATEST(1, ceil(v_open / 3.0)::INTEGER);
  FOR v_item IN
    SELECT i.id, i.column_code FROM sim.tracker_practice_items i
     WHERE i.project_id = p_project AND NOT i.is_deleted AND i.column_code <> 'done'
     ORDER BY random() LIMIT v_take
  LOOP
    PERFORM sim.ts_practice_change(v_item.id, jsonb_build_object('column', CASE v_item.column_code WHEN 'todo' THEN 'doing' ELSE 'done' END));
    v_moved := v_moved + 1;
  END LOOP;
  RETURN jsonb_build_object('ok', TRUE, 'moved', v_moved);
END;
$$;

-- ── Projects for the Tracker sync page's picker: projects I can see whose organisation has the module ──
CREATE OR REPLACE FUNCTION public.ts_my_projects()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'projects', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', p.id, 'code', public.ma_project_code('public', p.id), 'name', p.project_name,
                                        'can_edit', public.ts_can_edit_project('public', p.id))
                     ORDER BY lower(p.project_name), p.created_at)
      FROM public.projects p
     WHERE p.id IN (SELECT public.auth_user_accessible_project_ids())
       AND NOT COALESCE(p.is_deleted, FALSE)
       AND public.ts_on('public', p.account_id, auth.uid())), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION sim.ts_my_projects()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'projects', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', pp.id, 'code', public.ma_project_code('sim', pp.id), 'name', pp.project_name,
                                        'can_edit', public.ts_can_edit_project('sim', pp.id))
                     ORDER BY lower(pp.project_name), pp.created_at)
      FROM sim.practice_projects pp
     WHERE pp.id IN (SELECT sim.auth_user_visible_practice_project_ids())
       AND NOT COALESCE(pp.is_deleted, FALSE)
       AND public.ts_on('sim', pp.user_id, auth.uid())), '[]'::jsonb));
END;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Part E — grants
-- ═════════════════════════════════════════════════════════════════════════════
DO $g$
DECLARE
  f TEXT;
BEGIN
  -- Helpers: server only.
  FOREACH f IN ARRAY ARRAY[
    'public.ts_scope_account(TEXT, UUID)', 'public.ts_app(TEXT, UUID)', 'public.ts_on(TEXT, UUID, UUID)', 'public.ts_my_scope(TEXT)',
    'public.ts_is_admin(UUID)', 'public.ts_can_manage(TEXT, UUID)', 'public.ts_gate(TEXT)', 'public.ts_project_scope(TEXT, UUID)',
    'public.ts_can_see_project(TEXT, UUID)', 'public.ts_can_edit_project(TEXT, UUID)', 'public.ts_project_gate(TEXT, UUID, BOOLEAN)',
    'public.ts_settings()', 'public.ts_default_status(TEXT)', 'public.ts_manager_user_ids(UUID)', 'public.ts_pm_user_id(TEXT, UUID)',
    'public.ts_page_path(TEXT, UUID, UUID)', 'public.ts_notify(TEXT, UUID[], TEXT, JSONB, TEXT, TEXT, UUID)', 'public.ts_requeue_waiting(UUID)',
    'public.ts_log(UUID, TEXT, JSONB, TEXT, TEXT)', 'sim.ts_log(UUID, TEXT, JSONB, TEXT, TEXT)',
    'public.ts_leaf_reason(UUID)', 'sim.ts_leaf_reason(UUID)', 'public.ts_task_payload(UUID)', 'sim.ts_task_payload(UUID)',
    'public.ts_queue_send(UUID, TEXT)', 'sim.ts_queue_send(UUID, TEXT)', 'public.ts_task_removed(UUID)', 'sim.ts_task_removed(UUID)',
    'public.ts_task_guard()', 'sim.ts_task_guard()', 'public.ts_task_after()', 'sim.ts_task_after()',
    'public.ts_task_deleted()', 'sim.ts_task_deleted()',
    'sim.ts_w_send_result(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)', 'sim.ts_w_apply_item(UUID, JSONB)',
    'sim.ts_ensure_practice(UUID)', 'sim.ts_practice_item_json(UUID)', 'sim.ts_practice_deliver(UUID)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;

  -- Worker and Edge Functions: service role only.
  FOREACH f IN ARRAY ARRAY[
    'public.ts_w_send_result(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)', 'public.ts_w_apply_item(UUID, JSONB)',
    'public.ts_connect_complete(TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, DATE)', 'public.ts_w_connection_context(UUID)',
    'public.ts_targets_save(UUID, JSONB)', 'public.ts_w_token_save(UUID, TEXT, TIMESTAMPTZ)',
    'public.ts_w_connection_problem(UUID, TEXT, TEXT)', 'public.ts_w_connection_ok(UUID)', 'public.ts_w_send_context(UUID)',
    'public.ts_w_hook_context(UUID)', 'public.ts_w_hook_result(UUID, TEXT, TEXT, TEXT, TEXT)', 'public.ts_w_forget_token(UUID)',
    'public.ts_w_hook_received(TEXT, TEXT, TEXT, BOOLEAN)', 'public.ts_w_apply_items(UUID, JSONB)', 'public.ts_w_due_checks()',
    'public.ts_w_check_context(UUID)', 'public.ts_w_check_done(UUID, TIMESTAMPTZ)', 'public.ts_w_renew_due()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;

  -- Pages: signed-in people (each function checks who they are).
  FOREACH f IN ARRAY ARRAY[
    'public.ts_project_overview(UUID)', 'sim.ts_project_overview(UUID)', 'public.ts_targets(UUID, UUID)', 'sim.ts_targets(UUID, UUID)',
    'public.ts_link_project(UUID, UUID, TEXT, TEXT, TEXT, BOOLEAN)', 'sim.ts_link_project(UUID, UUID, TEXT, TEXT, TEXT, BOOLEAN)',
    'public.ts_unlink_project(UUID)', 'sim.ts_unlink_project(UUID)', 'public.ts_set_status_map(UUID, JSONB)', 'sim.ts_set_status_map(UUID, JSONB)',
    'public.ts_send_candidates(UUID)', 'sim.ts_send_candidates(UUID)', 'public.ts_send_tasks(UUID, UUID[])', 'sim.ts_send_tasks(UUID, UUID[])',
    'public.ts_unlink_task(UUID)', 'sim.ts_unlink_task(UUID)', 'public.ts_send_again(UUID)', 'sim.ts_send_again(UUID)',
    'public.ts_task_state(UUID)', 'sim.ts_task_state(UUID)', 'public.ts_project_task_links(UUID)', 'sim.ts_project_task_links(UUID)',
    'public.ts_log_list(UUID)', 'sim.ts_log_list(UUID)',
    'public.ts_connections()', 'public.ts_connection_create(TEXT, TEXT, TEXT)', 'public.ts_connection_rename(UUID, TEXT)',
    'public.ts_connection_set_paused(UUID, BOOLEAN)', 'public.ts_connection_remove(UUID)', 'public.ts_sync_now(UUID)',
    'public.ts_connect_begin(UUID)', 'public.ts_connection_can_manage(UUID)', 'public.ts_connection_can_refresh(UUID, UUID)',
    'sim.ts_practice_board(UUID)', 'sim.ts_practice_change(UUID, JSONB)', 'sim.ts_practice_busy_week(UUID)',
    'public.ts_my_projects()', 'sim.ts_my_projects()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $g$;

-- Check
SELECT n.nspname AS schema, count(*) AS ts_functions
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public', 'sim') AND p.proname LIKE 'ts\_%'
 GROUP BY n.nspname ORDER BY 1;
SELECT tgname, tgrelid::regclass FROM pg_trigger WHERE tgname LIKE 'trg_ts_task_%' ORDER BY 2, 1;

DO $$ BEGIN RAISE NOTICE 'v1761_tracker_sync_functions.sql completed'; END $$;
