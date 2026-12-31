-- =============================================================================
-- v1713 — v1369 Offline site and field capture (module 4) — engine and client functions
--
-- Each client function exists in both schemas with the same name: public.field_capture_* (platformDb — Platform
-- and Planner) and sim.field_capture_* (simDb — Simulator), both calling one public.fc_*_impl(p_schema, …).
-- Every call checks: signed in, module 'field_capture' on for the organisation (Step 0), and the reader's access
-- (project for packs and tasks, the record itself for edits). The phone only proposes; the server decides (F5).
--
--   field_capture_config()                         module on?, resolved settings, my offline projects, can I manage
--   field_capture_project_choices()                projects I may keep offline
--   field_capture_set_offline_project(p, on)       add / remove one (limit from settings, F2)
--   field_capture_pack(p)                          one project's offline pack (F2): offline registers + fields,
--                                                  records in the pack window, team, my open tasks, task statuses
--   field_capture_apply(items)                     up to 50 queued changes; each idempotent on client_id:
--                                                  saved | merged | clash | error (F5, F8)
--   field_capture_record_history(kind, id)         Audit tab: capture / sync time, place, device, clash history (F4, F5)
--   field_capture_report_status(app, device, …)    counts only (F6)
--   field_capture_device_list()                    PMO: who has unsynced items, no content (F6)
--   field_capture_settings_get() / _set(…)         organisation settings (F11)
--   field_capture_register_settings_list() / _set(…)  which registers work offline / record location (F1, F4, F11)
--   sim.field_capture_practice_clash(record, field)   Simulator: a scenario-style change for practising a clash (F9)
-- Idempotent. Run after v1712.
-- =============================================================================

-- ── 0. Helpers ───────────────────────────────────────────────────────────────
-- The reader's organisation: Platform / Planner = current account; Simulator = the learner's account (v1711 rule).
CREATE OR REPLACE FUNCTION public.fc_reader_account(p_schema TEXT)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN public.bac_learner_account(auth.uid())
              ELSE public.auth_user_current_account_id() END;
$$;

CREATE OR REPLACE FUNCTION public.fc_app(p_schema TEXT, p_account UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN 'simulator'
              WHEN (SELECT a.product_edition FROM public.accounts a WHERE a.id = p_account) = 'planner' THEN 'planner'
              ELSE 'platform' END;
$$;

CREATE OR REPLACE FUNCTION public.fc_module_on(p_schema TEXT, p_account UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT auth.uid() IS NOT NULL
     AND public.module_available_for('field_capture', public.fc_app(p_schema, p_account), auth.uid(), p_account);
$$;

CREATE OR REPLACE FUNCTION public.fc_settings(p_account UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  WITH d AS (SELECT * FROM public.field_capture_settings WHERE account_id IS NULL LIMIT 1),
       o AS (SELECT * FROM public.field_capture_settings WHERE p_account IS NOT NULL AND account_id = p_account LIMIT 1)
  SELECT jsonb_build_object(
    'max_offline_projects', COALESCE((SELECT max_offline_projects FROM o), (SELECT max_offline_projects FROM d), 5),
    'pack_window_days',     COALESCE((SELECT pack_window_days FROM o), (SELECT pack_window_days FROM d), 90),
    'storage_cap_mb',       COALESCE((SELECT storage_cap_mb FROM o), (SELECT storage_cap_mb FROM d), 500),
    'photos_per_field',     COALESCE((SELECT photos_per_field FROM o), (SELECT photos_per_field FROM d), 10),
    'photos_per_record',    COALESCE((SELECT photos_per_record FROM o), (SELECT photos_per_record FROM d), 20),
    'photo_long_side_px',   COALESCE((SELECT photo_long_side_px FROM o), (SELECT photo_long_side_px FROM d), 1600),
    'clear_after_days',     COALESCE((SELECT clear_after_days FROM o), (SELECT clear_after_days FROM d), 30),
    'source',               CASE WHEN EXISTS (SELECT 1 FROM o) THEN 'organisation' ELSE 'default' END);
$$;

-- A register's switches for one organisation: organisation row, else the register's system default, else off.
CREATE OR REPLACE FUNCTION public.fc_register_flags(p_account UUID, p_register_key TEXT, p_behaviour JSONB)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object('works_offline', s.works_offline, 'record_location', s.record_location, 'source', 'organisation')
       FROM public.field_capture_register_settings s
      WHERE s.account_id = p_account AND s.register_key = p_register_key),
    jsonb_build_object(
      'works_offline', COALESCE((p_behaviour -> 'field_capture' ->> 'works_offline')::BOOLEAN, FALSE),
      'record_location', COALESCE((p_behaviour -> 'field_capture' ->> 'record_location')::BOOLEAN, FALSE),
      'source', 'default'));
$$;

-- JSON value for comparing: JSON null and "" count as empty.
CREATE OR REPLACE FUNCTION public.fc_norm(p JSONB)
RETURNS JSONB
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p IS NULL OR p = 'null'::jsonb OR p = '""'::jsonb THEN NULL ELSE p END;
$$;

-- Project after the usual checks (signed in, on the project, module on). Returns ew_project_info.
CREATE OR REPLACE FUNCTION public.fc_require_project(p_schema TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_id   UUID;
  v_info JSONB;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_id := public.ew_resolve_project(p_schema, p_ref);
  IF v_id IS NULL OR NOT public.ew_can_read(p_schema, v_id) THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;
  v_info := public.ew_project_info(p_schema, v_id);
  IF NOT public.fc_module_on(p_schema, (v_info ->> 'account_id')::UUID) THEN
    RAISE EXCEPTION 'Offline field capture is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  RETURN v_info;
END;
$$;

-- Offline registers usable on one project: system registers and the organisation's own project registers.
CREATE OR REPLACE FUNCTION public.fc_project_registers(p_schema TEXT, p_project UUID, p_account UUID)
RETURNS TABLE (register_id UUID, is_system BOOLEAN, register_key TEXT, label TEXT, status_workflow JSONB,
               record_location BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  RETURN QUERY
  SELECT lr.id, TRUE, lr.register_key::TEXT, lr.label::TEXT, lr.status_workflow,
         (public.fc_register_flags(p_account, lr.register_key, lr.behaviour) ->> 'record_location')::BOOLEAN
    FROM public.local_registers lr
   WHERE lr.is_system_defined AND lr.account_id IS NULL AND lr.is_active AND NOT lr.is_deleted
     AND lr.scope_level = 'project'
     AND (public.fc_register_flags(p_account, lr.register_key, lr.behaviour) ->> 'works_offline')::BOOLEAN;
  IF p_schema = 'sim' THEN
    RETURN QUERY
    SELECT lr.id, FALSE, lr.register_key::TEXT, lr.label::TEXT, lr.status_workflow,
           (public.fc_register_flags(p_account, lr.register_key, lr.behaviour) ->> 'record_location')::BOOLEAN
      FROM sim.local_registers lr
     WHERE lr.account_id = p_account AND lr.is_active AND NOT lr.is_deleted AND lr.scope_level = 'project'
       AND (lr.scope_project_id IS NULL OR lr.scope_project_id = p_project)
       AND (public.fc_register_flags(p_account, lr.register_key, lr.behaviour) ->> 'works_offline')::BOOLEAN;
  ELSE
    RETURN QUERY
    SELECT lr.id, FALSE, lr.register_key::TEXT, lr.label::TEXT, lr.status_workflow,
           (public.fc_register_flags(p_account, lr.register_key, lr.behaviour) ->> 'record_location')::BOOLEAN
      FROM public.local_registers lr
     WHERE lr.account_id = p_account AND NOT lr.is_system_defined AND lr.is_active AND NOT lr.is_deleted
       AND lr.scope_level = 'project' AND (lr.scope_project_id IS NULL OR lr.scope_project_id = p_project)
       AND (public.fc_register_flags(p_account, lr.register_key, lr.behaviour) ->> 'works_offline')::BOOLEAN;
  END IF;
END;
$$;

-- Fields of a register (system registers keep their fields in public, Simulator's own in sim).
CREATE OR REPLACE FUNCTION public.fc_register_fields(p_schema TEXT, p_register UUID, p_is_system BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_schema = 'sim' AND NOT p_is_system THEN
    RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('field_key', f.field_key, 'field_label', f.field_label,
                       'field_type', f.field_type, 'is_required', f.is_required, 'display_order', f.display_order,
                       'dropdown_options', f.dropdown_options, 'field_group', f.field_group,
                       'visible_when', f.visible_when, 'calculation', f.calculation, 'register_id', f.register_id)
                       ORDER BY f.display_order, f.field_key)
                       FROM sim.local_register_fields f WHERE f.register_id = p_register), '[]'::jsonb);
  END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('field_key', f.field_key, 'field_label', f.field_label,
                     'field_type', f.field_type, 'is_required', f.is_required, 'display_order', f.display_order,
                     'dropdown_options', f.dropdown_options, 'field_group', f.field_group,
                     'visible_when', f.visible_when, 'calculation', f.calculation, 'register_id', f.register_id)
                     ORDER BY f.display_order, f.field_key)
                     FROM public.local_register_fields f WHERE f.register_id = p_register), '[]'::jsonb);
END;
$$;

-- Photo limits (F3): every array of photo entries in field_values against the organisation's limits.
CREATE OR REPLACE FUNCTION public.fc_check_photos(p_field_values JSONB, p_account UUID)
RETURNS VOID
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  s       JSONB := public.fc_settings(p_account);
  v_total INT := 0;
  v_n     INT;
  kv      RECORD;
BEGIN
  IF p_field_values IS NULL OR position('photo_id' IN p_field_values::TEXT) = 0 THEN RETURN; END IF;
  FOR kv IN SELECT key, value FROM jsonb_each(p_field_values) LOOP
    IF jsonb_typeof(kv.value) = 'array' AND jsonb_array_length(kv.value) > 0 AND (kv.value -> 0) ? 'photo_id' THEN
      v_n := jsonb_array_length(kv.value);
      IF v_n > (s ->> 'photos_per_field')::INT THEN
        RAISE EXCEPTION 'Too many photos in one field (most allowed: %).', s ->> 'photos_per_field' USING ERRCODE = '22023';
      END IF;
      v_total := v_total + v_n;
    END IF;
  END LOOP;
  IF v_total > (s ->> 'photos_per_record')::INT THEN
    RAISE EXCEPTION 'Too many photos on one record (most allowed: %).', s ->> 'photos_per_record' USING ERRCODE = '22023';
  END IF;
END;
$$;

-- Same limits for records saved online (the normal register form), both schemas.
CREATE OR REPLACE FUNCTION public.fc_photo_limits_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
BEGIN
  IF NEW.field_values IS NULL OR position('photo_id' IN NEW.field_values::TEXT) = 0 THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.field_values IS NOT DISTINCT FROM OLD.field_values THEN RETURN NEW; END IF;
  PERFORM public.fc_check_photos(NEW.field_values,
    CASE WHEN TG_TABLE_SCHEMA = 'sim' THEN public.bac_learner_account(auth.uid())
         ELSE (to_jsonb(NEW) ->> 'account_id')::UUID END);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_fc_photo_limits ON public.local_register_records;
CREATE TRIGGER trg_fc_photo_limits BEFORE INSERT OR UPDATE OF field_values ON public.local_register_records
  FOR EACH ROW EXECUTE FUNCTION public.fc_photo_limits_trigger();
DROP TRIGGER IF EXISTS trg_fc_photo_limits ON sim.local_register_records;
CREATE TRIGGER trg_fc_photo_limits BEFORE INSERT OR UPDATE OF field_values ON sim.local_register_records
  FOR EACH ROW EXECUTE FUNCTION public.fc_photo_limits_trigger();

-- ── 1. Config, project choices, offline projects (F2) ────────────────────────
CREATE OR REPLACE FUNCTION public.fc_offline_projects(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_schema = 'sim' THEN
    RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.project_name,
                       'code', COALESCE(to_jsonb(pp) ->> 'project_code', to_jsonb(pp) ->> 'practice_code'),
                       'added_at', o.added_at) ORDER BY lower(pp.project_name), o.added_at)
                       FROM sim.field_capture_offline_projects o JOIN sim.practice_projects pp ON pp.id = o.practice_project_id
                      WHERE o.user_id = auth.uid() AND pp.id IN (SELECT sim.auth_user_visible_practice_project_ids())), '[]'::jsonb);
  END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.project_name, 'code', p.project_code,
                     'added_at', o.added_at) ORDER BY lower(p.project_name), o.added_at)
                     FROM public.field_capture_offline_projects o JOIN public.projects p ON p.id = o.project_id
                    WHERE o.user_id = public.auth_internal_user_id()
                      AND p.id IN (SELECT public.auth_user_accessible_project_ids())), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_config_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_account UUID;
  v_on      BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_account := public.fc_reader_account(p_schema);
  v_on := v_account IS NOT NULL AND public.fc_module_on(p_schema, v_account);
  RETURN jsonb_build_object(
    'module_on', v_on,
    'app', public.fc_app(p_schema, v_account),
    'settings', public.fc_settings(v_account),
    'offline_projects', CASE WHEN v_on THEN public.fc_offline_projects(p_schema) ELSE '[]'::jsonb END,
    'can_manage', p_schema = 'public' AND v_account IN (SELECT public.auth_user_pmo_admin_account_ids()));
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_project_choices_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF NOT public.fc_module_on(p_schema, public.fc_reader_account(p_schema)) THEN RETURN '[]'::jsonb; END IF;
  IF p_schema = 'sim' THEN
    RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.project_name,
                       'code', COALESCE(to_jsonb(pp) ->> 'project_code', to_jsonb(pp) ->> 'practice_code'))
                       ORDER BY lower(pp.project_name), pp.created_at)
                       FROM (SELECT * FROM sim.practice_projects x
                              WHERE x.id IN (SELECT sim.auth_user_visible_practice_project_ids())
                                AND NOT COALESCE((to_jsonb(x) ->> 'is_deleted')::BOOLEAN, FALSE)
                              ORDER BY lower(x.project_name) LIMIT 300) pp), '[]'::jsonb);
  END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.project_name, 'code', p.project_code)
                     ORDER BY lower(p.project_name), p.created_at)
                     FROM (SELECT * FROM public.projects x
                            WHERE x.id IN (SELECT public.auth_user_accessible_project_ids()) AND NOT COALESCE(x.is_deleted, FALSE)
                            ORDER BY lower(x.project_name) LIMIT 300) p), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_set_offline_project_impl(p_schema TEXT, p_project TEXT, p_on BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.fc_require_project(p_schema, p_project);
  v_id   UUID := (v_info ->> 'id')::UUID;
  v_max  INT := (public.fc_settings(public.fc_reader_account(p_schema)) ->> 'max_offline_projects')::INT;
  v_me   UUID;
  v_n    INT;
BEGIN
  IF p_schema = 'sim' THEN
    IF COALESCE(p_on, FALSE) THEN
      v_n := (SELECT count(*) FROM sim.field_capture_offline_projects WHERE user_id = auth.uid() AND practice_project_id <> v_id);
      IF v_n >= v_max THEN
        RAISE EXCEPTION 'You can keep up to % projects offline. Remove one first.', v_max USING ERRCODE = '22023';
      END IF;
      INSERT INTO sim.field_capture_offline_projects (user_id, practice_project_id) VALUES (auth.uid(), v_id)
      ON CONFLICT DO NOTHING;
    ELSE
      DELETE FROM sim.field_capture_offline_projects WHERE user_id = auth.uid() AND practice_project_id = v_id;
    END IF;
  ELSE
    v_me := public.auth_internal_user_id();
    IF v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
    IF COALESCE(p_on, FALSE) THEN
      v_n := (SELECT count(*) FROM public.field_capture_offline_projects WHERE user_id = v_me AND project_id <> v_id);
      IF v_n >= v_max THEN
        RAISE EXCEPTION 'You can keep up to % projects offline. Remove one first.', v_max USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.field_capture_offline_projects (user_id, project_id) VALUES (v_me, v_id) ON CONFLICT DO NOTHING;
    ELSE
      DELETE FROM public.field_capture_offline_projects WHERE user_id = v_me AND project_id = v_id;
    END IF;
  END IF;
  RETURN public.fc_config_impl(p_schema);
END;
$$;

-- ── 2. Pack (F2) ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fc_pack_impl(p_schema TEXT, p_project TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info    JSONB := public.fc_require_project(p_schema, p_project);
  v_id      UUID := (v_info ->> 'id')::UUID;
  v_account UUID := (v_info ->> 'account_id')::UUID;
  v_set     JSONB := public.fc_settings(v_account);
  v_since   TIMESTAMP := (NOW() - make_interval(days => (v_set ->> 'pack_window_days')::INT))::TIMESTAMP;
  v_me      UUID := public.auth_internal_user_id();
  v_regs    JSONB;
  v_records JSONB;
  v_team    JSONB;
  v_tasks   JSONB;
  v_closed  TEXT[] := ARRAY['closed', 'completed', 'complete', 'done', 'resolved', 'cancelled', 'rejected', 'archived', 'verified'];
BEGIN
  v_regs := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.register_id, 'is_system', r.is_system,
                         'register_key', r.register_key, 'label', r.label, 'status_workflow', r.status_workflow,
                         'record_location', r.record_location,
                         'fields', public.fc_register_fields(p_schema, r.register_id, r.is_system))
                         ORDER BY lower(r.label))
                         FROM public.fc_project_registers(p_schema, v_id, v_account) r), '[]'::jsonb);

  IF p_schema = 'sim' THEN
    v_records := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'register_id', x.register_id,
                    'is_system', x.is_system_register, 'display_id', x.display_id, 'title', x.title,
                    'description', x.description, 'status', x.status, 'field_values', x.field_values,
                    'signoff_state', x.signoff_state, 'created_at', x.created_at, 'updated_at', x.updated_at))
                    FROM (SELECT r.* FROM sim.local_register_records r
                           WHERE r.record_project_id = v_id AND NOT r.is_deleted
                             AND r.register_id IN (SELECT pr.register_id FROM public.fc_project_registers('sim', v_id, v_account) pr)
                             AND (r.updated_at >= v_since OR NOT (lower(COALESCE(r.status, '')) = ANY (v_closed)))
                           ORDER BY r.updated_at DESC LIMIT 2000) x), '[]'::jsonb);
    v_team := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.uid, 'name', public.bac_auth_name(t.uid)) ORDER BY public.bac_auth_name(t.uid))
                FROM (SELECT DISTINCT m.user_id AS uid FROM sim.practice_project_memberships m
                       WHERE m.practice_project_id = v_id AND COALESCE(m.is_active, TRUE)
                      UNION SELECT (v_info ->> 'owner_auth_id')::UUID) t WHERE t.uid IS NOT NULL), '[]'::jsonb);
    v_tasks := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'task_code', t.task_code, 'task_name', t.task_name,
                    'status_id', t.status_id, 'percentage_complete', t.percentage_complete, 'due_date', t.due_date,
                    'planned_end_date', t.planned_end_date, 'updated_at', t.updated_at) ORDER BY lower(t.task_name), t.created_at)
                FROM sim.tasks t LEFT JOIN public.task_statuses ts ON ts.id = t.status_id
               WHERE t.practice_project_id = v_id AND NOT COALESCE(t.is_deleted, FALSE)
                 AND NOT COALESCE(ts.is_final_status, FALSE)
                 AND (t.assigned_to_user_id = v_me OR (t.assigned_to_user_id IS NULL AND public.ew_can_manage('sim', v_id)))), '[]'::jsonb);
  ELSE
    v_records := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'register_id', x.register_id,
                    'is_system', NULL, 'display_id', x.display_id, 'title', x.title,
                    'description', x.description, 'status', x.status, 'field_values', x.field_values,
                    'signoff_state', x.signoff_state, 'record_status', x.record_status,
                    'created_at', x.created_at, 'updated_at', x.updated_at))
                    FROM (SELECT r.* FROM public.local_register_records r
                           WHERE COALESCE(r.record_project_id, r.project_id) = v_id AND NOT r.is_deleted
                             AND r.register_id IN (SELECT pr.register_id FROM public.fc_project_registers('public', v_id, v_account) pr)
                             AND (r.updated_at >= v_since OR NOT (lower(COALESCE(r.status, '')) = ANY (v_closed)))
                           ORDER BY r.updated_at DESC LIMIT 2000) x), '[]'::jsonb);
    v_team := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', COALESCE(NULLIF(btrim(u.full_name), ''), u.email))
                ORDER BY lower(COALESCE(NULLIF(btrim(u.full_name), ''), u.email)))
                FROM public.users u
               WHERE u.id IN (SELECT ur.user_id FROM public.user_roles ur
                               WHERE ur.project_id = v_id AND ur.is_active AND NOT COALESCE(ur.is_deleted, FALSE)
                              UNION SELECT pm.user_id FROM public.project_memberships pm
                               WHERE pm.project_id = v_id AND COALESCE(pm.is_active, TRUE))
                 AND NOT COALESCE(u.is_deleted, FALSE)), '[]'::jsonb);
    v_tasks := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'task_code', t.task_code, 'task_name', t.task_name,
                    'status_id', t.status_id, 'percentage_complete', t.percentage_complete, 'due_date', t.due_date,
                    'planned_end_date', t.planned_end_date, 'updated_at', t.updated_at) ORDER BY lower(t.task_name), t.created_at)
                FROM public.tasks t LEFT JOIN public.task_statuses ts ON ts.id = t.status_id
               WHERE t.project_id = v_id AND NOT COALESCE(t.is_deleted, FALSE) AND t.assigned_to_user_id = v_me
                 AND NOT COALESCE(ts.is_final_status, FALSE)), '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object(
    'project', jsonb_build_object('id', v_id, 'name', v_info ->> 'name', 'code', v_info ->> 'code', 'app', v_info ->> 'app'),
    'settings', v_set,
    'registers', v_regs,
    'records', v_records,
    'team', v_team,
    'tasks', v_tasks,
    'task_statuses', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'code', s.status_code, 'name', s.status_name,
                         'is_final', COALESCE(s.is_final_status, FALSE)) ORDER BY s.status_order)
                         FROM public.task_statuses s WHERE NOT COALESCE(s.is_deleted, FALSE) AND COALESCE(s.is_active, TRUE)), '[]'::jsonb),
    'generated_at', NOW());
END;
$$;

-- ── 3. Apply queued changes (F5, F8) ─────────────────────────────────────────
-- One register record change. p_item: { client_id, kind, record_id, register_id, is_system, project_id,
--   base_updated_at, base: {title?, description?, status?, field_values: {k: v}}, values: { same shape },
--   resolved: [{ field, server, mine, chosen }], captured_at, location: {lat, lng, accuracy_m}, device_label }
CREATE OR REPLACE FUNCTION public.fc_apply_register(p_schema TEXT, p_item JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_kind     TEXT := p_item ->> 'kind';
  v_client   UUID := (p_item ->> 'client_id')::UUID;
  v_rec_id   UUID := (p_item ->> 'record_id')::UUID;
  v_values   JSONB := COALESCE(p_item -> 'values', '{}'::jsonb);
  v_base     JSONB := COALESCE(p_item -> 'base', '{}'::jsonb);
  v_me       UUID := public.auth_internal_user_id();
  v_info     JSONB;
  v_project  UUID;
  v_account  UUID;
  v_reg      JSONB;
  v_cur      JSONB;
  v_fv       JSONB;
  v_patch    JSONB := '{}'::jsonb;
  v_clashes  JSONB := '[]'::jsonb;
  v_merged   BOOLEAN := FALSE;
  v_resolved JSONB := COALESCE(p_item -> 'resolved', '[]'::jsonb);
  v_display  TEXT;
  v_result   TEXT;
  k          TEXT;
  v_server   JSONB;
  v_mine     JSONB;
  v_was      JSONB;
  v_status   TEXT;
BEGIN
  IF v_rec_id IS NULL THEN RAISE EXCEPTION 'Record id missing.' USING ERRCODE = '22023'; END IF;

  IF v_kind = 'register_create' THEN
    v_info := public.fc_require_project(p_schema, p_item ->> 'project_id');
    v_project := (v_info ->> 'id')::UUID;
    v_account := (v_info ->> 'account_id')::UUID;
    v_reg := (SELECT to_jsonb(r) FROM public.fc_project_registers(p_schema, v_project, v_account) r
               WHERE r.register_id = (p_item ->> 'register_id')::UUID LIMIT 1);
    IF v_reg IS NULL THEN
      RAISE EXCEPTION 'This register does not work offline for this project.' USING ERRCODE = '42501';
    END IF;
    IF NULLIF(btrim(COALESCE(v_values ->> 'title', '')), '') IS NULL THEN
      RAISE EXCEPTION 'A title is needed.' USING ERRCODE = '22023';
    END IF;
    v_fv := COALESCE(v_values -> 'field_values', '{}'::jsonb);
    PERFORM public.fc_check_photos(v_fv, v_account);
    v_status := COALESCE(NULLIF(v_values ->> 'status', ''), v_reg -> 'status_workflow' -> 0 ->> 'key', 'open');
    IF p_schema = 'sim' THEN
      IF EXISTS (SELECT 1 FROM sim.local_register_records WHERE id = v_rec_id) THEN
        RAISE EXCEPTION 'A record with this id already exists.' USING ERRCODE = '23505';
      END IF;
      INSERT INTO sim.local_register_records (id, register_id, is_system_register, display_id, title, description, status,
                                              field_values, record_project_id, created_by, updated_by)
      VALUES (v_rec_id, (v_reg ->> 'register_id')::UUID, (v_reg ->> 'is_system')::BOOLEAN, '', left(v_values ->> 'title', 255), v_values ->> 'description',
              v_status, v_fv, v_project, v_me, v_me);
      v_display := (SELECT display_id FROM sim.local_register_records WHERE id = v_rec_id);
    ELSE
      IF EXISTS (SELECT 1 FROM public.local_register_records WHERE id = v_rec_id) THEN
        RAISE EXCEPTION 'A record with this id already exists.' USING ERRCODE = '23505';
      END IF;
      INSERT INTO public.local_register_records (id, register_id, display_id, account_id, project_id, record_project_id,
                                                 title, description, status, field_values, created_by, updated_by)
      VALUES (v_rec_id, (v_reg ->> 'register_id')::UUID, '', v_account, v_project, v_project, left(v_values ->> 'title', 255),
              v_values ->> 'description', v_status, v_fv, v_me, v_me);
      v_display := (SELECT display_id FROM public.local_register_records WHERE id = v_rec_id);
    END IF;
    v_result := 'saved';
  ELSE
    -- register_edit: the record must still be readable and editable by this person.
    IF p_schema = 'sim' THEN
      IF NOT sim.auth_user_can_access_local_register_record(v_rec_id) THEN
        RAISE EXCEPTION 'Record not found.' USING ERRCODE = 'P0002';
      END IF;
      v_cur := (SELECT to_jsonb(r) FROM sim.local_register_records r WHERE r.id = v_rec_id FOR UPDATE);
    ELSE
      IF NOT public.auth_user_can_access_local_register_record(v_rec_id) THEN
        RAISE EXCEPTION 'Record not found.' USING ERRCODE = 'P0002';
      END IF;
      v_cur := (SELECT to_jsonb(r) FROM public.local_register_records r WHERE r.id = v_rec_id FOR UPDATE);
    END IF;
    v_project := (v_cur ->> 'record_project_id')::UUID;
    IF p_schema = 'public' THEN v_project := COALESCE(v_project, (v_cur ->> 'project_id')::UUID); END IF;
    v_info := public.fc_require_project(p_schema, v_project::TEXT);
    v_account := (v_info ->> 'account_id')::UUID;
    IF NOT EXISTS (SELECT 1 FROM public.fc_project_registers(p_schema, v_project, v_account) r
                    WHERE r.register_id = (v_cur ->> 'register_id')::UUID) THEN
      RAISE EXCEPTION 'This register does not work offline for this project.' USING ERRCODE = '42501';
    END IF;
    IF COALESCE(v_cur ->> 'signoff_state', 'none') <> 'none' THEN
      RAISE EXCEPTION 'This record is locked for sign-off and cannot be changed.' USING ERRCODE = '42501';
    END IF;
    IF v_cur ->> 'record_status' = 'unauthorised' THEN
      RAISE EXCEPTION 'This record is waiting for approval and cannot be changed.' USING ERRCODE = '42501';
    END IF;
    v_fv := COALESCE(v_cur -> 'field_values', '{}'::jsonb);

    -- Top-level fields.
    FOREACH k IN ARRAY ARRAY['title', 'description', 'status'] LOOP
      IF v_values ? k THEN
        v_server := public.fc_norm(v_cur -> k);
        v_mine := public.fc_norm(v_values -> k);
        v_was := public.fc_norm(v_base -> k);
        IF v_server IS NOT DISTINCT FROM v_was THEN
          v_patch := v_patch || jsonb_build_object(k, v_values -> k);
        ELSIF v_server IS DISTINCT FROM v_mine THEN
          v_clashes := v_clashes || jsonb_build_array(jsonb_build_object('field', k, 'server', v_cur -> k, 'mine', v_values -> k));
        END IF;
      END IF;
    END LOOP;
    -- Fields of the register.
    FOR k IN SELECT jsonb_object_keys(COALESCE(v_values -> 'field_values', '{}'::jsonb)) LOOP
      v_server := public.fc_norm(v_fv -> k);
      v_mine := public.fc_norm(v_values -> 'field_values' -> k);
      v_was := public.fc_norm(v_base -> 'field_values' -> k);
      IF v_server IS NOT DISTINCT FROM v_was THEN
        v_fv := v_fv || jsonb_build_object(k, v_values -> 'field_values' -> k);
      ELSIF v_server IS DISTINCT FROM v_mine THEN
        v_clashes := v_clashes || jsonb_build_array(jsonb_build_object('field', 'field_values.' || k,
                                                     'server', v_fv -> k, 'mine', v_values -> 'field_values' -> k));
      END IF;
    END LOOP;

    IF jsonb_array_length(v_clashes) > 0 THEN
      -- Nothing is saved for this record until the person chooses (F5).
      RETURN jsonb_build_object('client_id', v_client, 'result', 'clash', 'record_id', v_rec_id,
                                'clashes', v_clashes, 'server_updated_at', v_cur ->> 'updated_at');
    END IF;
    IF v_patch ? 'title' AND NULLIF(btrim(COALESCE(v_patch ->> 'title', '')), '') IS NULL THEN
      RAISE EXCEPTION 'A title is needed.' USING ERRCODE = '22023';
    END IF;
    PERFORM public.fc_check_photos(v_fv, v_account);
    v_merged := (p_item ->> 'base_updated_at') IS NOT NULL
                AND (v_cur ->> 'updated_at')::TIMESTAMP > (p_item ->> 'base_updated_at')::TIMESTAMP;
    IF p_schema = 'sim' THEN
      UPDATE sim.local_register_records r
         SET title = COALESCE(left(v_patch ->> 'title', 255), r.title),
             description = CASE WHEN v_patch ? 'description' THEN v_patch ->> 'description' ELSE r.description END,
             status = COALESCE(NULLIF(v_patch ->> 'status', ''), r.status),
             field_values = v_fv, updated_by = v_me, updated_at = NOW()
       WHERE r.id = v_rec_id;
      v_display := v_cur ->> 'display_id';
    ELSE
      UPDATE public.local_register_records r
         SET title = COALESCE(left(v_patch ->> 'title', 255), r.title),
             description = CASE WHEN v_patch ? 'description' THEN v_patch ->> 'description' ELSE r.description END,
             status = COALESCE(NULLIF(v_patch ->> 'status', ''), r.status),
             field_values = v_fv, updated_by = v_me, updated_at = NOW()
       WHERE r.id = v_rec_id;
      v_display := v_cur ->> 'display_id';
    END IF;
    v_result := CASE WHEN jsonb_array_length(v_resolved) > 0 THEN 'clash_resolved'
                     WHEN v_merged THEN 'merged' ELSE 'saved' END;
  END IF;

  IF p_schema = 'sim' THEN
    INSERT INTO sim.field_capture_meta (record_kind, record_id, practice_project_id, client_id, action, captured_at,
                                        lat, lng, accuracy_m, device_label, user_id)
    VALUES ('register', v_rec_id, v_project, v_client, CASE WHEN v_kind = 'register_create' THEN 'created' ELSE 'edited' END,
            (p_item ->> 'captured_at')::TIMESTAMPTZ, (p_item -> 'location' ->> 'lat')::NUMERIC,
            (p_item -> 'location' ->> 'lng')::NUMERIC, (p_item -> 'location' ->> 'accuracy_m')::NUMERIC,
            left(p_item ->> 'device_label', 100), auth.uid());
  ELSE
    INSERT INTO public.field_capture_meta (record_kind, record_id, project_id, account_id, client_id, action, captured_at,
                                           lat, lng, accuracy_m, device_label, user_id)
    VALUES ('register', v_rec_id, v_project, v_account, v_client, CASE WHEN v_kind = 'register_create' THEN 'created' ELSE 'edited' END,
            (p_item ->> 'captured_at')::TIMESTAMPTZ, (p_item -> 'location' ->> 'lat')::NUMERIC,
            (p_item -> 'location' ->> 'lng')::NUMERIC, (p_item -> 'location' ->> 'accuracy_m')::NUMERIC,
            left(p_item ->> 'device_label', 100), v_me);
  END IF;
  RETURN jsonb_build_object('client_id', v_client, 'result', v_result, 'record_id', v_rec_id, 'display_id', v_display,
                            'project_id', v_project, 'account_id', v_account, 'clash_fields', v_resolved);
END;
$$;

-- One task update (F8): status and % complete of my own open task, plus an optional note with photos.
-- p_item: { client_id, kind: 'task_update', task_id, base: {status_id, percentage_complete}, values: { same },
--   note, photos: [...], resolved, captured_at, location, device_label }
CREATE OR REPLACE FUNCTION public.fc_apply_task(p_schema TEXT, p_item JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_client   UUID := (p_item ->> 'client_id')::UUID;
  v_task     UUID := (p_item ->> 'task_id')::UUID;
  v_values   JSONB := COALESCE(p_item -> 'values', '{}'::jsonb);
  v_base     JSONB := COALESCE(p_item -> 'base', '{}'::jsonb);
  v_photos   JSONB := COALESCE(p_item -> 'photos', '[]'::jsonb);
  v_note     TEXT := NULLIF(btrim(COALESCE(p_item ->> 'note', '')), '');
  v_resolved JSONB := COALESCE(p_item -> 'resolved', '[]'::jsonb);
  v_me       UUID := public.auth_internal_user_id();
  v_cur      JSONB;
  v_project  UUID;
  v_info     JSONB;
  v_account  UUID;
  v_patch    JSONB := '{}'::jsonb;
  v_clashes  JSONB := '[]'::jsonb;
  v_set      JSONB;
  k          TEXT;
  v_result   TEXT;
BEGIN
  IF v_task IS NULL THEN RAISE EXCEPTION 'Task id missing.' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_values) x WHERE x NOT IN ('status_id', 'percentage_complete')) THEN
    RAISE EXCEPTION 'Only status and %% complete can be changed offline. Editing the schedule needs a connection.' USING ERRCODE = '42501';
  END IF;
  IF p_schema = 'sim' THEN
    v_cur := (SELECT to_jsonb(t) FROM sim.tasks t WHERE t.id = v_task AND NOT COALESCE(t.is_deleted, FALSE) FOR UPDATE);
    v_project := (v_cur ->> 'practice_project_id')::UUID;
  ELSE
    v_cur := (SELECT to_jsonb(t) FROM public.tasks t WHERE t.id = v_task AND NOT COALESCE(t.is_deleted, FALSE) FOR UPDATE);
    v_project := (v_cur ->> 'project_id')::UUID;
  END IF;
  IF v_cur IS NULL OR v_project IS NULL OR NOT public.ew_can_read(p_schema, v_project) THEN
    RAISE EXCEPTION 'Task not found.' USING ERRCODE = 'P0002';
  END IF;
  v_info := public.fc_require_project(p_schema, v_project::TEXT);
  v_account := (v_info ->> 'account_id')::UUID;
  IF NOT ((v_cur ->> 'assigned_to_user_id')::UUID IS NOT DISTINCT FROM v_me
          OR (p_schema = 'sim' AND v_cur ->> 'assigned_to_user_id' IS NULL AND public.ew_can_manage('sim', v_project))) THEN
    RAISE EXCEPTION 'You can update only tasks assigned to you.' USING ERRCODE = '42501';
  END IF;
  IF v_values ? 'status_id' AND NOT EXISTS (SELECT 1 FROM public.task_statuses s WHERE s.id = (v_values ->> 'status_id')::UUID) THEN
    RAISE EXCEPTION 'Unknown task status.' USING ERRCODE = '22023';
  END IF;
  IF v_values ? 'percentage_complete' AND ((v_values ->> 'percentage_complete')::NUMERIC < 0 OR (v_values ->> 'percentage_complete')::NUMERIC > 100) THEN
    RAISE EXCEPTION '%% complete must be 0 to 100.' USING ERRCODE = '22023';
  END IF;
  v_set := public.fc_settings(v_account);
  IF jsonb_typeof(v_photos) <> 'array' OR jsonb_array_length(v_photos) > (v_set ->> 'photos_per_field')::INT THEN
    RAISE EXCEPTION 'Too many photos on one note (most allowed: %).', v_set ->> 'photos_per_field' USING ERRCODE = '22023';
  END IF;

  FOR k IN SELECT jsonb_object_keys(v_values) LOOP
    IF public.fc_norm(v_cur -> k) IS NOT DISTINCT FROM public.fc_norm(v_base -> k)
       OR (k = 'percentage_complete' AND (v_cur ->> k)::NUMERIC IS NOT DISTINCT FROM (v_base ->> k)::NUMERIC) THEN
      v_patch := v_patch || jsonb_build_object(k, v_values -> k);
    ELSIF NOT (public.fc_norm(v_cur -> k) IS NOT DISTINCT FROM public.fc_norm(v_values -> k)
               OR (k = 'percentage_complete' AND (v_cur ->> k)::NUMERIC IS NOT DISTINCT FROM (v_values ->> k)::NUMERIC)) THEN
      v_clashes := v_clashes || jsonb_build_array(jsonb_build_object('field', k, 'server', v_cur -> k, 'mine', v_values -> k));
    END IF;
  END LOOP;
  IF jsonb_array_length(v_clashes) > 0 THEN
    RETURN jsonb_build_object('client_id', v_client, 'result', 'clash', 'task_id', v_task, 'clashes', v_clashes,
                              'server_updated_at', v_cur ->> 'updated_at');
  END IF;

  IF v_patch <> '{}'::jsonb THEN
    IF p_schema = 'sim' THEN
      UPDATE sim.tasks t
         SET status_id = CASE WHEN v_patch ? 'status_id' THEN (v_patch ->> 'status_id')::UUID ELSE t.status_id END,
             percentage_complete = CASE WHEN v_patch ? 'percentage_complete' THEN (v_patch ->> 'percentage_complete')::NUMERIC ELSE t.percentage_complete END,
             updated_by = v_me, updated_at = NOW()
       WHERE t.id = v_task;
    ELSE
      UPDATE public.tasks t
         SET status_id = CASE WHEN v_patch ? 'status_id' THEN (v_patch ->> 'status_id')::UUID ELSE t.status_id END,
             percentage_complete = CASE WHEN v_patch ? 'percentage_complete' THEN (v_patch ->> 'percentage_complete')::NUMERIC ELSE t.percentage_complete END,
             updated_by = v_me, updated_at = NOW()
       WHERE t.id = v_task;
    END IF;
  END IF;
  IF v_note IS NOT NULL OR jsonb_array_length(v_photos) > 0 THEN
    IF p_schema = 'sim' THEN
      INSERT INTO sim.task_progress_notes (task_id, practice_project_id, note, photos, created_by)
      VALUES (v_task, v_project, left(v_note, 4000), v_photos, v_me);
    ELSE
      INSERT INTO public.task_progress_notes (task_id, project_id, note, photos, created_by)
      VALUES (v_task, v_project, left(v_note, 4000), v_photos, v_me);
    END IF;
  END IF;
  v_result := CASE WHEN jsonb_array_length(v_resolved) > 0 THEN 'clash_resolved'
                   WHEN (p_item ->> 'base_updated_at') IS NOT NULL
                        AND (v_cur ->> 'updated_at')::TIMESTAMP > (p_item ->> 'base_updated_at')::TIMESTAMP THEN 'merged'
                   ELSE 'saved' END;
  IF p_schema = 'sim' THEN
    INSERT INTO sim.field_capture_meta (record_kind, record_id, practice_project_id, client_id, action, captured_at,
                                        lat, lng, accuracy_m, device_label, user_id)
    VALUES ('task', v_task, v_project, v_client, 'updated', (p_item ->> 'captured_at')::TIMESTAMPTZ,
            (p_item -> 'location' ->> 'lat')::NUMERIC, (p_item -> 'location' ->> 'lng')::NUMERIC,
            (p_item -> 'location' ->> 'accuracy_m')::NUMERIC, left(p_item ->> 'device_label', 100), auth.uid());
  ELSE
    INSERT INTO public.field_capture_meta (record_kind, record_id, project_id, account_id, client_id, action, captured_at,
                                           lat, lng, accuracy_m, device_label, user_id)
    VALUES ('task', v_task, v_project, v_account, v_client, 'updated', (p_item ->> 'captured_at')::TIMESTAMPTZ,
            (p_item -> 'location' ->> 'lat')::NUMERIC, (p_item -> 'location' ->> 'lng')::NUMERIC,
            (p_item -> 'location' ->> 'accuracy_m')::NUMERIC, left(p_item ->> 'device_label', 100), v_me);
  END IF;
  RETURN jsonb_build_object('client_id', v_client, 'result', v_result, 'task_id', v_task, 'project_id', v_project,
                            'account_id', v_account, 'clash_fields', v_resolved);
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_apply_impl(p_schema TEXT, p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_out    JSONB := '[]'::jsonb;
  v_item   JSONB;
  v_client UUID;
  v_prev   JSONB;
  v_res    JSONB;
  v_kind   TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Nothing to sync.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Send at most 50 changes at a time.' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item ->> 'kind';
    BEGIN
      v_client := (v_item ->> 'client_id')::UUID;
      IF v_client IS NULL THEN RAISE EXCEPTION 'Change id missing.' USING ERRCODE = '22023'; END IF;
      -- Sent before: return the first answer, change nothing (idempotent).
      IF p_schema = 'sim' THEN
        v_prev := (SELECT c.response FROM sim.field_capture_changes c WHERE c.client_id = v_client);
      ELSE
        v_prev := (SELECT c.response FROM public.field_capture_changes c WHERE c.client_id = v_client);
      END IF;
      IF v_prev IS NOT NULL THEN
        v_out := v_out || jsonb_build_array(v_prev || jsonb_build_object('repeat', TRUE));
        CONTINUE;
      END IF;
      IF v_kind IN ('register_create', 'register_edit') THEN
        v_res := public.fc_apply_register(p_schema, v_item);
      ELSIF v_kind = 'task_update' THEN
        v_res := public.fc_apply_task(p_schema, v_item);
      ELSE
        RAISE EXCEPTION 'Unknown change kind.' USING ERRCODE = '22023';
      END IF;
      IF v_res ->> 'result' <> 'clash' THEN
        IF p_schema = 'sim' THEN
          INSERT INTO sim.field_capture_changes (client_id, user_id, practice_project_id, record_kind, record_id, result, clash_fields, response)
          VALUES (v_client, auth.uid(), (v_res ->> 'project_id')::UUID,
                  CASE WHEN v_kind = 'task_update' THEN 'task' ELSE 'register' END,
                  COALESCE((v_res ->> 'record_id')::UUID, (v_res ->> 'task_id')::UUID), v_res ->> 'result',
                  COALESCE(v_res -> 'clash_fields', '[]'::jsonb), v_res - 'clash_fields' - 'account_id');
        ELSE
          INSERT INTO public.field_capture_changes (client_id, user_id, account_id, record_kind, record_id, result, clash_fields, response)
          VALUES (v_client, public.auth_internal_user_id(), (v_res ->> 'account_id')::UUID,
                  CASE WHEN v_kind = 'task_update' THEN 'task' ELSE 'register' END,
                  COALESCE((v_res ->> 'record_id')::UUID, (v_res ->> 'task_id')::UUID), v_res ->> 'result',
                  COALESCE(v_res -> 'clash_fields', '[]'::jsonb), v_res - 'clash_fields' - 'account_id');
        END IF;
      END IF;
      v_out := v_out || jsonb_build_array(v_res - 'clash_fields' - 'account_id');
    EXCEPTION WHEN OTHERS THEN
      -- This item's writes are undone; the rest of the batch carries on.
      v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_item ->> 'client_id', 'result', 'error',
                                                             'message', SQLERRM));
    END;
  END LOOP;
  RETURN jsonb_build_object('results', v_out, 'synced_at', NOW());
END;
$$;

-- ── 4. Audit tab history (F4, F5) ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fc_record_history_impl(p_schema TEXT, p_kind TEXT, p_record UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_project UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_kind = 'register' THEN
    IF (p_schema = 'sim' AND NOT sim.auth_user_can_access_local_register_record(p_record))
       OR (p_schema = 'public' AND NOT public.auth_user_can_access_local_register_record(p_record)) THEN
      RAISE EXCEPTION 'Record not found.' USING ERRCODE = 'P0002';
    END IF;
  ELSIF p_kind = 'task' THEN
    IF p_schema = 'sim' THEN
      v_project := (SELECT t.practice_project_id FROM sim.tasks t WHERE t.id = p_record);
    ELSE
      v_project := (SELECT t.project_id FROM public.tasks t WHERE t.id = p_record);
    END IF;
    IF NOT public.ew_can_read(p_schema, v_project) THEN RAISE EXCEPTION 'Task not found.' USING ERRCODE = 'P0002'; END IF;
  ELSE
    RAISE EXCEPTION 'Unknown record kind.' USING ERRCODE = '22023';
  END IF;
  IF p_schema = 'sim' THEN
    RETURN jsonb_build_object(
      'captures', COALESCE((SELECT jsonb_agg(jsonb_build_object('action', m.action, 'captured_at', m.captured_at,
                     'synced_at', m.synced_at, 'lat', m.lat, 'lng', m.lng, 'accuracy_m', m.accuracy_m,
                     'device_label', m.device_label, 'by', public.bac_auth_name(m.user_id)) ORDER BY m.synced_at)
                     FROM sim.field_capture_meta m WHERE m.record_kind = p_kind AND m.record_id = p_record), '[]'::jsonb),
      'clashes', COALESCE((SELECT jsonb_agg(jsonb_build_object('at', c.created_at, 'by', public.bac_auth_name(c.user_id),
                     'fields', c.clash_fields) ORDER BY c.created_at)
                     FROM sim.field_capture_changes c WHERE c.record_kind = p_kind AND c.record_id = p_record
                      AND c.result = 'clash_resolved'), '[]'::jsonb));
  END IF;
  RETURN jsonb_build_object(
    'captures', COALESCE((SELECT jsonb_agg(jsonb_build_object('action', m.action, 'captured_at', m.captured_at,
                   'synced_at', m.synced_at, 'lat', m.lat, 'lng', m.lng, 'accuracy_m', m.accuracy_m,
                   'device_label', m.device_label, 'by', public.bac_user_name(m.user_id)) ORDER BY m.synced_at)
                   FROM public.field_capture_meta m WHERE m.record_kind = p_kind AND m.record_id = p_record), '[]'::jsonb),
    'clashes', COALESCE((SELECT jsonb_agg(jsonb_build_object('at', c.created_at, 'by', public.bac_user_name(c.user_id),
                   'fields', c.clash_fields) ORDER BY c.created_at)
                   FROM public.field_capture_changes c WHERE c.record_kind = p_kind AND c.record_id = p_record
                    AND c.result = 'clash_resolved'), '[]'::jsonb));
END;
$$;

-- ── 5. Device status and the PMO view (F6) ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.fc_report_status_impl(p_app TEXT, p_device UUID, p_label TEXT, p_waiting INT,
                                                        p_attention INT, p_oldest TIMESTAMPTZ, p_pack_bytes BIGINT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_app NOT IN ('platform', 'simulator', 'planner') OR p_device IS NULL THEN
    RAISE EXCEPTION 'Unknown app or device.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.field_capture_device_status (auth_user_id, app, device_id, device_label, waiting_count, attention_count,
                                                  oldest_waiting_at, pack_bytes, last_sync_at)
  VALUES (auth.uid(), p_app, p_device, left(p_label, 100), GREATEST(COALESCE(p_waiting, 0), 0),
          GREATEST(COALESCE(p_attention, 0), 0), p_oldest, GREATEST(COALESCE(p_pack_bytes, 0), 0), NOW())
  ON CONFLICT (auth_user_id, app, device_id) DO UPDATE
    SET device_label = EXCLUDED.device_label, waiting_count = EXCLUDED.waiting_count,
        attention_count = EXCLUDED.attention_count, oldest_waiting_at = EXCLUDED.oldest_waiting_at,
        pack_bytes = EXCLUDED.pack_bytes, last_sync_at = NOW();
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_device_list_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.fc_reader_account(p_schema);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_schema = 'sim' THEN
    -- A learner sees their own practice devices.
    RETURN jsonb_build_object('rows', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', public.bac_auth_name(d.auth_user_id),
             'app', d.app, 'device_label', d.device_label, 'waiting', d.waiting_count, 'attention', d.attention_count,
             'oldest_waiting_at', d.oldest_waiting_at, 'last_sync_at', d.last_sync_at) ORDER BY d.last_sync_at DESC)
             FROM public.field_capture_device_status d WHERE d.auth_user_id = auth.uid() AND d.app = 'simulator'), '[]'::jsonb));
  END IF;
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE EXCEPTION 'Only a PMO admin can see offline devices.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('rows', COALESCE((SELECT jsonb_agg(jsonb_build_object(
           'name', COALESCE(NULLIF(btrim(u.full_name), ''), u.email), 'app', d.app, 'device_label', d.device_label,
           'waiting', d.waiting_count, 'attention', d.attention_count, 'oldest_waiting_at', d.oldest_waiting_at,
           'last_sync_at', d.last_sync_at)
           ORDER BY lower(COALESCE(NULLIF(btrim(u.full_name), ''), u.email)), d.last_sync_at DESC)
           FROM public.field_capture_device_status d
           JOIN public.users u ON u.auth_user_id = d.auth_user_id
          WHERE d.app IN ('platform', 'planner') AND u.id IN (SELECT public.bac_org_member_ids(v_account))), '[]'::jsonb));
END;
$$;

-- ── 6. Settings (F11) ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fc_settings_get_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_account := public.fc_reader_account(p_schema);
  RETURN jsonb_build_object(
    'defaults', public.fc_settings(NULL),
    'effective', public.fc_settings(v_account),
    'organisation', (SELECT to_jsonb(s) || jsonb_build_object('updated_by_name', public.bac_user_name(s.updated_by))
                       FROM public.field_capture_settings s WHERE p_schema = 'public' AND v_account IS NOT NULL AND s.account_id = v_account),
    'can_edit', p_schema = 'public' AND v_account IN (SELECT public.auth_user_pmo_admin_account_ids()));
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_settings_set_impl(p JSONB, p_inherit BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
  v_me      UUID := public.auth_internal_user_id();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE EXCEPTION 'Only a PMO admin can change these settings.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_inherit, FALSE) THEN
    DELETE FROM public.field_capture_settings WHERE account_id = v_account;
  ELSE
    -- Ranges are the table's CHECK constraints; a value out of range fails with the constraint's message.
    INSERT INTO public.field_capture_settings (account_id, max_offline_projects, pack_window_days, storage_cap_mb,
                                               photos_per_field, photos_per_record, photo_long_side_px, clear_after_days, updated_by)
    VALUES (v_account, (p ->> 'max_offline_projects')::INT, (p ->> 'pack_window_days')::INT, (p ->> 'storage_cap_mb')::INT,
            (p ->> 'photos_per_field')::INT, (p ->> 'photos_per_record')::INT, (p ->> 'photo_long_side_px')::INT,
            (p ->> 'clear_after_days')::INT, v_me)
    ON CONFLICT ((COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid))) DO UPDATE
      SET max_offline_projects = EXCLUDED.max_offline_projects, pack_window_days = EXCLUDED.pack_window_days,
          storage_cap_mb = EXCLUDED.storage_cap_mb, photos_per_field = EXCLUDED.photos_per_field,
          photos_per_record = EXCLUDED.photos_per_record, photo_long_side_px = EXCLUDED.photo_long_side_px,
          clear_after_days = EXCLUDED.clear_after_days, updated_by = EXCLUDED.updated_by, updated_at = NOW();
  END IF;
  RETURN public.fc_settings_get_impl('public');
END;
$$;

-- Registers a PMO admin can switch: every project-level system register and the organisation's own registers.
CREATE OR REPLACE FUNCTION public.fc_register_settings_list_impl()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE EXCEPTION 'Only a PMO admin can see these settings.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('rows', COALESCE((SELECT jsonb_agg(x ORDER BY lower(x ->> 'label'), x ->> 'register_key')
    FROM (SELECT DISTINCT ON (lr.register_key)
                 jsonb_build_object('register_key', lr.register_key, 'label', lr.label, 'is_system', lr.is_system_defined,
                   'works_offline', (public.fc_register_flags(v_account, lr.register_key, lr.behaviour) ->> 'works_offline')::BOOLEAN,
                   'record_location', (public.fc_register_flags(v_account, lr.register_key, lr.behaviour) ->> 'record_location')::BOOLEAN,
                   'source', public.fc_register_flags(v_account, lr.register_key, lr.behaviour) ->> 'source',
                   'default_offline', COALESCE((lr.behaviour -> 'field_capture' ->> 'works_offline')::BOOLEAN, FALSE)) AS x
            FROM public.local_registers lr
           WHERE lr.is_active AND NOT lr.is_deleted AND lr.scope_level = 'project'
             AND ((lr.is_system_defined AND lr.account_id IS NULL) OR lr.account_id = v_account)
           ORDER BY lr.register_key, lr.is_system_defined DESC) q), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_register_settings_set_impl(p_register_key TEXT, p_works_offline BOOLEAN,
                                                                p_record_location BOOLEAN, p_inherit BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE EXCEPTION 'Only a PMO admin can change these settings.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.local_registers lr
                  WHERE lr.register_key = p_register_key AND lr.scope_level = 'project' AND NOT lr.is_deleted
                    AND ((lr.is_system_defined AND lr.account_id IS NULL) OR lr.account_id = v_account)) THEN
    RAISE EXCEPTION 'Register not found.' USING ERRCODE = 'P0002';
  END IF;
  IF COALESCE(p_inherit, FALSE) THEN
    DELETE FROM public.field_capture_register_settings WHERE account_id = v_account AND register_key = p_register_key;
  ELSE
    INSERT INTO public.field_capture_register_settings (account_id, register_key, works_offline, record_location, updated_by)
    VALUES (v_account, p_register_key, COALESCE(p_works_offline, FALSE), COALESCE(p_record_location, FALSE),
            public.auth_internal_user_id())
    ON CONFLICT (account_id, register_key) DO UPDATE
      SET works_offline = EXCLUDED.works_offline, record_location = EXCLUDED.record_location,
          updated_by = EXCLUDED.updated_by, updated_at = NOW();
  END IF;
  RETURN public.fc_register_settings_list_impl();
END;
$$;

-- ── 7. Simulator: practise a clash (F9) ──────────────────────────────────────
-- Changes one field of a practice record the way a scenario event would, so the learner's queued edit clashes.
CREATE OR REPLACE FUNCTION public.fc_practice_clash_impl(p_record TEXT, p_field TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_id    UUID;
  v_cur   JSONB;
  v_key   TEXT := NULLIF(btrim(COALESCE(p_field, '')), '');
  v_note  TEXT := 'Changed by a scenario event';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_record !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Record not found.' USING ERRCODE = 'P0002';
  END IF;
  v_id := p_record::UUID;
  IF NOT sim.auth_user_can_access_local_register_record(v_id) THEN
    RAISE EXCEPTION 'Record not found.' USING ERRCODE = 'P0002';
  END IF;
  v_cur := (SELECT to_jsonb(r) FROM sim.local_register_records r WHERE r.id = v_id FOR UPDATE);
  PERFORM public.fc_require_project('sim', v_cur ->> 'record_project_id');
  IF v_key IS NULL OR v_key = 'title' THEN
    UPDATE sim.local_register_records SET title = left(title || ' (' || v_note || ')', 255), updated_at = NOW() WHERE id = v_id;
    v_key := 'title';
  ELSIF v_key IN ('description', 'status') THEN
    IF v_key = 'description' THEN
      UPDATE sim.local_register_records SET description = v_note, updated_at = NOW() WHERE id = v_id;
    ELSE
      -- A status from the register's workflow other than the current one.
      UPDATE sim.local_register_records r
         SET status = COALESCE((SELECT w ->> 'key'
                                  FROM jsonb_array_elements(COALESCE(
                                         (SELECT lr.status_workflow FROM public.local_registers lr WHERE lr.id = r.register_id),
                                         (SELECT lr.status_workflow FROM sim.local_registers lr WHERE lr.id = r.register_id),
                                         '[]'::jsonb)) w
                                 WHERE w ->> 'key' <> r.status LIMIT 1), r.status),
             updated_at = NOW()
       WHERE r.id = v_id;
    END IF;
  ELSE
    v_key := regexp_replace(v_key, '^field_values\.', '');
    UPDATE sim.local_register_records
       SET field_values = COALESCE(field_values, '{}'::jsonb) || jsonb_build_object(v_key, v_note), updated_at = NOW()
     WHERE id = v_id;
    v_key := 'field_values.' || v_key;
  END IF;
  RETURN jsonb_build_object('record_id', v_id, 'field', v_key, 'value', v_note);
END;
$$;

-- ── 8. Client functions (public = Platform + Planner, sim = Simulator) ────────
CREATE OR REPLACE FUNCTION public.field_capture_config()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_config_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_config()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_config_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.field_capture_project_choices()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_project_choices_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_project_choices()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_project_choices_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.field_capture_set_offline_project(p_project TEXT, p_on BOOLEAN)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_set_offline_project_impl('public', p_project, p_on); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_set_offline_project(p_project TEXT, p_on BOOLEAN)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_set_offline_project_impl('sim', p_project, p_on); $$;

CREATE OR REPLACE FUNCTION public.field_capture_pack(p_project TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_pack_impl('public', p_project); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_pack(p_project TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_pack_impl('sim', p_project); $$;

CREATE OR REPLACE FUNCTION public.field_capture_apply(p_items JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_apply_impl('public', p_items); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_apply(p_items JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_apply_impl('sim', p_items); $$;

CREATE OR REPLACE FUNCTION public.field_capture_record_history(p_kind TEXT, p_record UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_record_history_impl('public', p_kind, p_record); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_record_history(p_kind TEXT, p_record UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_record_history_impl('sim', p_kind, p_record); $$;

CREATE OR REPLACE FUNCTION public.field_capture_report_status(p_app TEXT, p_device UUID, p_label TEXT, p_waiting INT,
                                                              p_attention INT, p_oldest TIMESTAMPTZ, p_pack_bytes BIGINT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$ SELECT public.fc_report_status_impl(CASE WHEN p_app = 'planner' THEN 'planner' ELSE 'platform' END, p_device, p_label,
                                          p_waiting, p_attention, p_oldest, p_pack_bytes); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_report_status(p_app TEXT, p_device UUID, p_label TEXT, p_waiting INT,
                                                           p_attention INT, p_oldest TIMESTAMPTZ, p_pack_bytes BIGINT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim
AS $$ SELECT public.fc_report_status_impl('simulator', p_device, p_label, p_waiting, p_attention, p_oldest, p_pack_bytes); $$;

CREATE OR REPLACE FUNCTION public.field_capture_device_list()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_device_list_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_device_list()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_device_list_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.field_capture_settings_get()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_settings_get_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.field_capture_settings_get()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_settings_get_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.field_capture_settings_set(p_settings JSONB, p_inherit BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_settings_set_impl(p_settings, p_inherit); $$;

CREATE OR REPLACE FUNCTION public.field_capture_register_settings_list()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.fc_register_settings_list_impl(); $$;
CREATE OR REPLACE FUNCTION public.field_capture_register_settings_set(p_register_key TEXT, p_works_offline BOOLEAN,
                                                                      p_record_location BOOLEAN, p_inherit BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$ SELECT public.fc_register_settings_set_impl(p_register_key, p_works_offline, p_record_location, p_inherit); $$;

CREATE OR REPLACE FUNCTION sim.field_capture_practice_clash(p_record TEXT, p_field TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.fc_practice_clash_impl(p_record, p_field); $$;

-- Grants: internal helpers for nobody; client functions for signed-in users.
DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.fc_reader_account(text)', 'public.fc_app(text, uuid)', 'public.fc_module_on(text, uuid)',
    'public.fc_settings(uuid)', 'public.fc_register_flags(uuid, text, jsonb)', 'public.fc_require_project(text, text)',
    'public.fc_project_registers(text, uuid, uuid)', 'public.fc_register_fields(text, uuid, boolean)',
    'public.fc_check_photos(jsonb, uuid)', 'public.fc_offline_projects(text)', 'public.fc_config_impl(text)',
    'public.fc_project_choices_impl(text)', 'public.fc_set_offline_project_impl(text, text, boolean)',
    'public.fc_pack_impl(text, text)', 'public.fc_apply_register(text, jsonb)', 'public.fc_apply_task(text, jsonb)',
    'public.fc_apply_impl(text, jsonb)', 'public.fc_record_history_impl(text, text, uuid)',
    'public.fc_report_status_impl(text, uuid, text, integer, integer, timestamptz, bigint)',
    'public.fc_device_list_impl(text)', 'public.fc_settings_get_impl(text)', 'public.fc_settings_set_impl(jsonb, boolean)',
    'public.fc_register_settings_list_impl()', 'public.fc_register_settings_set_impl(text, boolean, boolean, boolean)',
    'public.fc_practice_clash_impl(text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.field_capture_config()', 'sim.field_capture_config()',
    'public.field_capture_project_choices()', 'sim.field_capture_project_choices()',
    'public.field_capture_set_offline_project(text, boolean)', 'sim.field_capture_set_offline_project(text, boolean)',
    'public.field_capture_pack(text)', 'sim.field_capture_pack(text)',
    'public.field_capture_apply(jsonb)', 'sim.field_capture_apply(jsonb)',
    'public.field_capture_record_history(text, uuid)', 'sim.field_capture_record_history(text, uuid)',
    'public.field_capture_report_status(text, uuid, text, integer, integer, timestamptz, bigint)',
    'sim.field_capture_report_status(text, uuid, text, integer, integer, timestamptz, bigint)',
    'public.field_capture_device_list()', 'sim.field_capture_device_list()',
    'public.field_capture_settings_get()', 'sim.field_capture_settings_get()',
    'public.field_capture_settings_set(jsonb, boolean)',
    'public.field_capture_register_settings_list()',
    'public.field_capture_register_settings_set(text, boolean, boolean, boolean)',
    'sim.field_capture_practice_clash(text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
-- The trigger function runs as the table owner; nobody calls it directly.
REVOKE ALL ON FUNCTION public.fc_photo_limits_trigger() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fc_norm(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fc_norm(jsonb) TO authenticated, service_role;
