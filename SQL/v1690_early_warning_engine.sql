-- =============================================================================
-- v1690 — v1365 Early warning — the engine (one engine for Platform, Planner and Simulator)
-- PRD E2, E3, E5, E8, E10, E12 · Plan slices 1–5 and 7.
--
--   ew_project_info      project facts (organisation, app, delivery state) for 'public' or 'sim'
--   ew_threshold         system → organisation → project thresholds (most specific wins, E4)
--   ew_classify          value + thresholds → on_track / watch / at_risk
--   ew_measure           the twelve signal rules
--   ew_evaluate          measure, store today's measurements, open / update / close warnings, set the level,
--                        notify the project manager (E5: level worse or a new At-risk warning; never twice)
--   ew_pmo_digest        one summary notice per PMO admin / portfolio / programme manager per night
--   run_early_warning_nightly   the job 'early_warning.nightly' (rule 80, organisation time, E8)
--
-- Dynamic reads go through ew_q (RETURN QUERY EXECUTE) and plain assignments.
-- Internal functions: no client grants. Client functions are in v1691.
-- Idempotent. Run after v1689.
-- =============================================================================

-- ── 0. Small helpers ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ew_q(p_sql TEXT, p1 UUID, p2 DATE DEFAULT NULL, p3 DATE DEFAULT NULL, p4 TEXT DEFAULT NULL)
RETURNS SETOF JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  RETURN QUERY EXECUTE p_sql USING p1, p2, p3, p4;
END;
$$;

CREATE OR REPLACE FUNCTION public.ew_q1(p_sql TEXT, p1 UUID, p2 DATE DEFAULT NULL, p3 DATE DEFAULT NULL, p4 TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT x FROM public.ew_q(p_sql, p1, p2, p3, p4) x LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.ew_col_exists(p_table TEXT, p_column TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT to_regclass(p_table) IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns c
     WHERE c.table_schema = split_part(p_table, '.', 1) AND c.table_name = split_part(p_table, '.', 2)
       AND c.column_name = p_column);
$$;

CREATE OR REPLACE FUNCTION public.ew_level_rank(p_level TEXT)
RETURNS INT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_level WHEN 'at_risk' THEN 2 WHEN 'watch' THEN 1 ELSE 0 END;
$$;

CREATE OR REPLACE FUNCTION public.ew_level_label(p_level TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_level WHEN 'at_risk' THEN 'At risk' WHEN 'watch' THEN 'Watch' ELSE 'On track' END;
$$;

CREATE OR REPLACE FUNCTION public.ew_num_text(p_value NUMERIC)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p_value IS NULL THEN '—' ELSE trim_scale(round(p_value, 2))::TEXT END;
$$;

CREATE OR REPLACE FUNCTION public.ew_render(p_template TEXT, p_value NUMERIC, p_watch NUMERIC, p_at_risk NUMERIC, p_extra TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT replace(replace(replace(replace(COALESCE(p_template, ''),
           '{value}', public.ew_num_text(p_value)),
           '{watch}', public.ew_num_text(p_watch)),
           '{at_risk}', public.ew_num_text(p_at_risk)),
           '{extra}', COALESCE(p_extra, ''));
$$;

-- value + thresholds → result. A missing value (nothing to warn about) is on track.
CREATE OR REPLACE FUNCTION public.ew_classify(p_value NUMERIC, p_comparison TEXT, p_watch NUMERIC, p_at_risk NUMERIC)
RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE
AS $$
BEGIN
  IF p_value IS NULL THEN RETURN 'on_track'; END IF;
  IF p_at_risk IS NOT NULL AND (
       (p_comparison = 'lte' AND p_value <= p_at_risk) OR
       (p_comparison = 'lt'  AND p_value <  p_at_risk) OR
       (p_comparison = 'gte' AND p_value >= p_at_risk)) THEN
    RETURN 'at_risk';
  END IF;
  IF p_watch IS NOT NULL AND (
       (p_comparison = 'lte' AND p_value <= p_watch) OR
       (p_comparison = 'lt'  AND p_value <  p_watch) OR
       (p_comparison = 'gte' AND p_value >= p_watch)) THEN
    RETURN 'watch';
  END IF;
  RETURN 'on_track';
END;
$$;

-- Table names per schema.
CREATE OR REPLACE FUNCTION public.ew_tables(p_schema TEXT)
RETURNS JSONB
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN jsonb_build_object(
      'fk', 'practice_project_id', 'tasks', 'sim.tasks', 'deps', 'sim.task_dependencies',
      'risks', 'sim.practice_risks', 'issues', 'sim.practice_issues', 'evm', 'sim.project_evm_snapshots',
      'highlight', 'sim.practice_highlight_reports', 'checkpoint', 'sim.practice_checkpoint_reports',
      'measurements', 'sim.early_warning_measurements', 'warnings', 'sim.early_warning_warnings',
      'status', 'sim.early_warning_project_status', 'thresholds', 'sim.early_warning_thresholds')
  ELSE jsonb_build_object(
      'fk', 'project_id', 'tasks', 'public.tasks', 'deps', 'public.task_dependencies',
      'risks', 'public.risks', 'issues', 'public.issues', 'evm', 'public.project_evm_snapshots',
      'highlight', 'public.highlight_reports', 'checkpoint', 'public.checkpoint_reports',
      'measurements', 'public.early_warning_measurements', 'warnings', 'public.early_warning_warnings',
      'status', 'public.early_warning_project_status', 'thresholds', 'public.early_warning_thresholds')
  END;
$$;

-- ── 1. Project facts ─────────────────────────────────────────────────────────
-- active: not deleted / archived, not closed, completed, cancelled or on hold (E8).
-- in_delivery: Platform status active / at risk; Simulator 'executing' (E10 "No baseline").
CREATE OR REPLACE FUNCTION public.ew_project_info(p_schema TEXT, p_project UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v JSONB;
BEGIN
  IF p_project IS NULL THEN RETURN NULL; END IF;
  IF p_schema = 'sim' THEN
    v := (SELECT jsonb_build_object(
             'schema', 'sim', 'id', pp.id, 'app', 'simulator',
             'account_id', public.bj_project_account('sim', pp.id),
             'owner_auth_id', pp.user_id,
             'name', pp.project_name, 'code', COALESCE(to_jsonb(pp) ->> 'project_code', to_jsonb(pp) ->> 'practice_code'),
             'budget', to_jsonb(pp) -> 'budget_amount',
             'active', NOT COALESCE((to_jsonb(pp) ->> 'is_deleted')::BOOLEAN, FALSE) AND COALESCE(pp.project_status, '') <> 'closed',
             'in_delivery', pp.project_status = 'executing',
             'created_at', pp.created_at)
            FROM sim.practice_projects pp WHERE pp.id = p_project);
  ELSE
    v := (SELECT jsonb_build_object(
             'schema', 'public', 'id', p.id,
             'app', CASE WHEN a.product_edition = 'planner' THEN 'planner' ELSE 'platform' END,
             'account_id', p.account_id, 'owner_auth_id', NULL,
             'name', p.project_name, 'code', p.project_code,
             'budget', to_jsonb(p) -> 'budget_amount',
             'active', NOT COALESCE(p.is_deleted, FALSE) AND NOT COALESCE((to_jsonb(p) ->> 'is_archived')::BOOLEAN, FALSE)
                       AND NOT COALESCE(ps.is_final_status, FALSE)
                       AND COALESCE(ps.status_code, '') NOT IN ('closed', 'completed', 'cancelled', 'on_hold'),
             'in_delivery', COALESCE(ps.status_code, '') IN ('active', 'at_risk'),
             'created_at', p.created_at)
            FROM public.projects p
            LEFT JOIN public.project_statuses ps ON ps.id = p.status_id
            LEFT JOIN public.accounts a ON a.id = p.account_id
           WHERE p.id = p_project);
  END IF;
  RETURN v;
END;
$$;

-- ── 2. Thresholds: system → organisation → project (E4) ─────────────────────
-- A signal switched off by Admin is off everywhere; otherwise the most specific row wins.
CREATE OR REPLACE FUNCTION public.ew_threshold(p_schema TEXT, p_account UUID, p_project UUID, p_signal TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  s   JSONB;
  t   JSONB := public.ew_tables(p_schema);
  org JSONB;
  prj JSONB;
BEGIN
  s := (SELECT to_jsonb(x) FROM public.early_warning_signals x WHERE x.signal_code = p_signal);
  IF s IS NULL THEN RETURN NULL; END IF;
  org := public.ew_q1(format(
    'SELECT jsonb_build_object(''enabled'', x.is_enabled, ''watch'', x.watch_value, ''at_risk'', x.at_risk_value)
       FROM %s x WHERE x.scope = ''organisation'' AND x.account_id = $1 AND x.signal_code = $4', t ->> 'thresholds'),
    p_account, NULL, NULL, p_signal);
  prj := public.ew_q1(format(
    'SELECT jsonb_build_object(''enabled'', x.is_enabled, ''watch'', x.watch_value, ''at_risk'', x.at_risk_value)
       FROM %s x WHERE x.scope = ''project'' AND x.%I = $1 AND x.signal_code = $4', t ->> 'thresholds', t ->> 'fk'),
    p_project, NULL, NULL, p_signal);
  RETURN jsonb_build_object(
    'enabled', (s ->> 'is_enabled')::BOOLEAN AND COALESCE((prj ->> 'enabled')::BOOLEAN, (org ->> 'enabled')::BOOLEAN, TRUE),
    'watch', COALESCE((prj ->> 'watch')::NUMERIC, (org ->> 'watch')::NUMERIC, (s ->> 'default_watch')::NUMERIC),
    'at_risk', COALESCE((prj ->> 'at_risk')::NUMERIC, (org ->> 'at_risk')::NUMERIC, (s ->> 'default_at_risk')::NUMERIC),
    'source', CASE WHEN prj IS NOT NULL THEN 'project' WHEN org IS NOT NULL THEN 'organisation' ELSE 'system' END,
    'system_watch', s -> 'default_watch', 'system_at_risk', s -> 'default_at_risk', 'system_enabled', s -> 'is_enabled',
    'org', org, 'project', prj);
END;
$$;

-- Latest earlier measurement between two days (value, or a number kept in detail).
CREATE OR REPLACE FUNCTION public.ew_previous(p_schema TEXT, p_project UUID, p_signal TEXT, p_from DATE, p_to DATE, p_key TEXT DEFAULT NULL)
RETURNS NUMERIC
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t JSONB := public.ew_tables(p_schema);
BEGIN
  RETURN (public.ew_q1(format(
    'SELECT jsonb_build_object(''v'', CASE WHEN $4 IS NULL THEN m.value ELSE (m.detail ->> $4)::numeric END)
       FROM %s m
      WHERE m.%I = $1 AND m.signal_code = %L AND m.measured_on BETWEEN $2 AND $3
        AND (CASE WHEN $4 IS NULL THEN m.value ELSE (m.detail ->> $4)::numeric END) IS NOT NULL
      ORDER BY m.measured_on DESC LIMIT 1', t ->> 'measurements', t ->> 'fk', p_signal),
    p_project, p_from, p_to, p_key) ->> 'v')::NUMERIC;
END;
$$;

-- Latest change time of a project's rows in one table (updated_at / created_at, whichever exist).
CREATE OR REPLACE FUNCTION public.ew_last_change(p_table TEXT, p_fk TEXT, p_project UUID)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_expr TEXT;
BEGIN
  IF NOT public.ew_col_exists(p_table, p_fk) THEN RETURN NULL; END IF;
  v_expr := CASE
    WHEN public.ew_col_exists(p_table, 'updated_at') AND public.ew_col_exists(p_table, 'created_at') THEN 'GREATEST(x.updated_at, x.created_at)'
    WHEN public.ew_col_exists(p_table, 'updated_at') THEN 'x.updated_at'
    WHEN public.ew_col_exists(p_table, 'created_at') THEN 'x.created_at'
  END;
  IF v_expr IS NULL THEN RETURN NULL; END IF;
  RETURN (public.ew_q1(format('SELECT jsonb_build_object(''t'', MAX(%s)) FROM %s x WHERE x.%I = $1', v_expr, p_table, p_fk),
                       p_project) ->> 't')::TIMESTAMPTZ;
END;
$$;

-- ── 3. The twelve signal rules (E2, E10, E12) ───────────────────────────────
-- Returns {measured, value, force ('watch' | 'at_risk' | null), extra (text added to the reason), detail}.
CREATE OR REPLACE FUNCTION public.ew_measure(p_schema TEXT, p_project UUID, p_signal TEXT, p_today DATE, p_info JSONB, p_params JSONB)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t       JSONB := public.ew_tables(p_schema);
  v_fk    TEXT := t ->> 'fk';
  v_from  TEXT;
  v_open  TEXT := 'NOT (COALESCE(t.percentage_complete, 0) >= 100 OR t.actual_end_date IS NOT NULL OR COALESCE(ts.is_final_status, FALSE))';
  v_mdate TEXT := 'COALESCE(t.planned_end_date::date, t.due_date::date)';
  v_rfrom TEXT;
  v_ropen TEXT := 'COALESCE(r.status, ''identified'') NOT IN (''closed'', ''realized'')';
  v_high  TEXT := 'COALESCE(r.risk_level, '''') IN (''high'', ''critical'')';
  r       JSONB;
  v_val   NUMERIC;
  v_prev  NUMERIC;
  v_force TEXT;
  v_extra TEXT := '';
  v_win   INT;
  v_snaps JSONB;
  v_c0 NUMERIC; v_c1 NUMERIC; v_c2 NUMERIC;
  v_last  TIMESTAMPTZ;
  v_x     TIMESTAMPTZ;
  v_src   TEXT[];
  v_i     INT;
BEGIN
  v_from := format('FROM %s t LEFT JOIN public.task_statuses ts ON ts.id = t.status_id WHERE t.%I = $1 AND NOT COALESCE(t.is_deleted, FALSE)',
                   t ->> 'tasks', v_fk);
  v_rfrom := format('FROM %s r WHERE r.%I = $1%s', t ->> 'risks', v_fk,
                    CASE WHEN public.ew_col_exists(t ->> 'risks', 'is_deleted') THEN ' AND NOT COALESCE(r.is_deleted, FALSE)' ELSE '' END);

  -- ── Schedule ──
  IF p_signal = 'schedule_float' THEN
    r := public.ew_q1(format(
      'SELECT jsonb_build_object(''calculated'', COUNT(*) FILTER (WHERE t.latest_finish_date IS NOT NULL),
                                 ''min'', MIN(t.slack_days) FILTER (WHERE t.latest_finish_date IS NOT NULL AND %s)) %s',
      v_open, v_from), p_project);
    IF COALESCE((r ->> 'calculated')::INT, 0) = 0 THEN
      RETURN jsonb_build_object('measured', FALSE, 'detail', r);
    END IF;
    v_val := (r ->> 'min')::NUMERIC;
    v_win := COALESCE((p_params ->> 'trend_window_days')::INT, 14);
    v_prev := public.ew_previous(p_schema, p_project, p_signal, p_today - (v_win + 7), p_today - v_win);
    IF v_val IS NOT NULL AND v_prev IS NOT NULL AND v_prev - v_val >= COALESCE((p_params ->> 'trend_fall_days')::NUMERIC, 5) THEN
      v_force := 'watch';
      v_extra := format(', down from %s %s days ago', public.ew_num_text(v_prev), v_win);
    END IF;
    RETURN jsonb_build_object('measured', TRUE, 'value', v_val, 'force', v_force, 'extra', v_extra,
                              'detail', r || jsonb_build_object('previous', v_prev));

  ELSIF p_signal = 'schedule_slippage' THEN
    r := public.ew_q1(format(
      'SELECT jsonb_build_object(
          ''baselined'', COUNT(*) FILTER (WHERE t.baseline_end_date IS NOT NULL),
          ''late_days'', COALESCE(SUM(GREATEST(t.planned_end_date::date - t.baseline_end_date::date, 0))
                         FILTER (WHERE t.baseline_end_date IS NOT NULL AND t.baseline_start_date IS NOT NULL AND t.planned_end_date IS NOT NULL AND %1$s), 0),
          ''baseline_days'', COALESCE(SUM(GREATEST(t.baseline_end_date::date - t.baseline_start_date::date, 1))
                         FILTER (WHERE t.baseline_end_date IS NOT NULL AND t.baseline_start_date IS NOT NULL AND t.planned_end_date IS NOT NULL AND %1$s), 0),
          ''baseline_finish'', MAX(t.baseline_end_date::date),
          ''forecast_finish'', MAX(t.planned_end_date::date) FILTER (WHERE t.baseline_end_date IS NOT NULL)) %2$s',
      v_open, v_from), p_project);
    IF COALESCE((r ->> 'baselined')::INT, 0) = 0 THEN
      RETURN jsonb_build_object('measured', FALSE, 'detail', r);
    END IF;
    v_val := CASE WHEN COALESCE((r ->> 'baseline_days')::NUMERIC, 0) > 0
                  THEN round((r ->> 'late_days')::NUMERIC * 100 / (r ->> 'baseline_days')::NUMERIC, 1) ELSE 0 END;
    IF (r ->> 'forecast_finish')::DATE > (r ->> 'baseline_finish')::DATE THEN
      v_force := 'at_risk';
      v_extra := format(', and the forecast finish (%s) is past the baseline finish (%s)', r ->> 'forecast_finish', r ->> 'baseline_finish');
    ELSE
      v_win := COALESCE((p_params ->> 'trend_window_days')::INT, 14);
      v_prev := public.ew_previous(p_schema, p_project, p_signal, p_today - (v_win + 7), p_today - v_win);
      IF v_prev IS NOT NULL AND v_val > v_prev AND v_val > 0 THEN
        v_force := 'watch';
        v_extra := format(', up from %s%% %s days ago', public.ew_num_text(v_prev), v_win);
      END IF;
    END IF;
    RETURN jsonb_build_object('measured', TRUE, 'value', v_val, 'force', v_force, 'extra', v_extra,
                              'detail', r || jsonb_build_object('previous', v_prev));

  ELSIF p_signal = 'schedule_milestones_not_started' THEN
    r := public.ew_q1(format(
      'SELECT jsonb_build_object(
          ''dated'', COUNT(*) FILTER (WHERE %1$s IS NOT NULL),
          ''days'', MIN(%1$s - $2) FILTER (WHERE %2$s AND %1$s >= $2 AND EXISTS (
              SELECT 1 FROM %3$s d JOIN %4$s pt ON pt.id = d.predecessor_task_id
                LEFT JOIN public.task_statuses pts ON pts.id = pt.status_id
               WHERE d.successor_task_id = t.id AND NOT COALESCE(d.is_deleted, FALSE) AND NOT COALESCE(pt.is_deleted, FALSE)
                 AND pt.actual_start_date IS NULL AND COALESCE(pt.percentage_complete, 0) = 0
                 AND NOT COALESCE(pts.is_final_status, FALSE)))) %5$s AND t.is_milestone = TRUE',
      v_mdate, v_open, t ->> 'deps', t ->> 'tasks', v_from), p_project, p_today);
    IF COALESCE((r ->> 'dated')::INT, 0) = 0 THEN
      RETURN jsonb_build_object('measured', FALSE, 'detail', r);
    END IF;
    RETURN jsonb_build_object('measured', TRUE, 'value', (r ->> 'days')::NUMERIC, 'extra', '', 'detail', r);

  ELSIF p_signal = 'schedule_overdue_milestones' THEN
    r := public.ew_q1(format(
      'SELECT jsonb_build_object(
          ''dated'', COUNT(*) FILTER (WHERE %1$s IS NOT NULL),
          ''overdue'', COUNT(*) FILTER (WHERE %2$s AND %1$s < $2),
          ''max_days'', MAX($2 - %1$s) FILTER (WHERE %2$s AND %1$s < $2)) %3$s AND t.is_milestone = TRUE',
      v_mdate, v_open, v_from), p_project, p_today);
    IF COALESCE((r ->> 'dated')::INT, 0) = 0 THEN
      RETURN jsonb_build_object('measured', FALSE, 'detail', r);
    END IF;
    v_val := COALESCE((r ->> 'overdue')::NUMERIC, 0);
    IF COALESCE((r ->> 'max_days')::INT, 0) > COALESCE((p_params ->> 'overdue_days')::INT, 14) THEN
      v_force := 'at_risk';
      v_extra := format(', one by %s days', r ->> 'max_days');
    END IF;
    RETURN jsonb_build_object('measured', TRUE, 'value', v_val, 'force', v_force, 'extra', v_extra, 'detail', r);

  ELSIF p_signal = 'schedule_no_baseline' THEN
    r := public.ew_q1(format(
      'SELECT jsonb_build_object(''tasks'', COUNT(*), ''baselined'', COUNT(*) FILTER (WHERE t.baseline_end_date IS NOT NULL)) %s',
      v_from), p_project);
    v_val := CASE WHEN COALESCE((p_info ->> 'in_delivery')::BOOLEAN, FALSE)
                   AND COALESCE((r ->> 'tasks')::INT, 0) > 0 AND COALESCE((r ->> 'baselined')::INT, 0) = 0 THEN 1 ELSE 0 END;
    RETURN jsonb_build_object('measured', TRUE, 'value', v_val, 'extra', '', 'detail', r);

  -- ── Risk ──
  ELSIF p_signal IN ('risk_overdue_review', 'risk_rising_exposure', 'risk_new_high') THEN
    IF to_regclass(t ->> 'risks') IS NULL THEN RETURN jsonb_build_object('measured', FALSE); END IF;
    r := public.ew_q1(format(
      'SELECT jsonb_build_object(
          ''risks'', COUNT(*),
          ''open'', COUNT(*) FILTER (WHERE %1$s),
          ''exposure'', COALESCE(SUM(r.risk_score) FILTER (WHERE %1$s), 0),
          ''overdue_high'', COUNT(*) FILTER (WHERE %1$s AND %2$s AND (%3$s OR %4$s)),
          ''new_high'', COUNT(*) FILTER (WHERE %2$s AND %5$s > $2 - COALESCE(($4)::int, 14))) %6$s',
      v_ropen, v_high,
      CASE WHEN public.ew_col_exists(t ->> 'risks', 'next_review_date') THEN 'r.next_review_date::date < $2' ELSE 'FALSE' END,
      CASE WHEN public.ew_col_exists(t ->> 'risks', 'target_mitigation_date') THEN 'r.target_mitigation_date::date < $2' ELSE 'FALSE' END,
      CASE WHEN public.ew_col_exists(t ->> 'risks', 'identified_date') THEN 'COALESCE(r.identified_date::date, r.created_at::date)' ELSE 'r.created_at::date' END,
      v_rfrom), p_project, p_today, NULL, COALESCE(p_params ->> 'window_days', '14'));
    IF COALESCE((r ->> 'risks')::INT, 0) = 0 THEN
      RETURN jsonb_build_object('measured', FALSE, 'detail', r);
    END IF;
    IF p_signal = 'risk_overdue_review' THEN
      RETURN jsonb_build_object('measured', TRUE, 'value', (r ->> 'overdue_high')::NUMERIC, 'extra', '', 'detail', r);
    ELSIF p_signal = 'risk_new_high' THEN
      RETURN jsonb_build_object('measured', TRUE, 'value', (r ->> 'new_high')::NUMERIC, 'extra', '', 'detail', r);
    END IF;
    -- rising exposure: against the exposure kept 30 (to 45) days ago
    v_win := COALESCE((p_params ->> 'window_days')::INT, 30);
    v_prev := public.ew_previous(p_schema, p_project, p_signal, p_today - (v_win + 15), p_today - v_win, 'exposure');
    IF v_prev IS NULL THEN
      RETURN jsonb_build_object('measured', FALSE, 'detail', r);   -- detail keeps today's exposure for later
    END IF;
    v_val := CASE WHEN v_prev = 0 THEN CASE WHEN (r ->> 'exposure')::NUMERIC > 0 THEN 100 ELSE 0 END
                  ELSE round(((r ->> 'exposure')::NUMERIC - v_prev) * 100 / v_prev, 1) END;
    RETURN jsonb_build_object('measured', TRUE, 'value', v_val, 'extra', format(' (from %s to %s)', public.ew_num_text(v_prev), r ->> 'exposure'),
                              'detail', r || jsonb_build_object('previous_exposure', v_prev));

  -- ── Cost (projects with earned-value snapshots only) ──
  ELSIF p_signal IN ('cost_cpi', 'cost_spi', 'cost_eac') THEN
    IF to_regclass(t ->> 'evm') IS NULL THEN RETURN jsonb_build_object('measured', FALSE); END IF;
    v_snaps := public.ew_q1(format(
      'SELECT COALESCE(jsonb_agg(jsonb_build_object(''d'', x.period_date, ''i'', x.idx) ORDER BY x.period_date DESC), ''[]''::jsonb)
         FROM (SELECT e.period_date,
                      CASE WHEN $4 = ''spi'' THEN round(e.earned_value / NULLIF(e.planned_value, 0), 2)
                           ELSE round(e.earned_value / NULLIF(e.actual_cost, 0), 2) END AS idx
                 FROM %s e
                WHERE e.%I = $1 AND e.period_date <= $2
                  AND (CASE WHEN $4 = ''spi'' THEN e.planned_value ELSE e.actual_cost END) > 0
                ORDER BY e.period_date DESC LIMIT 3) x', t ->> 'evm', v_fk),
      p_project, p_today, NULL, CASE WHEN p_signal = 'cost_spi' THEN 'spi' ELSE 'cpi' END);
    IF jsonb_array_length(COALESCE(v_snaps, '[]'::jsonb)) = 0 THEN
      RETURN jsonb_build_object('measured', FALSE);
    END IF;
    v_c0 := (v_snaps -> 0 ->> 'i')::NUMERIC;
    v_c1 := (v_snaps -> 1 ->> 'i')::NUMERIC;
    v_c2 := (v_snaps -> 2 ->> 'i')::NUMERIC;
    IF p_signal = 'cost_eac' THEN
      IF COALESCE((p_info ->> 'budget')::NUMERIC, 0) <= 0 THEN
        RETURN jsonb_build_object('measured', FALSE, 'detail', jsonb_build_object('cpi', v_c0));
      END IF;
      IF COALESCE(v_c0, 0) <= 0 THEN
        v_val := 999;   -- nothing earned yet for money spent: the forecast has no ceiling
      ELSE
        v_val := LEAST(round((1 / v_c0 - 1) * 100, 1), 999);
      END IF;
      RETURN jsonb_build_object('measured', TRUE, 'value', v_val,
        'extra', CASE WHEN COALESCE(v_c0, 0) > 0 THEN format(' (forecast %s against a budget of %s)',
                      round((p_info ->> 'budget')::NUMERIC / v_c0), round((p_info ->> 'budget')::NUMERIC)) ELSE '' END,
        'detail', jsonb_build_object('cpi', v_c0, 'budget', p_info -> 'budget', 'period', v_snaps -> 0 ->> 'd'));
    END IF;
    IF v_c0 IS NOT NULL AND v_c1 IS NOT NULL AND v_c2 IS NOT NULL
       AND jsonb_array_length(v_snaps) >= COALESCE((p_params ->> 'falling_periods')::INT, 3)
       AND v_c0 < v_c1 AND v_c1 < v_c2 THEN
      v_force := 'watch';
      v_extra := format(', falling from %s over the last 3 periods', public.ew_num_text(v_c2));
    END IF;
    RETURN jsonb_build_object('measured', TRUE, 'value', v_c0, 'force', v_force, 'extra', v_extra,
                              'detail', jsonb_build_object('periods', v_snaps));

  -- ── Activity ──
  ELSIF p_signal = 'activity_quiet' THEN
    v_src := CASE WHEN p_info ->> 'app' = 'planner' THEN ARRAY[t ->> 'tasks']
                  ELSE ARRAY[t ->> 'tasks', t ->> 'risks', t ->> 'issues', t ->> 'highlight', t ->> 'checkpoint'] END;
    v_last := (p_info ->> 'created_at')::TIMESTAMPTZ;
    FOR v_i IN 1 .. cardinality(v_src) LOOP
      v_x := public.ew_last_change(v_src[v_i], v_fk, p_project);
      IF v_x IS NOT NULL AND (v_last IS NULL OR v_x > v_last) THEN v_last := v_x; END IF;
    END LOOP;
    IF v_last IS NULL THEN RETURN jsonb_build_object('measured', FALSE); END IF;
    v_val := GREATEST(p_today - v_last::date, 0);
    RETURN jsonb_build_object('measured', TRUE, 'value', v_val, 'extra', '',
                              'detail', jsonb_build_object('last_activity', v_last));
  END IF;

  RETURN jsonb_build_object('measured', FALSE);
END;
$$;

-- ── 4. Evaluate one project (nightly and "Check now" use the same path) ─────
CREATE OR REPLACE FUNCTION public.ew_evaluate(p_schema TEXT, p_project UUID, p_today DATE, p_source TEXT DEFAULT 'nightly')
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  t           JSONB := public.ew_tables(p_schema);
  v_fk        TEXT := t ->> 'fk';
  v_info      JSONB;
  s           RECORD;
  v_th        JSONB;
  v_m         JSONB;
  v_result    TEXT;
  v_value     NUMERIC;
  v_level     TEXT := 'on_track';
  v_prev      JSONB;
  v_reason    TEXT;
  v_open      JSONB;
  v_notify    TEXT;
  v_prev_note TEXT;
  v_users     UUID[];
  v_user      UUID;
  v_lines     TEXT;
  v_sent      INT := 0;
  v_title     TEXT;
BEGIN
  v_info := public.ew_project_info(p_schema, p_project);
  IF v_info IS NULL THEN RETURN NULL; END IF;

  FOR s IN SELECT * FROM public.early_warning_signals x WHERE (v_info ->> 'app') = ANY (x.apps) ORDER BY x.sort_order LOOP
    v_th := public.ew_threshold(p_schema, (v_info ->> 'account_id')::UUID, p_project, s.signal_code);

    IF NOT COALESCE((v_th ->> 'enabled')::BOOLEAN, FALSE) THEN
      -- switched off: no measurement, and any open warning closes
      EXECUTE format('UPDATE %s SET closed_on = $2, updated_at = NOW() WHERE %I = $1 AND signal_code = $3 AND closed_on IS NULL',
                     t ->> 'warnings', v_fk) USING p_project, p_today, s.signal_code;
      CONTINUE;
    END IF;

    v_m := public.ew_measure(p_schema, p_project, s.signal_code, p_today, v_info, s.params);
    v_value := (v_m ->> 'value')::NUMERIC;
    IF NOT COALESCE((v_m ->> 'measured')::BOOLEAN, FALSE) THEN
      v_result := 'not_measured';
    ELSE
      v_result := public.ew_classify(v_value, s.comparison, (v_th ->> 'watch')::NUMERIC, (v_th ->> 'at_risk')::NUMERIC);
      IF v_m ->> 'force' = 'at_risk' THEN
        v_result := 'at_risk';
      ELSIF v_m ->> 'force' = 'watch' AND v_result = 'on_track' THEN
        v_result := 'watch';
      END IF;
    END IF;

    EXECUTE format(
      'INSERT INTO %1$s (%2$I, signal_code, measured_on, value, result, detail)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (%2$I, signal_code, measured_on) DO UPDATE
         SET value = EXCLUDED.value, result = EXCLUDED.result, detail = EXCLUDED.detail, updated_at = NOW()',
      t ->> 'measurements', v_fk)
      USING p_project, s.signal_code, p_today, v_value, v_result, COALESCE(v_m -> 'detail', '{}'::jsonb);

    IF v_result IN ('watch', 'at_risk') THEN
      v_reason := public.ew_render(s.reason_template, v_value, (v_th ->> 'watch')::NUMERIC, (v_th ->> 'at_risk')::NUMERIC, v_m ->> 'extra');
      EXECUTE format(
        'UPDATE %1$s SET level = $3, highest_level = CASE WHEN $3 = ''at_risk'' THEN ''at_risk'' ELSE highest_level END,
                         value = $4, reason = $5, next_step = $6, last_seen_on = $7, updated_at = NOW()
          WHERE %2$I = $1 AND signal_code = $2 AND closed_on IS NULL',
        t ->> 'warnings', v_fk)
        USING p_project, s.signal_code, v_result, v_value, v_reason, s.next_step, p_today;
      EXECUTE format(
        'INSERT INTO %1$s (%2$I, signal_code, level, highest_level, value, reason, next_step, opened_on, last_seen_on)
         SELECT $1, $2, $3, $3, $4, $5, $6, $7, $7
          WHERE NOT EXISTS (SELECT 1 FROM %1$s w WHERE w.%2$I = $1 AND w.signal_code = $2 AND w.closed_on IS NULL)',
        t ->> 'warnings', v_fk)
        USING p_project, s.signal_code, v_result, v_value, v_reason, s.next_step, p_today;
      IF public.ew_level_rank(v_result) > public.ew_level_rank(v_level) THEN v_level := v_result; END IF;
    ELSE
      EXECUTE format('UPDATE %s SET closed_on = $2, updated_at = NOW() WHERE %I = $1 AND signal_code = $3 AND closed_on IS NULL',
                     t ->> 'warnings', v_fk) USING p_project, p_today, s.signal_code;
    END IF;
  END LOOP;

  -- Signals no longer in this app's catalogue (e.g. an organisation that moved to Planner) close too.
  EXECUTE format(
    'UPDATE %1$s w SET closed_on = $2, updated_at = NOW()
      WHERE w.%2$I = $1 AND w.closed_on IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.early_warning_signals x WHERE x.signal_code = w.signal_code AND $3 = ANY (x.apps))',
    t ->> 'warnings', v_fk) USING p_project, p_today, v_info ->> 'app';

  -- Project level and status row.
  v_prev := public.ew_q1(format('SELECT to_jsonb(s) FROM %s s WHERE s.%I = $1', t ->> 'status', v_fk), p_project);
  EXECUTE format(
    'INSERT INTO %1$s AS cur (%2$I, level, previous_level, level_changed_at, last_checked_at, updated_at)
     VALUES ($1, $2, NULL, NOW(), NOW(), NOW())
     ON CONFLICT (%2$I) DO UPDATE SET
       previous_level   = CASE WHEN cur.level <> EXCLUDED.level THEN cur.level ELSE cur.previous_level END,
       level_changed_at = CASE WHEN cur.level <> EXCLUDED.level THEN NOW() ELSE cur.level_changed_at END,
       level            = EXCLUDED.level,
       last_checked_at  = NOW(),
       updated_at       = NOW()',
    t ->> 'status', v_fk) USING p_project, v_level;

  -- E5 / E7: tell the project manager once when the level worsens or a new At-risk warning appears.
  -- Acknowledged warnings still count for the level but never notify again.
  v_open := public.ew_q1(format(
    'SELECT jsonb_build_object(
        ''level'', COALESCE(MAX(CASE w.level WHEN ''at_risk'' THEN 2 WHEN ''watch'' THEN 1 END), 0),
        ''new_at_risk'', COUNT(*) FILTER (WHERE w.level = ''at_risk'' AND w.notified_level IS DISTINCT FROM ''at_risk''),
        ''lines'', string_agg(''- '' || x.label || '': '' || w.reason, E''\n'' ORDER BY CASE w.level WHEN ''at_risk'' THEN 0 ELSE 1 END, x.sort_order))
       FROM %1$s w JOIN public.early_warning_signals x ON x.signal_code = w.signal_code
      WHERE w.%2$I = $1 AND w.closed_on IS NULL AND w.acknowledged_at IS NULL',
    t ->> 'warnings', v_fk), p_project);
  v_notify := CASE (v_open ->> 'level')::INT WHEN 2 THEN 'at_risk' WHEN 1 THEN 'watch' ELSE 'on_track' END;
  v_prev_note := COALESCE(v_prev ->> 'notified_level', 'on_track');

  IF public.ew_level_rank(v_notify) > public.ew_level_rank(v_prev_note) OR COALESCE((v_open ->> 'new_at_risk')::INT, 0) > 0 THEN
    v_users := public.bj_project_role_users(p_schema, p_project, 'project_manager');
    v_lines := left(COALESCE(v_open ->> 'lines', ''), 1500);
    v_title := CASE WHEN p_schema = 'sim' THEN 'Practice: ' ELSE '' END
               || 'Early warning: ' || COALESCE(v_info ->> 'name', 'project') || ' is ' || public.ew_level_label(v_level);
    FOREACH v_user IN ARRAY COALESCE(v_users, ARRAY[]::UUID[]) LOOP
      PERFORM public.bj_notify(v_user, CASE WHEN v_level = 'at_risk' THEN 'warning' ELSE 'info' END, 'early_warning',
        v_title, v_lines, 'early_warning', p_project,
        CASE WHEN p_schema = 'public' THEN p_project END,
        jsonb_build_object('schema', p_schema, 'practice', p_schema = 'sim', 'project_id', p_project,
                           'project_code', v_info ->> 'code', 'level', v_level, 'source', p_source));
      v_sent := v_sent + 1;
    END LOOP;
    EXECUTE format(
      'UPDATE %1$s SET notified_level = level, notified_at = NOW()
        WHERE %2$I = $1 AND closed_on IS NULL AND acknowledged_at IS NULL',
      t ->> 'warnings', v_fk) USING p_project;
  END IF;
  EXECUTE format('UPDATE %s SET notified_level = $2 WHERE %I = $1', t ->> 'status', v_fk) USING p_project, v_notify;

  RETURN jsonb_build_object('project_id', p_project, 'level', v_level,
                            'previous_level', COALESCE(v_prev ->> 'level', 'on_track'),
                            'changed', COALESCE(v_prev ->> 'level', 'on_track') <> v_level,
                            'notified', v_sent);
END;
$$;

-- ── 5. PMO digest (E5): one notice per PMO admin / portfolio / programme manager per night ──
-- Lists the organisation's projects whose level changed since the last digest; never repeats a change.
-- The daily email digest (notifications.daily_digest) emails it according to each person's preferences.
CREATE OR REPLACE FUNCTION public.ew_pmo_digest(p_account UUID)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_rows   JSONB;
  v_users  UUID[];
  v_user   UUID;
  v_sent   INT := 0;
BEGIN
  v_rows := (SELECT jsonb_agg(jsonb_build_object('project_id', p.id, 'code', p.project_code, 'name', p.project_name,
                                                 'from', COALESCE(s.digest_level, 'on_track'), 'to', s.level)
                              ORDER BY public.ew_level_rank(s.level) DESC, p.project_name)
               FROM public.early_warning_project_status s
               JOIN public.projects p ON p.id = s.project_id
              WHERE p.account_id = p_account AND NOT COALESCE(p.is_deleted, FALSE)
                AND s.level IS DISTINCT FROM COALESCE(s.digest_level, 'on_track'));
  IF v_rows IS NULL THEN RETURN 0; END IF;

  v_users := ARRAY(SELECT DISTINCT x FROM (
      SELECT unnest(public.bj_account_admin_users(p_account)) AS x
      UNION
      SELECT ur.user_id FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id AND NOT COALESCE(r.is_deleted, FALSE)
        JOIN public.projects p ON p.id = ur.project_id
       WHERE p.account_id = p_account AND ur.is_active = TRUE AND NOT COALESCE(ur.is_deleted, FALSE)
         AND lower(regexp_replace(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]]+', '_', 'g'), '-', '_', 'g'))
             IN ('portfolio_manager', 'programme_manager', 'program_manager')
    ) u WHERE x IS NOT NULL);

  FOREACH v_user IN ARRAY COALESCE(v_users, ARRAY[]::UUID[]) LOOP
    PERFORM public.bj_notify(v_user, 'info', 'early_warning',
      format('Early warning: %s project(s) changed level', jsonb_array_length(v_rows)),
      (SELECT string_agg(format('- %s (%s): %s → %s', r ->> 'name', r ->> 'code',
                                public.ew_level_label(r ->> 'from'), public.ew_level_label(r ->> 'to')), E'\n')
         FROM jsonb_array_elements(v_rows) r),
      'early_warning_overview', NULL, NULL,
      jsonb_build_object('schema', 'public', 'projects', v_rows));
    v_sent := v_sent + 1;
  END LOOP;

  UPDATE public.early_warning_project_status s SET digest_level = s.level
    FROM public.projects p
   WHERE p.id = s.project_id AND p.account_id = p_account
     AND s.level IS DISTINCT FROM COALESCE(s.digest_level, 'on_track');
  RETURN v_sent;
END;
$$;

-- ── 6. The nightly job (E8; rule 80) ────────────────────────────────────────
-- Context from the tick: {"time_zones": [...]} (organisation time); a manual run covers every zone.
-- {"dry_run": true} counts without writing.
CREATE OR REPLACE FUNCTION public.run_early_warning_nightly(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_dry       BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  v_on        JSONB := '{}'::jsonb;
  v_key       TEXT;
  v_tz        TEXT;
  v_done      INT := 0;
  v_errors    JSONB := '[]'::jsonb;
  v_accounts  UUID[] := ARRAY[]::UUID[];
  v_acc       UUID;
  v_digests   INT := 0;
  p           RECORD;
BEGIN
  -- Platform and Planner projects
  FOR p IN
    SELECT pr.id, pr.account_id, CASE WHEN a.product_edition = 'planner' THEN 'planner' ELSE 'platform' END AS app
      FROM public.projects pr
      JOIN public.accounts a ON a.id = pr.account_id AND NOT COALESCE(a.is_deleted, FALSE)
      LEFT JOIN public.project_statuses ps ON ps.id = pr.status_id
     WHERE NOT COALESCE(pr.is_deleted, FALSE)
       AND NOT COALESCE((to_jsonb(pr) ->> 'is_archived')::BOOLEAN, FALSE)
       AND NOT COALESCE(ps.is_final_status, FALSE)
       AND COALESCE(ps.status_code, '') NOT IN ('closed', 'completed', 'cancelled', 'on_hold')
  LOOP
    v_key := p.app || ':' || p.account_id::TEXT;
    IF NOT (v_on ? v_key) THEN
      v_on := v_on || jsonb_build_object(v_key, public.module_available_for('early_warning', p.app, NULL, p.account_id));
    END IF;
    CONTINUE WHEN NOT (v_on ->> v_key)::BOOLEAN;
    v_tz := public.bj_project_time_zone('public', p.id, p.account_id);
    CONTINUE WHEN NOT public.bj_zone_due(p_context, v_tz);
    v_done := v_done + 1;
    IF NOT v_dry THEN
      BEGIN
        PERFORM public.ew_evaluate('public', p.id, (NOW() AT TIME ZONE v_tz)::date, 'nightly');
        IF p.app = 'platform' AND NOT (p.account_id = ANY (v_accounts)) THEN v_accounts := v_accounts || p.account_id; END IF;
      EXCEPTION WHEN OTHERS THEN
        v_errors := v_errors || jsonb_build_object('schema', 'public', 'project_id', p.id, 'error', SQLERRM);
      END;
    END IF;
  END LOOP;

  -- Simulator practice projects (the learner's own plan, E9)
  FOR p IN
    SELECT pp.id, pp.user_id, public.bj_project_account('sim', pp.id) AS account_id
      FROM sim.practice_projects pp
     WHERE NOT COALESCE((to_jsonb(pp) ->> 'is_deleted')::BOOLEAN, FALSE)
       AND COALESCE(pp.project_status, '') <> 'closed'
  LOOP
    v_key := 'simulator:' || COALESCE(p.user_id::TEXT, '-');
    IF NOT (v_on ? v_key) THEN
      v_on := v_on || jsonb_build_object(v_key, public.module_available_for('early_warning', 'simulator', p.user_id, p.account_id));
    END IF;
    CONTINUE WHEN NOT (v_on ->> v_key)::BOOLEAN;
    v_tz := public.bj_project_time_zone('sim', p.id, p.account_id);
    CONTINUE WHEN NOT public.bj_zone_due(p_context, v_tz);
    v_done := v_done + 1;
    IF NOT v_dry THEN
      BEGIN
        PERFORM public.ew_evaluate('sim', p.id, (NOW() AT TIME ZONE v_tz)::date, 'nightly');
      EXCEPTION WHEN OTHERS THEN
        v_errors := v_errors || jsonb_build_object('schema', 'sim', 'project_id', p.id, 'error', SQLERRM);
      END;
    END IF;
  END LOOP;

  -- PMO digests (Platform organisations checked in this run). Practice projects belong to one learner: no PMO digest.
  IF NOT v_dry THEN
    FOREACH v_acc IN ARRAY v_accounts LOOP
      BEGIN
        v_digests := v_digests + public.ew_pmo_digest(v_acc);
      EXCEPTION WHEN OTHERS THEN
        v_errors := v_errors || jsonb_build_object('account_id', v_acc, 'error', SQLERRM);
      END;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('processed', v_done, 'digests', v_digests, 'dry_run', v_dry,
                            'errors', jsonb_array_length(v_errors), 'error_items', v_errors);
END;
$$;

-- ── 7. Grants: internal only ────────────────────────────────────────────────
DO $$
DECLARE
  fn TEXT;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.ew_q(text,uuid,date,date,text)', 'public.ew_q1(text,uuid,date,date,text)', 'public.ew_col_exists(text,text)',
    'public.ew_level_rank(text)', 'public.ew_level_label(text)', 'public.ew_num_text(numeric)',
    'public.ew_render(text,numeric,numeric,numeric,text)', 'public.ew_classify(numeric,text,numeric,numeric)',
    'public.ew_tables(text)', 'public.ew_project_info(text,uuid)', 'public.ew_threshold(text,uuid,uuid,text)',
    'public.ew_previous(text,uuid,text,date,date,text)', 'public.ew_last_change(text,text,uuid)',
    'public.ew_measure(text,uuid,text,date,jsonb,jsonb)', 'public.ew_evaluate(text,uuid,date,text)',
    'public.ew_pmo_digest(uuid)', 'public.run_early_warning_nightly(jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
  END LOOP;
END $$;

-- ── 8. Job catalogue row (rule 80) ──────────────────────────────────────────
SELECT public.background_job_register(
  p_code => 'early_warning.nightly',
  p_name => 'Early warning check',
  p_kind => 'sql',
  p_description => 'Measures the early-warning signals of every active project of organisations with the Early Warning module (Platform, Planner, Simulator), stores the day''s measurements, opens / closes warnings, notifies project managers and sends PMO digests (v1365).',
  p_owner_system => 'platform',
  p_sql_function => 'public.run_early_warning_nightly',
  p_cron => '0 2 * * *',
  p_time_basis => 'organisation',
  p_timeout_seconds => 1800
);

DO $$ BEGIN RAISE NOTICE 'v1690_early_warning_engine.sql completed'; END $$;
