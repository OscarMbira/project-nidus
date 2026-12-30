-- =============================================================================
-- v1691 — v1365 Early warning — client functions (Platform / Planner on public, Simulator on sim)
-- Each client function exists twice with the same name: public.early_warning_* (platformDb) and
-- sim.early_warning_* (simDb), both calling one public.ew_*_impl(p_schema, …) implementation.
--
-- Every function: signed-in, module on ('early_warning', D6), and tenant checks with the set helpers (rule 81):
--   read   — public: auth_user_accessible_project_ids(); sim: sim.auth_user_visible_practice_project_ids()
--   manage — public: auth_user_can_manage_project / PMO admin of the project;
--            sim: owner, practice PM, or PMO admin of the practice project
--
--   early_warning_project_summary(p_project)          level, signals, warnings (project page)
--   early_warning_check_now(p_project)                 "Check now" (5 per project per day, E8 / E12)
--   early_warning_trends(p_project, p_days)            measurements for the trend charts
--   early_warning_warning_detail(p_warning)            one warning by display ID or id (detail page, Audit tab)
--   early_warning_acknowledge(p_warning, p_note)       acknowledgement with a required note (E7)
--   early_warning_thresholds_get(p_scope, p_project)   system / organisation / project values (E4)
--   early_warning_thresholds_save(p_scope, p_project, p_rows)
--   early_warning_overview()                           PMO / portfolio / programme page (E6)
--   early_warning_levels(p_project_ids)                badge on dashboards and project lists (rule 66: one call)
-- Idempotent. Run after v1690.
-- =============================================================================

-- ── 0. Access helpers (internal) ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ew_resolve_project(p_schema TEXT, p_ref TEXT)
RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_ref TEXT := NULLIF(btrim(COALESCE(p_ref, '')), '');
BEGIN
  IF v_ref IS NULL THEN RETURN NULL; END IF;
  IF v_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN v_ref::UUID;
  END IF;
  -- Friendly code (rule 16.1): resolved only among the projects the reader can see.
  IF p_schema = 'sim' THEN
    RETURN (SELECT pp.id FROM sim.practice_projects pp
             WHERE pp.id IN (SELECT sim.auth_user_visible_practice_project_ids())
               AND (to_jsonb(pp) ->> 'project_code' = v_ref OR to_jsonb(pp) ->> 'practice_code' = v_ref)
             ORDER BY pp.created_at LIMIT 1);
  END IF;
  RETURN (SELECT p.id FROM public.projects p
           WHERE p.id IN (SELECT public.auth_user_accessible_project_ids()) AND p.project_code = v_ref
           ORDER BY p.created_at LIMIT 1);
END;
$$;

CREATE OR REPLACE FUNCTION public.ew_can_read(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_project IS NULL OR auth.uid() IS NULL THEN RETURN FALSE; END IF;
  IF p_schema = 'sim' THEN
    RETURN p_project IN (SELECT sim.auth_user_visible_practice_project_ids());
  END IF;
  RETURN p_project IN (SELECT public.auth_user_accessible_project_ids());
END;
$$;

CREATE OR REPLACE FUNCTION public.ew_can_manage(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_project IS NULL OR auth.uid() IS NULL THEN RETURN FALSE; END IF;
  IF p_schema = 'sim' THEN
    RETURN sim.auth_owns_practice_project(p_project)
        OR sim.auth_is_pmo_admin_of_practice_project(p_project)
        OR EXISTS (SELECT 1 FROM sim.practice_project_memberships m
                    WHERE m.practice_project_id = p_project AND m.user_id = auth.uid()
                      AND COALESCE(m.is_active, TRUE) AND m.role_name = 'project_manager');
  END IF;
  RETURN public.auth_user_can_manage_project(p_project) OR public.auth_user_is_pmo_admin_of_project(p_project);
END;
$$;

-- Module check for a project (D6): Platform / Planner by the project's organisation; Simulator by the learner's plan.
CREATE OR REPLACE FUNCTION public.ew_module_on(p_info JSONB)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT auth.uid() IS NOT NULL AND p_info IS NOT NULL AND public.module_available_for(
    'early_warning', p_info ->> 'app',
    CASE WHEN p_info ->> 'app' = 'simulator' THEN (p_info ->> 'owner_auth_id')::UUID ELSE auth.uid() END,
    (p_info ->> 'account_id')::UUID);
$$;

-- Today in the project's time zone (rule 68).
CREATE OR REPLACE FUNCTION public.ew_project_today(p_schema TEXT, p_project UUID, p_account UUID)
RETURNS DATE
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT (NOW() AT TIME ZONE public.bj_project_time_zone(p_schema, p_project, p_account))::date;
$$;

-- Reader's project after all checks; raises a plain message otherwise.
CREATE OR REPLACE FUNCTION public.ew_require_project(p_schema TEXT, p_ref TEXT, p_manage BOOLEAN DEFAULT FALSE)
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
  IF NOT public.ew_module_on(v_info) THEN
    RAISE EXCEPTION 'Early Warning is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  IF p_manage AND NOT public.ew_can_manage(p_schema, v_id) THEN
    RAISE EXCEPTION 'Only the project manager or a PMO admin can do this.' USING ERRCODE = '42501';
  END IF;
  RETURN v_info;
END;
$$;

-- ── 1. Project summary ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ew_summary_impl(p_schema TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t        JSONB := public.ew_tables(p_schema);
  v_fk     TEXT := t ->> 'fk';
  v_info   JSONB := public.ew_require_project(p_schema, p_ref, FALSE);
  v_id     UUID := (v_info ->> 'id')::UUID;
  v_today  DATE := public.ew_project_today(p_schema, v_id, (v_info ->> 'account_id')::UUID);
  v_status JSONB;
  v_meas   JSONB;
  v_warn   JSONB;
  v_sig    JSONB;
  v_limit  INT := 5;
BEGIN
  v_status := public.ew_q1(format('SELECT to_jsonb(s) FROM %s s WHERE s.%I = $1', t ->> 'status', v_fk), v_id);

  -- latest measurement per signal
  v_meas := COALESCE(public.ew_q1(format(
    'SELECT jsonb_object_agg(x.signal_code, jsonb_build_object(''value'', x.value, ''result'', x.result, ''measured_on'', x.measured_on, ''detail'', x.detail))
       FROM (SELECT DISTINCT ON (m.signal_code) m.* FROM %s m WHERE m.%I = $1 ORDER BY m.signal_code, m.measured_on DESC) x',
    t ->> 'measurements', v_fk), v_id), '{}'::jsonb);

  v_sig := (SELECT jsonb_agg(jsonb_build_object(
           'signal_code', s.signal_code, 'group', s.signal_group, 'label', s.label, 'description', s.description,
           'unit', s.unit, 'comparison', s.comparison,
           'watch', th ->> 'watch', 'at_risk', th ->> 'at_risk', 'enabled', (th ->> 'enabled')::BOOLEAN, 'source', th ->> 'source',
           'result', CASE WHEN NOT (th ->> 'enabled')::BOOLEAN THEN 'off' ELSE COALESCE(v_meas -> s.signal_code ->> 'result', 'not_checked') END,
           'value', v_meas -> s.signal_code -> 'value',
           'measured_on', v_meas -> s.signal_code ->> 'measured_on',
           'hint', s.not_measured_hint,
           'tip', CASE WHEN p_schema = 'sim' THEN s.learning_tip END)
         ORDER BY s.sort_order)
    FROM public.early_warning_signals s
    CROSS JOIN LATERAL (SELECT public.ew_threshold(p_schema, (v_info ->> 'account_id')::UUID, v_id, s.signal_code) AS th) z
   WHERE (v_info ->> 'app') = ANY (s.apps));

  v_warn := COALESCE(public.ew_q1(format(
    'SELECT jsonb_agg(jsonb_build_object(
        ''id'', w.id, ''display_id'', w.display_id, ''signal_code'', w.signal_code, ''signal_label'', x.label,
        ''group'', x.signal_group, ''level'', w.level, ''highest_level'', w.highest_level, ''value'', w.value,
        ''reason'', w.reason, ''next_step'', w.next_step, ''opened_on'', w.opened_on, ''last_seen_on'', w.last_seen_on,
        ''closed_on'', w.closed_on, ''acknowledged_at'', w.acknowledged_at, ''acknowledgement_note'', w.acknowledgement_note,
        ''acknowledged_by_name'', COALESCE(u.full_name, u.email),
        ''tip'', CASE WHEN %L = ''sim'' THEN x.learning_tip END, ''created_at'', w.created_at)
        ORDER BY (w.closed_on IS NULL) DESC, CASE w.level WHEN ''at_risk'' THEN 0 ELSE 1 END, x.sort_order, w.opened_on)
       FROM %s w
       JOIN public.early_warning_signals x ON x.signal_code = w.signal_code
       LEFT JOIN public.users u ON u.id = w.acknowledged_by
      WHERE w.%I = $1 AND (w.closed_on IS NULL OR w.closed_on >= $2 - 30)',
    p_schema, t ->> 'warnings', v_fk), v_id, v_today), '[]'::jsonb);

  RETURN jsonb_build_object(
    'schema', p_schema,
    'project', jsonb_build_object('id', v_id, 'code', v_info ->> 'code', 'name', v_info ->> 'name', 'app', v_info ->> 'app',
                                  'active', (v_info ->> 'active')::BOOLEAN),
    'level', COALESCE(v_status ->> 'level', 'not_checked'),
    'previous_level', v_status ->> 'previous_level',
    'level_changed_at', v_status ->> 'level_changed_at',
    'last_checked_at', v_status ->> 'last_checked_at',
    'checks_limit', v_limit,
    'checks_left', GREATEST(v_limit - CASE WHEN (v_status ->> 'checks_on')::DATE = v_today THEN COALESCE((v_status ->> 'checks_count')::INT, 0) ELSE 0 END, 0),
    'can_manage', public.ew_can_manage(p_schema, v_id),
    'today', v_today,
    'signals', COALESCE(v_sig, '[]'::jsonb),
    'warnings', v_warn);
END;
$$;

-- ── 2. "Check now" (E8: 5 runs per project per day) ─────────────────────────
CREATE OR REPLACE FUNCTION public.ew_check_now_impl(p_schema TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t       JSONB := public.ew_tables(p_schema);
  v_fk    TEXT := t ->> 'fk';
  v_info  JSONB := public.ew_require_project(p_schema, p_ref, TRUE);
  v_id    UUID := (v_info ->> 'id')::UUID;
  v_today DATE := public.ew_project_today(p_schema, v_id, (v_info ->> 'account_id')::UUID);
  v_used  INT;
BEGIN
  IF NOT COALESCE((v_info ->> 'active')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'Closed, on-hold and archived projects are not checked.' USING ERRCODE = '22023';
  END IF;
  v_used := (public.ew_q1(format(
    'SELECT jsonb_build_object(''n'', CASE WHEN s.checks_on = $2 THEN s.checks_count ELSE 0 END) FROM %s s WHERE s.%I = $1',
    t ->> 'status', v_fk), v_id, v_today) ->> 'n')::INT;
  IF COALESCE(v_used, 0) >= 5 THEN
    RAISE EXCEPTION 'You have used today''s 5 checks for this project. The nightly check still runs.' USING ERRCODE = '54000';
  END IF;
  EXECUTE format(
    'INSERT INTO %1$s AS cur (%2$I, checks_on, checks_count) VALUES ($1, $2, 1)
     ON CONFLICT (%2$I) DO UPDATE SET
       checks_count = CASE WHEN cur.checks_on = $2 THEN cur.checks_count + 1 ELSE 1 END,
       checks_on = $2, updated_at = NOW()',
    t ->> 'status', v_fk) USING v_id, v_today;
  PERFORM public.ew_evaluate(p_schema, v_id, v_today, 'check_now');
  RETURN public.ew_summary_impl(p_schema, v_id::TEXT);
END;
$$;

-- ── 3. Trends (last N days of measurements) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.ew_trends_impl(p_schema TEXT, p_ref TEXT, p_days INT DEFAULT 56)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t       JSONB := public.ew_tables(p_schema);
  v_info  JSONB := public.ew_require_project(p_schema, p_ref, FALSE);
  v_id    UUID := (v_info ->> 'id')::UUID;
  v_today DATE := public.ew_project_today(p_schema, v_id, (v_info ->> 'account_id')::UUID);
BEGIN
  RETURN COALESCE(public.ew_q1(format(
    'SELECT jsonb_agg(jsonb_build_object(''signal_code'', m.signal_code, ''measured_on'', m.measured_on,
                                         ''value'', m.value, ''result'', m.result) ORDER BY m.signal_code, m.measured_on)
       FROM %s m WHERE m.%I = $1 AND m.measured_on > $2', t ->> 'measurements', t ->> 'fk'),
    v_id, v_today - LEAST(GREATEST(COALESCE(p_days, 56), 7), 366)), '[]'::jsonb);
END;
$$;

-- ── 4. One warning (detail page; display ID or id, rule 16.1) ───────────────
CREATE OR REPLACE FUNCTION public.ew_warning_detail_impl(p_schema TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t       JSONB := public.ew_tables(p_schema);
  v_fk    TEXT := t ->> 'fk';
  v_ref   TEXT := NULLIF(btrim(COALESCE(p_ref, '')), '');
  v_row   JSONB;
  v_info  JSONB;
  v_pid   UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF v_ref IS NULL THEN RAISE EXCEPTION 'Warning not found.' USING ERRCODE = 'P0002'; END IF;
  -- Only among projects the reader can see (a display ID is unique per schema, but stay tenant-safe).
  v_row := public.ew_q1(format(
    'SELECT to_jsonb(w) FROM %s w
      WHERE (w.display_id = $4 OR w.id::text = $4)
        AND %s
      ORDER BY w.created_at LIMIT 1',
    t ->> 'warnings',
    CASE WHEN p_schema = 'sim' THEN 'w.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())'
         ELSE 'w.project_id IN (SELECT public.auth_user_accessible_project_ids())' END),
    NULL, NULL, NULL, v_ref);
  IF v_row IS NULL THEN RAISE EXCEPTION 'Warning not found.' USING ERRCODE = 'P0002'; END IF;
  v_pid := (v_row ->> v_fk)::UUID;
  v_info := public.ew_require_project(p_schema, v_pid::TEXT, FALSE);

  RETURN v_row || jsonb_build_object(
    'project', jsonb_build_object('id', v_pid, 'code', v_info ->> 'code', 'name', v_info ->> 'name', 'app', v_info ->> 'app'),
    'schema', p_schema,
    'signal', (SELECT jsonb_build_object('label', s.label, 'description', s.description, 'group', s.signal_group,
                                         'unit', s.unit, 'hint', s.not_measured_hint,
                                         'tip', CASE WHEN p_schema = 'sim' THEN s.learning_tip END)
                 FROM public.early_warning_signals s WHERE s.signal_code = v_row ->> 'signal_code'),
    'acknowledged_by_name', (SELECT COALESCE(u.full_name, u.email) FROM public.users u WHERE u.id = (v_row ->> 'acknowledged_by')::UUID),
    'can_manage', public.ew_can_manage(p_schema, v_pid),
    'history', COALESCE(public.ew_q1(format(
       'SELECT jsonb_agg(jsonb_build_object(''measured_on'', m.measured_on, ''value'', m.value, ''result'', m.result) ORDER BY m.measured_on)
          FROM %s m WHERE m.%I = $1 AND m.signal_code = $4 AND m.measured_on >= $2',
       t ->> 'measurements', v_fk), v_pid, (v_row ->> 'opened_on')::DATE - 28, NULL, v_row ->> 'signal_code'), '[]'::jsonb));
END;
$$;

-- ── 5. Acknowledge (E7: required note; still counts for the level; no more notices) ──
CREATE OR REPLACE FUNCTION public.ew_acknowledge_impl(p_schema TEXT, p_warning UUID, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t      JSONB := public.ew_tables(p_schema);
  v_fk   TEXT := t ->> 'fk';
  v_note TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_row  JSONB;
  v_pid  UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF v_note IS NULL OR length(v_note) < 3 THEN
    RAISE EXCEPTION 'Add a note saying what is being done about this warning.' USING ERRCODE = '22023';
  END IF;
  IF length(v_note) > 2000 THEN
    RAISE EXCEPTION 'The note can be at most 2000 characters.' USING ERRCODE = '22023';
  END IF;
  v_row := public.ew_q1(format('SELECT to_jsonb(w) FROM %s w WHERE w.id = $1', t ->> 'warnings'), p_warning);
  IF v_row IS NULL THEN RAISE EXCEPTION 'Warning not found.' USING ERRCODE = 'P0002'; END IF;
  v_pid := (v_row ->> v_fk)::UUID;
  PERFORM public.ew_require_project(p_schema, v_pid::TEXT, TRUE);
  IF v_row ->> 'closed_on' IS NOT NULL THEN
    RAISE EXCEPTION 'This warning has already closed.' USING ERRCODE = '22023';
  END IF;
  IF v_row ->> 'acknowledged_at' IS NOT NULL THEN
    RAISE EXCEPTION 'This warning has already been acknowledged.' USING ERRCODE = '22023';
  END IF;
  EXECUTE format(
    'UPDATE %s SET acknowledged_at = NOW(), acknowledged_by = $2, acknowledgement_note = $3, updated_at = NOW() WHERE id = $1',
    t ->> 'warnings') USING p_warning, public.auth_internal_user_id(), v_note;
  RETURN public.ew_warning_detail_impl(p_schema, p_warning::TEXT);
END;
$$;

-- ── 6. Thresholds (E4) ───────────────────────────────────────────────────────
-- p_scope 'organisation' (the reader's current organisation; PMO admin / account owner edits)
--      or 'project' (p_project; the project manager / PMO admin edits).
CREATE OR REPLACE FUNCTION public.ew_thresholds_context(p_schema TEXT, p_scope TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info    JSONB;
  v_account UUID;
  v_app     TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_scope = 'project' THEN
    v_info := public.ew_require_project(p_schema, p_ref, FALSE);
    RETURN jsonb_build_object('scope', 'project', 'account_id', v_info ->> 'account_id', 'project_id', v_info ->> 'id',
                              'app', v_info ->> 'app', 'project', jsonb_build_object('code', v_info ->> 'code', 'name', v_info ->> 'name'),
                              'can_edit', public.ew_can_manage(p_schema, (v_info ->> 'id')::UUID));
  ELSIF p_scope = 'organisation' THEN
    v_account := public.auth_user_current_account_id();
    IF v_account IS NULL OR NOT public.auth_user_belongs_to_account(v_account) THEN
      RAISE EXCEPTION 'Organisation not found.' USING ERRCODE = 'P0002';
    END IF;
    v_app := CASE WHEN p_schema = 'sim' THEN 'simulator'
                  WHEN (SELECT a.product_edition FROM public.accounts a WHERE a.id = v_account) = 'planner' THEN 'planner'
                  ELSE 'platform' END;
    IF NOT public.module_available_for('early_warning', v_app, auth.uid(), v_account) THEN
      RAISE EXCEPTION 'Early Warning is not available for this organisation.' USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object('scope', 'organisation', 'account_id', v_account, 'project_id', NULL, 'app', v_app,
                              'can_edit', v_account IN (SELECT public.auth_user_pmo_admin_account_ids()));
  END IF;
  RAISE EXCEPTION 'Unknown scope.' USING ERRCODE = '22023';
END;
$$;

CREATE OR REPLACE FUNCTION public.ew_thresholds_get_impl(p_schema TEXT, p_scope TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  c JSONB := public.ew_thresholds_context(p_schema, p_scope, p_ref);
BEGIN
  RETURN c || jsonb_build_object('signals', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'signal_code', s.signal_code, 'group', s.signal_group, 'label', s.label, 'description', s.description,
             'unit', s.unit, 'comparison', s.comparison,
             'system', jsonb_build_object('enabled', s.is_enabled, 'watch', s.default_watch, 'at_risk', s.default_at_risk),
             'organisation', th -> 'org',
             'project', th -> 'project',
             'effective', jsonb_build_object('enabled', th -> 'enabled', 'watch', th -> 'watch', 'at_risk', th -> 'at_risk',
                                             'source', th -> 'source'))
           ORDER BY s.sort_order)
      FROM public.early_warning_signals s
      CROSS JOIN LATERAL (SELECT public.ew_threshold(p_schema, (c ->> 'account_id')::UUID,
                                                     (c ->> 'project_id')::UUID, s.signal_code) AS th) z
     WHERE (c ->> 'app') = ANY (s.apps)), '[]'::jsonb));
END;
$$;

-- p_rows: [{signal_code, inherit (true = remove this layer's override), is_enabled, watch_value, at_risk_value}]
CREATE OR REPLACE FUNCTION public.ew_thresholds_save_impl(p_schema TEXT, p_scope TEXT, p_ref TEXT, p_rows JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t        JSONB := public.ew_tables(p_schema);
  v_fk     TEXT := t ->> 'fk';
  c        JSONB := public.ew_thresholds_context(p_schema, p_scope, p_ref);
  r        JSONB;
  s        JSONB;
  v_watch  NUMERIC;
  v_risk   NUMERIC;
  v_saved  INT := 0;
  v_removed INT := 0;
  v_where  TEXT;
BEGIN
  IF NOT COALESCE((c ->> 'can_edit')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'You cannot change these thresholds.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(COALESCE(p_rows, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Nothing to save.' USING ERRCODE = '22023';
  END IF;
  v_where := CASE WHEN p_scope = 'project' THEN format('scope = ''project'' AND %I = $1', v_fk)
                  ELSE 'scope = ''organisation'' AND account_id = $2' END;

  FOR r IN SELECT x FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) x LOOP
    s := (SELECT to_jsonb(x) FROM public.early_warning_signals x
           WHERE x.signal_code = r ->> 'signal_code' AND (c ->> 'app') = ANY (x.apps));
    IF s IS NULL THEN
      RAISE EXCEPTION 'Unknown signal %.', r ->> 'signal_code' USING ERRCODE = '22023';
    END IF;

    IF COALESCE((r ->> 'inherit')::BOOLEAN, FALSE) THEN
      EXECUTE format('DELETE FROM %s WHERE %s AND signal_code = $3', t ->> 'thresholds', v_where)
        USING (c ->> 'project_id')::UUID, (c ->> 'account_id')::UUID, r ->> 'signal_code';
      v_removed := v_removed + 1;
      CONTINUE;
    END IF;

    v_watch := NULLIF(r ->> 'watch_value', '')::NUMERIC;
    v_risk  := NULLIF(r ->> 'at_risk_value', '')::NUMERIC;
    IF v_watch IS NOT NULL AND v_risk IS NOT NULL THEN
      IF s ->> 'comparison' = 'gte' AND v_risk < v_watch THEN
        RAISE EXCEPTION '%: the At-risk value must be at least the Watch value.', s ->> 'label' USING ERRCODE = '22023';
      ELSIF s ->> 'comparison' IN ('lte', 'lt') AND v_risk > v_watch THEN
        RAISE EXCEPTION '%: the At-risk value must be at most the Watch value.', s ->> 'label' USING ERRCODE = '22023';
      END IF;
    END IF;
    IF s ->> 'unit' IN ('count', 'percent', 'ratio') AND (v_watch < 0 OR v_risk < 0) THEN
      RAISE EXCEPTION '%: values cannot be negative.', s ->> 'label' USING ERRCODE = '22023';
    END IF;

    EXECUTE format('DELETE FROM %s WHERE %s AND signal_code = $3', t ->> 'thresholds', v_where)
      USING (c ->> 'project_id')::UUID, (c ->> 'account_id')::UUID, r ->> 'signal_code';
    EXECUTE format(
      'INSERT INTO %1$s (scope, account_id, %2$I, signal_code, is_enabled, watch_value, at_risk_value, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', t ->> 'thresholds', v_fk)
      USING p_scope, (c ->> 'account_id')::UUID, (c ->> 'project_id')::UUID, r ->> 'signal_code',
            COALESCE((r ->> 'is_enabled')::BOOLEAN, TRUE), v_watch, v_risk, public.auth_internal_user_id();
    v_saved := v_saved + 1;
  END LOOP;

  RETURN jsonb_build_object('saved', v_saved, 'removed', v_removed, 'scope', p_scope,
                            'reference', COALESCE(c -> 'project' ->> 'code', 'organisation'));
END;
$$;

-- ── 7. PMO / portfolio / programme overview (E6) ────────────────────────────
-- Platform: projects the reader can see (anyone on the project, or a PMO admin of its organisation) plus every
-- project of organisations where the reader is a portfolio manager. Simulator: the reader's visible practice projects.
CREATE OR REPLACE FUNCTION public.ew_overview_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_app TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_app := CASE WHEN p_schema = 'sim' THEN 'simulator'
                WHEN public.auth_user_account_edition() = 'planner' THEN 'planner' ELSE 'platform' END;
  IF NOT public.module_available('early_warning', v_app) THEN
    RAISE EXCEPTION 'Early Warning is not available for this organisation.' USING ERRCODE = '42501';
  END IF;

  IF p_schema = 'sim' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'project_id', pp.id, 'project_code', COALESCE(to_jsonb(pp) ->> 'project_code', to_jsonb(pp) ->> 'practice_code'),
               'project_name', pp.project_name,
               'level', COALESCE(st.level, 'not_checked'), 'previous_level', st.previous_level,
               'level_changed_at', st.level_changed_at, 'last_checked_at', st.last_checked_at,
               'at_risk_count', COALESCE(w.at_risk, 0), 'watch_count', COALESCE(w.watch, 0),
               'acknowledged_count', COALESCE(w.acked, 0), 'top_reason', w.top_reason,
               'manager_name', (SELECT COALESCE(u.full_name, u.email) FROM public.users u WHERE u.auth_user_id = pp.user_id LIMIT 1))
             ORDER BY lower(pp.project_name), pp.created_at)
        FROM sim.practice_projects pp
        LEFT JOIN sim.early_warning_project_status st ON st.practice_project_id = pp.id
        LEFT JOIN LATERAL (
          SELECT COUNT(*) FILTER (WHERE x.level = 'at_risk') AS at_risk, COUNT(*) FILTER (WHERE x.level = 'watch') AS watch,
                 COUNT(*) FILTER (WHERE x.acknowledged_at IS NOT NULL) AS acked,
                 (array_agg(x.reason ORDER BY CASE x.level WHEN 'at_risk' THEN 0 ELSE 1 END, x.opened_on))[1] AS top_reason
            FROM sim.early_warning_warnings x WHERE x.practice_project_id = pp.id AND x.closed_on IS NULL) w ON TRUE
       WHERE pp.id IN (SELECT sim.auth_user_visible_practice_project_ids())
         AND NOT COALESCE((to_jsonb(pp) ->> 'is_deleted')::BOOLEAN, FALSE)
         AND COALESCE(pp.project_status, '') <> 'closed'), '[]'::jsonb);
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'project_id', p.id, 'project_code', p.project_code, 'project_name', p.project_name,
             'level', COALESCE(st.level, 'not_checked'), 'previous_level', st.previous_level,
             'level_changed_at', st.level_changed_at, 'last_checked_at', st.last_checked_at,
             'at_risk_count', COALESCE(w.at_risk, 0), 'watch_count', COALESCE(w.watch, 0),
             'acknowledged_count', COALESCE(w.acked, 0), 'top_reason', w.top_reason,
             'manager_name', (SELECT COALESCE(u.full_name, u.email) FROM public.users u WHERE u.id = p.project_manager_user_id))
           ORDER BY lower(p.project_name), p.created_at)
      FROM public.projects p
      LEFT JOIN public.project_statuses ps ON ps.id = p.status_id
      LEFT JOIN public.early_warning_project_status st ON st.project_id = p.id
      LEFT JOIN LATERAL (
        SELECT COUNT(*) FILTER (WHERE x.level = 'at_risk') AS at_risk, COUNT(*) FILTER (WHERE x.level = 'watch') AS watch,
               COUNT(*) FILTER (WHERE x.acknowledged_at IS NOT NULL) AS acked,
               (array_agg(x.reason ORDER BY CASE x.level WHEN 'at_risk' THEN 0 ELSE 1 END, x.opened_on))[1] AS top_reason
          FROM public.early_warning_warnings x WHERE x.project_id = p.id AND x.closed_on IS NULL) w ON TRUE
     WHERE (p.id IN (SELECT public.auth_user_accessible_project_ids())
            OR p.account_id IN (SELECT public.auth_user_portfolio_manager_account_ids()))
       AND p.account_id = public.auth_user_current_account_id()
       AND NOT COALESCE(p.is_deleted, FALSE)
       AND NOT COALESCE((to_jsonb(p) ->> 'is_archived')::BOOLEAN, FALSE)
       AND NOT COALESCE(ps.is_final_status, FALSE)
       AND COALESCE(ps.status_code, '') NOT IN ('closed', 'completed', 'cancelled', 'on_hold')), '[]'::jsonb);
END;
$$;

-- ── 8. Badge levels for several projects at once (rule 66) ──────────────────
CREATE OR REPLACE FUNCTION public.ew_levels_impl(p_schema TEXT, p_ids UUID[])
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_app TEXT;
BEGIN
  IF auth.uid() IS NULL OR p_ids IS NULL OR cardinality(p_ids) = 0 THEN RETURN '[]'::jsonb; END IF;
  v_app := CASE WHEN p_schema = 'sim' THEN 'simulator'
                WHEN public.auth_user_account_edition() = 'planner' THEN 'planner' ELSE 'platform' END;
  IF NOT public.module_available('early_warning', v_app) THEN RETURN '[]'::jsonb; END IF;
  IF p_schema = 'sim' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('project_id', s.practice_project_id, 'level', s.level, 'last_checked_at', s.last_checked_at))
        FROM sim.early_warning_project_status s
       WHERE s.practice_project_id = ANY (p_ids)
         AND s.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())), '[]'::jsonb);
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('project_id', s.project_id, 'level', s.level, 'last_checked_at', s.last_checked_at))
      FROM public.early_warning_project_status s
     WHERE s.project_id = ANY (p_ids)
       AND s.project_id IN (SELECT public.auth_user_accessible_project_ids())), '[]'::jsonb);
END;
$$;

-- ── 9. Client entry points: public.* (Platform / Planner) and sim.* (Simulator) ──
CREATE OR REPLACE FUNCTION public.early_warning_project_summary(p_project TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_summary_impl('public', p_project); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_project_summary(p_project TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_summary_impl('sim', p_project); $$;

CREATE OR REPLACE FUNCTION public.early_warning_check_now(p_project TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_check_now_impl('public', p_project); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_check_now(p_project TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_check_now_impl('sim', p_project); $$;

CREATE OR REPLACE FUNCTION public.early_warning_trends(p_project TEXT, p_days INT DEFAULT 56)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_trends_impl('public', p_project, p_days); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_trends(p_project TEXT, p_days INT DEFAULT 56)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_trends_impl('sim', p_project, p_days); $$;

CREATE OR REPLACE FUNCTION public.early_warning_warning_detail(p_warning TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_warning_detail_impl('public', p_warning); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_warning_detail(p_warning TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_warning_detail_impl('sim', p_warning); $$;

CREATE OR REPLACE FUNCTION public.early_warning_acknowledge(p_warning UUID, p_note TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_acknowledge_impl('public', p_warning, p_note); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_acknowledge(p_warning UUID, p_note TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_acknowledge_impl('sim', p_warning, p_note); $$;

CREATE OR REPLACE FUNCTION public.early_warning_thresholds_get(p_scope TEXT, p_project TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_thresholds_get_impl('public', p_scope, p_project); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_thresholds_get(p_scope TEXT, p_project TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_thresholds_get_impl('sim', p_scope, p_project); $$;

CREATE OR REPLACE FUNCTION public.early_warning_thresholds_save(p_scope TEXT, p_project TEXT, p_rows JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_thresholds_save_impl('public', p_scope, p_project, p_rows); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_thresholds_save(p_scope TEXT, p_project TEXT, p_rows JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_thresholds_save_impl('sim', p_scope, p_project, p_rows); $$;

CREATE OR REPLACE FUNCTION public.early_warning_overview()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_overview_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_overview()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_overview_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.early_warning_levels(p_project_ids UUID[])
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public SET row_security = off
AS $$ SELECT public.ew_levels_impl('public', p_project_ids); $$;
CREATE OR REPLACE FUNCTION sim.early_warning_levels(p_project_ids UUID[])
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim SET row_security = off
AS $$ SELECT public.ew_levels_impl('sim', p_project_ids); $$;

-- ── 10. Grants ───────────────────────────────────────────────────────────────
DO $$
DECLARE
  fn TEXT;
BEGIN
  -- internal
  FOREACH fn IN ARRAY ARRAY[
    'public.ew_resolve_project(text,text)', 'public.ew_can_read(text,uuid)', 'public.ew_can_manage(text,uuid)',
    'public.ew_module_on(jsonb)', 'public.ew_project_today(text,uuid,uuid)', 'public.ew_require_project(text,text,boolean)',
    'public.ew_summary_impl(text,text)', 'public.ew_check_now_impl(text,text)', 'public.ew_trends_impl(text,text,integer)',
    'public.ew_warning_detail_impl(text,text)', 'public.ew_acknowledge_impl(text,uuid,text)',
    'public.ew_thresholds_context(text,text,text)', 'public.ew_thresholds_get_impl(text,text,text)',
    'public.ew_thresholds_save_impl(text,text,text,jsonb)', 'public.ew_overview_impl(text)', 'public.ew_levels_impl(text,uuid[])'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
  END LOOP;
  -- client
  FOREACH fn IN ARRAY ARRAY[
    'early_warning_project_summary(text)', 'early_warning_check_now(text)', 'early_warning_trends(text,integer)',
    'early_warning_warning_detail(text)', 'early_warning_acknowledge(uuid,text)', 'early_warning_thresholds_get(text,text)',
    'early_warning_thresholds_save(text,text,jsonb)', 'early_warning_overview()', 'early_warning_levels(uuid[])'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', fn);
    EXECUTE format('REVOKE ALL ON FUNCTION sim.%s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION sim.%s TO authenticated, service_role', fn);
  END LOOP;
END $$;

DO $$ BEGIN RAISE NOTICE 'v1691_early_warning_client_functions.sql completed'; END $$;
