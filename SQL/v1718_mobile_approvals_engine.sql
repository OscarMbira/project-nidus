-- =============================================================================
-- v1718 — v1370 Approvals and updates on the move (module 5) — engine and client functions
--
-- Each client function exists in both schemas with the same name: public.mobile_approvals_* (platformDb) and
-- sim.mobile_approvals_* (simDb), both calling one public.ma_*_impl(p_schema, …). Every call checks: signed in,
-- module 'mobile_approvals' on for the organisation (Step 0), and that the item is the caller's own.
--
--   mobile_approvals_inbox()                       everything waiting for me, oldest first (M14)
--   mobile_approvals_item(type, ref)               one item: summary + key facts, or "not for you" with no data (M12)
--   mobile_approvals_decide(type, ref, decision, justification)
--                                                  approve / reject with a required justification (rule 53),
--                                                  with the same effect as that type's own page (plan §1)
--   mobile_approvals_contact_get() / _set(p)       my channels and consent (M3, M5)
--   mobile_approvals_number_start(phone, channel)  send a one-time code (Simulator: shown on screen, M13)
--   mobile_approvals_number_confirm(code)          confirm my number
--   mobile_approvals_number_remove()               remove my number and WhatsApp / SMS consent
--   mobile_approvals_settings_get() / _set(p)      organisation: WhatsApp / SMS switch + notice, reminder days (M5, M10)
--   sim.mobile_approvals_preview_list() / _read(id) Simulator phone preview (M13)
--
-- Approval types (item_type): mandate · change_request · benefits_review_plan · record_signoff · stage_gate ·
-- timesheet · work_authorisation. Simulator: change_request, benefits_review_plan, record_signoff, timesheet,
-- work_authorisation (practice briefs have no "submitted" step and Simulator stage gates are decided by the
-- simulated board, not a person — plan §7).
-- Who approves (M16 + plan §1): mandates and stage gates → the project's executive, else the sponsor; change
-- requests → current approver; benefits review plans → the approval row's approver (Simulator: sponsor, else the
-- learner); record sign-offs → the authoriser; timesheets → the role in timesheet_approval_settings (default the
-- project manager); work authorisations → the primary approver. Simulator falls back to the practice project's
-- learner so practice items always reach someone.
-- Idempotent. Run after v1717.
-- =============================================================================

-- ── 0. Helpers ───────────────────────────────────────────────────────────────
-- A person's public.users id from either their users id or their sign-in (auth) id.
CREATE OR REPLACE FUNCTION public.ma_user(p UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE((SELECT u.id FROM public.users u WHERE u.id = p LIMIT 1),
                  (SELECT u.id FROM public.users u WHERE u.auth_user_id = p LIMIT 1));
$$;

CREATE OR REPLACE FUNCTION public.ma_auth(p_user UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT u.auth_user_id FROM public.users u WHERE u.id = p_user;
$$;

CREATE OR REPLACE FUNCTION public.ma_me()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT public.ma_user(auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.ma_type_label(p_type TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_type
    WHEN 'mandate' THEN 'Mandate'
    WHEN 'change_request' THEN 'Change request'
    WHEN 'benefits_review_plan' THEN 'Benefits review plan'
    WHEN 'record_signoff' THEN 'Record sign-off'
    WHEN 'stage_gate' THEN 'Stage gate review'
    WHEN 'timesheet' THEN 'Timesheet'
    WHEN 'work_authorisation' THEN 'Work authorisation'
    ELSE initcap(replace(COALESCE(p_type, ''), '_', ' ')) END;
$$;

CREATE OR REPLACE FUNCTION public.ma_project_account(p_schema TEXT, p_project UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN public.bj_project_account('sim', p_project)
              ELSE (SELECT p.account_id FROM public.projects p WHERE p.id = p_project) END;
$$;

CREATE OR REPLACE FUNCTION public.ma_project_code(p_schema TEXT, p_project UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN (SELECT COALESCE(NULLIF(pp.project_code, ''), NULLIF(pp.practice_code, ''), pp.project_name)
                                            FROM sim.practice_projects pp WHERE pp.id = p_project)
              ELSE (SELECT COALESCE(NULLIF(p.project_code, ''), p.project_name) FROM public.projects p WHERE p.id = p_project) END;
$$;

CREATE OR REPLACE FUNCTION public.ma_project_name(p_schema TEXT, p_project UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN (SELECT pp.project_name FROM sim.practice_projects pp WHERE pp.id = p_project)
              ELSE (SELECT p.project_name FROM public.projects p WHERE p.id = p_project) END;
$$;

-- The app of a schema / organisation (Platform or Planner for public; Simulator for sim).
CREATE OR REPLACE FUNCTION public.ma_app(p_schema TEXT, p_account UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN 'simulator'
              WHEN (SELECT a.product_edition FROM public.accounts a WHERE a.id = p_account) = 'planner' THEN 'planner'
              ELSE 'platform' END;
$$;

-- Module check for a given person and organisation (also used by triggers and jobs, where auth.uid() is the
-- person who made the change or NULL).
CREATE OR REPLACE FUNCTION public.ma_module_on_for(p_schema TEXT, p_account UUID, p_auth UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT p_account IS NOT NULL
     AND public.ma_app(p_schema, p_account) IN ('platform', 'simulator')
     AND public.module_available_for('mobile_approvals', public.ma_app(p_schema, p_account), p_auth, p_account);
$$;

-- The project of a record sign-off: the governed record's project_id (public) / practice_project_id (sim).
CREATE OR REPLACE FUNCTION public.ma_signoff_project(p_schema TEXT, p_table TEXT, p_record UUID)
RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_rel TEXT := p_schema || '.' || COALESCE(p_table, '');
  v_col TEXT := CASE WHEN p_schema = 'sim' THEN 'practice_project_id' ELSE 'project_id' END;
  v     UUID;
  r     RECORD;
BEGIN
  IF p_table IS NULL OR p_table !~ '^[a-z][a-z0-9_]*$' OR to_regclass(v_rel) IS NULL THEN RETURN NULL; END IF;
  IF NOT public.ew_col_exists(v_rel, v_col) THEN
    IF p_schema = 'sim' AND public.ew_col_exists(v_rel, 'project_id') THEN v_col := 'project_id'; ELSE RETURN NULL; END IF;
  END IF;
  FOR r IN EXECUTE format('SELECT %I AS pid FROM %s WHERE id = $1', v_col, v_rel) USING p_record LOOP
    v := r.pid;
  END LOOP;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

-- Timesheet approver for a project: the role set in timesheet_approval_settings (project row, else organisation
-- row), default the project manager.
CREATE OR REPLACE FUNCTION public.ma_timesheet_approver(p_project UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  WITH p AS (SELECT * FROM public.projects WHERE id = p_project),
       r AS (SELECT COALESCE(
               (SELECT s.approver_role FROM public.timesheet_approval_settings s WHERE s.project_id = p_project AND NOT s.is_deleted LIMIT 1),
               (SELECT s.approver_role FROM public.timesheet_approval_settings s, p
                 WHERE s.account_id = p.account_id AND s.project_id IS NULL AND NOT s.is_deleted LIMIT 1),
               'project_manager') AS role)
  SELECT public.ma_user(CASE (SELECT role FROM r)
           WHEN 'sponsor' THEN COALESCE((SELECT sponsor_user_id FROM p), (SELECT project_manager_user_id FROM p))
           WHEN 'executive' THEN COALESCE((SELECT executive_user_id FROM p), (SELECT sponsor_user_id FROM p), (SELECT project_manager_user_id FROM p))
           ELSE (SELECT project_manager_user_id FROM p) END);
$$;

-- ── 1. Everything waiting for a decision ─────────────────────────────────────
-- p_type / p_item narrow the result (one item, for triggers and the item page). Approver / requester are
-- public.users ids; approver NULL means "nobody set" (M16: the project manager is told once).
CREATE OR REPLACE FUNCTION public.ma_items(p_schema TEXT, p_type TEXT DEFAULT NULL, p_item UUID DEFAULT NULL)
RETURNS TABLE (item_type TEXT, item_id UUID, item_ref TEXT, title TEXT, project_id UUID, approver_id UUID,
               requester_id UUID, requested_at TIMESTAMPTZ, record_id UUID)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_schema = 'sim' THEN
    IF p_type IS NULL OR p_type = 'change_request' THEN
      RETURN QUERY
      SELECT 'change_request'::TEXT, cr.id, COALESCE(NULLIF(cr.change_reference, ''), cr.id::TEXT), cr.change_title::TEXT,
             cr.practice_project_id, public.ma_user(COALESCE(cr.current_approver_user_id, pp.user_id)),
             public.ma_user(COALESCE(cr.submitted_by, cr.created_by)), cr.created_at::TIMESTAMPTZ, cr.id
        FROM sim.practice_change_requests cr
        JOIN sim.practice_projects pp ON pp.id = cr.practice_project_id
       WHERE cr.status IN ('pending-approval', 'pending_review') AND NOT COALESCE(cr.is_deleted, FALSE)
         AND (p_item IS NULL OR cr.id = p_item);
    END IF;
    IF p_type IS NULL OR p_type = 'benefits_review_plan' THEN
      RETURN QUERY
      SELECT 'benefits_review_plan'::TEXT, b.id, b.id::TEXT, b.plan_title::TEXT, b.practice_project_id,
             public.ma_user(COALESCE(pp.sponsor_user_id, pp.user_id)), public.ma_user(COALESCE(b.author_user_id, b.created_by)),
             COALESCE(b.updated_at, b.created_at)::TIMESTAMPTZ, b.id
        FROM sim.practice_benefits_review_plans b
        JOIN sim.practice_projects pp ON pp.id = b.practice_project_id
       WHERE b.status = 'pending_approval' AND NOT COALESCE(b.is_deleted, FALSE)
         AND (p_item IS NULL OR b.id = p_item);
    END IF;
    IF p_type IS NULL OR p_type = 'record_signoff' THEN
      RETURN QUERY
      SELECT 'record_signoff'::TEXT, r.id, r.id::TEXT,
             (initcap(replace(r.record_type, '_', ' ')) || ' — changes to approve')::TEXT,
             public.ma_signoff_project('sim', r.table_name, r.record_id), public.ma_user(r.authoriser_id),
             public.ma_user(r.submitted_by), COALESCE(r.activated_at, r.submitted_at), r.record_id
        FROM sim.record_authorisation_requests r
       WHERE r.status = 'pending' AND (p_item IS NULL OR r.id = p_item);
    END IF;
    IF p_type IS NULL OR p_type = 'timesheet' THEN
      RETURN QUERY
      SELECT 'timesheet'::TEXT, t.id, t.id::TEXT,
             ('Timesheet, week of ' || to_char(t.week_start_date, 'DD Mon YYYY'))::TEXT,
             t.project_id, public.ma_user(COALESCE(pp.project_manager_user_id, pp.user_id)), public.ma_user(t.user_id),
             COALESCE(t.submitted_at, t.updated_at), t.id
        FROM sim.timesheets t
        JOIN sim.practice_projects pp ON pp.id = t.project_id
       WHERE t.approval_status IN ('submitted', 'under_review') AND NOT t.is_deleted
         AND (p_item IS NULL OR t.id = p_item);
    END IF;
    IF p_type IS NULL OR p_type = 'work_authorisation' THEN
      RETURN QUERY
      SELECT 'work_authorisation'::TEXT, w.id, COALESCE(NULLIF(w.reference_code, ''), w.id::TEXT), w.title::TEXT,
             w.practice_project_id, public.ma_user(COALESCE(w.primary_approver_user_id, pp.user_id)),
             public.ma_user(w.requested_by), w.updated_at::TIMESTAMPTZ, w.id
        FROM sim.work_authorisations w
        JOIN sim.practice_projects pp ON pp.id = w.practice_project_id
       WHERE w.status = 'in_review' AND NOT COALESCE(w.is_deleted, FALSE)
         AND (p_item IS NULL OR w.id = p_item);
    END IF;
    RETURN;
  END IF;

  IF p_type IS NULL OR p_type = 'mandate' THEN
    RETURN QUERY
    SELECT 'mandate'::TEXT, ma.id, COALESCE(NULLIF(pm.mandate_reference, ''), ma.id::TEXT), pm.mandate_title::TEXT,
           pm.project_id, public.ma_user(COALESCE(p.executive_user_id, p.sponsor_user_id)), public.ma_user(ma.created_by),
           ma.created_at::TIMESTAMPTZ, pm.id
      FROM public.mandate_approvals ma
      JOIN public.project_mandates pm ON pm.id = ma.mandate_id
      LEFT JOIN public.projects p ON p.id = pm.project_id
     WHERE ma.approval_status = 'pending' AND NOT COALESCE(pm.is_deleted, FALSE)
       AND (p_item IS NULL OR ma.id = p_item);
  END IF;
  IF p_type IS NULL OR p_type = 'change_request' THEN
    RETURN QUERY
    SELECT 'change_request'::TEXT, cr.id, COALESCE(NULLIF(cr.change_reference, ''), cr.id::TEXT), cr.change_title::TEXT,
           cr.project_id, public.ma_user(cr.current_approver_user_id), public.ma_user(COALESCE(cr.submitted_by, cr.created_by)),
           cr.created_at::TIMESTAMPTZ, cr.id
      FROM public.change_requests cr
     WHERE cr.status IN ('pending-approval', 'pending_review') AND NOT COALESCE(cr.is_deleted, FALSE)
       AND (p_item IS NULL OR cr.id = p_item);
  END IF;
  IF p_type IS NULL OR p_type = 'benefits_review_plan' THEN
    RETURN QUERY
    SELECT 'benefits_review_plan'::TEXT, bpa.id, COALESCE(NULLIF(brp.document_ref, ''), bpa.id::TEXT), brp.plan_title::TEXT,
           brp.project_id, public.ma_user(bpa.approver_user_id), public.ma_user(bpa.created_by),
           bpa.created_at::TIMESTAMPTZ, brp.id
      FROM public.benefits_review_plan_approvals bpa
      JOIN public.benefits_review_plans brp ON brp.id = bpa.review_plan_id
     WHERE bpa.approval_status = 'pending' AND NOT COALESCE(brp.is_deleted, FALSE)
       AND (p_item IS NULL OR bpa.id = p_item);
  END IF;
  IF p_type IS NULL OR p_type = 'record_signoff' THEN
    RETURN QUERY
    SELECT 'record_signoff'::TEXT, r.id, r.id::TEXT,
           (initcap(replace(r.record_type, '_', ' ')) || ' — changes to approve')::TEXT,
           public.ma_signoff_project('public', r.table_name, r.record_id), public.ma_user(r.authoriser_id),
           public.ma_user(r.submitted_by), COALESCE(r.activated_at, r.submitted_at), r.record_id
      FROM public.record_authorisation_requests r
     WHERE r.status = 'pending' AND (p_item IS NULL OR r.id = p_item);
  END IF;
  IF p_type IS NULL OR p_type = 'stage_gate' THEN
    RETURN QUERY
    SELECT 'stage_gate'::TEXT, s.id, s.id::TEXT, s.gate_name::TEXT, s.project_id,
           public.ma_user(COALESCE(p.executive_user_id, p.sponsor_user_id)), public.ma_user(s.created_by),
           COALESCE(s.updated_at, s.created_at)::TIMESTAMPTZ, s.id
      FROM public.stage_gate_reviews s
      LEFT JOIN public.projects p ON p.id = s.project_id
     WHERE s.status = 'pending' AND NOT COALESCE(s.is_deleted, FALSE)
       AND (p_item IS NULL OR s.id = p_item);
  END IF;
  IF p_type IS NULL OR p_type = 'timesheet' THEN
    RETURN QUERY
    SELECT 'timesheet'::TEXT, t.id, t.id::TEXT,
           ('Timesheet, week of ' || to_char(t.week_start_date, 'DD Mon YYYY'))::TEXT,
           t.project_id, public.ma_timesheet_approver(t.project_id), public.ma_user(t.user_id),
           COALESCE(t.submitted_at, t.updated_at), t.id
      FROM public.timesheets t
     WHERE t.approval_status IN ('submitted', 'under_review') AND NOT t.is_deleted
       AND (p_item IS NULL OR t.id = p_item);
  END IF;
  IF p_type IS NULL OR p_type = 'work_authorisation' THEN
    RETURN QUERY
    SELECT 'work_authorisation'::TEXT, w.id, COALESCE(NULLIF(w.reference_code, ''), w.id::TEXT), w.title::TEXT,
           w.project_id, public.ma_user(w.primary_approver_user_id), public.ma_user(w.requested_by),
           w.updated_at::TIMESTAMPTZ, w.id
      FROM public.work_authorisations w
     WHERE w.status = 'in_review' AND NOT w.is_deleted
       AND (p_item IS NULL OR w.id = p_item);
  END IF;
END;
$$;

-- One waiting item from the type and the reference shown in links (display reference or id).
CREATE OR REPLACE FUNCTION public.ma_find(p_schema TEXT, p_type TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT to_jsonb(i) FROM public.ma_items(p_schema, p_type) i
   WHERE i.item_ref = btrim(p_ref) OR i.item_id::TEXT = btrim(p_ref) OR i.record_id::TEXT = btrim(p_ref)
   ORDER BY (i.item_ref = btrim(p_ref)) DESC, i.requested_at
   LIMIT 1;
$$;

-- Key facts for the summary (M14): a short list of { label, value }.
CREATE OR REPLACE FUNCTION public.ma_facts(p_schema TEXT, p_type TEXT, p_item UUID, p_account UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_fmt   TEXT := COALESCE(public.bj_account_date_format(p_account), 'DD MMM YYYY');
  v       JSONB := '[]'::jsonb;
  r       RECORD;
  v_keys  TEXT;
BEGIN
  IF p_type = 'mandate' AND p_schema = 'public' THEN
    FOR r IN SELECT pm.purpose, pm.version_number, pm.proposed_executive_name
               FROM public.mandate_approvals ma JOIN public.project_mandates pm ON pm.id = ma.mandate_id WHERE ma.id = p_item LOOP
      v := jsonb_build_array(
        jsonb_build_object('label', 'Purpose', 'value', left(r.purpose, 280)),
        jsonb_build_object('label', 'Version', 'value', r.version_number),
        jsonb_build_object('label', 'Proposed executive', 'value', r.proposed_executive_name));
    END LOOP;
  ELSIF p_type = 'change_request' THEN
    IF p_schema = 'sim' THEN
      FOR r IN SELECT cr.priority, cr.impact_summary, cr.approval_required_by_date, cr.reason_for_change
                 FROM sim.practice_change_requests cr WHERE cr.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Priority', 'value', initcap(r.priority)),
          jsonb_build_object('label', 'Decision needed by', 'value', public.bj_format_date(r.approval_required_by_date, v_fmt)),
          jsonb_build_object('label', 'Impact', 'value', left(r.impact_summary, 280)),
          jsonb_build_object('label', 'Reason for change', 'value', left(r.reason_for_change, 280)));
      END LOOP;
    ELSE
      FOR r IN SELECT cr.priority, cr.impact_summary, cr.approval_required_by_date, cr.reason_for_change
                 FROM public.change_requests cr WHERE cr.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Priority', 'value', initcap(r.priority)),
          jsonb_build_object('label', 'Decision needed by', 'value', public.bj_format_date(r.approval_required_by_date, v_fmt)),
          jsonb_build_object('label', 'Impact', 'value', left(r.impact_summary, 280)),
          jsonb_build_object('label', 'Reason for change', 'value', left(r.reason_for_change, 280)));
      END LOOP;
    END IF;
  ELSIF p_type = 'benefits_review_plan' THEN
    IF p_schema = 'sim' THEN
      FOR r IN SELECT b.version_number, b.plan_date, b.performance_review_frequency
                 FROM sim.practice_benefits_review_plans b WHERE b.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Version', 'value', r.version_number),
          jsonb_build_object('label', 'Plan date', 'value', public.bj_format_date(r.plan_date, v_fmt)),
          jsonb_build_object('label', 'Review frequency', 'value', r.performance_review_frequency));
      END LOOP;
    ELSE
      FOR r IN SELECT COALESCE(bpa.version_approved, brp.version_number) AS version_number, brp.plan_date, brp.performance_review_frequency
                 FROM public.benefits_review_plan_approvals bpa JOIN public.benefits_review_plans brp ON brp.id = bpa.review_plan_id
                WHERE bpa.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Version', 'value', r.version_number),
          jsonb_build_object('label', 'Plan date', 'value', public.bj_format_date(r.plan_date, v_fmt)),
          jsonb_build_object('label', 'Review frequency', 'value', r.performance_review_frequency));
      END LOOP;
    END IF;
  ELSIF p_type = 'record_signoff' THEN
    IF p_schema = 'sim' THEN
      FOR r IN SELECT x.record_type, x.table_name, x.record_id, x.approval_level, x.submission_notes
                 FROM sim.record_authorisation_requests x WHERE x.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Record type', 'value', initcap(replace(r.record_type, '_', ' '))),
          jsonb_build_object('label', 'Approval level', 'value', r.approval_level::TEXT),
          jsonb_build_object('label', 'Submission notes', 'value', left(r.submission_notes, 280)));
      END LOOP;
    ELSE
      FOR r IN SELECT x.record_type, x.table_name, x.record_id, x.approval_level, x.submission_notes
                 FROM public.record_authorisation_requests x WHERE x.id = p_item LOOP
        BEGIN
          v_keys := (SELECT string_agg(initcap(replace(k, '_', ' ')), ', ' ORDER BY k)
                       FROM jsonb_object_keys(public.get_pending_changes(r.table_name, r.record_id)) k);
        EXCEPTION WHEN OTHERS THEN
          v_keys := NULL;
        END;
        v := jsonb_build_array(
          jsonb_build_object('label', 'Record type', 'value', initcap(replace(r.record_type, '_', ' '))),
          jsonb_build_object('label', 'Fields changed', 'value', COALESCE(v_keys, 'Open the full record to compare')),
          jsonb_build_object('label', 'Approval level', 'value', r.approval_level::TEXT),
          jsonb_build_object('label', 'Submission notes', 'value', left(r.submission_notes, 280)));
      END LOOP;
    END IF;
  ELSIF p_type = 'stage_gate' AND p_schema = 'public' THEN
    FOR r IN SELECT s.stage, s.notes FROM public.stage_gate_reviews s WHERE s.id = p_item LOOP
      v := jsonb_build_array(
        jsonb_build_object('label', 'Stage', 'value', r.stage),
        jsonb_build_object('label', 'Notes', 'value', left(r.notes, 280)));
    END LOOP;
  ELSIF p_type = 'timesheet' THEN
    IF p_schema = 'sim' THEN
      FOR r IN SELECT t.user_id, t.week_start_date, t.week_end_date, t.total_hours FROM sim.timesheets t WHERE t.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Person', 'value', public.bac_user_name(public.ma_user(r.user_id))),
          jsonb_build_object('label', 'Week', 'value', public.bj_format_date(r.week_start_date, v_fmt) || ' – ' || public.bj_format_date(r.week_end_date, v_fmt)),
          jsonb_build_object('label', 'Total hours', 'value', trim(to_char(r.total_hours, 'FM9999990.##'))));
      END LOOP;
    ELSE
      FOR r IN SELECT t.user_id, t.week_start_date, t.week_end_date, t.total_hours FROM public.timesheets t WHERE t.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Person', 'value', public.bac_user_name(public.ma_user(r.user_id))),
          jsonb_build_object('label', 'Week', 'value', public.bj_format_date(r.week_start_date, v_fmt) || ' – ' || public.bj_format_date(r.week_end_date, v_fmt)),
          jsonb_build_object('label', 'Total hours', 'value', trim(to_char(r.total_hours, 'FM9999990.##'))));
      END LOOP;
    END IF;
  ELSIF p_type = 'work_authorisation' THEN
    IF p_schema = 'sim' THEN
      FOR r IN SELECT w.action_type, w.planned_start_date, w.planned_end_date, w.rationale, w.risk_impact_summary
                 FROM sim.work_authorisations w WHERE w.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Action', 'value', initcap(replace(r.action_type, '_', ' '))),
          jsonb_build_object('label', 'Planned', 'value', concat_ws(' – ', public.bj_format_date(r.planned_start_date, v_fmt), public.bj_format_date(r.planned_end_date, v_fmt))),
          jsonb_build_object('label', 'Rationale', 'value', left(r.rationale, 280)),
          jsonb_build_object('label', 'Risk impact', 'value', left(r.risk_impact_summary, 280)));
      END LOOP;
    ELSE
      FOR r IN SELECT w.action_type, w.planned_start_date, w.planned_end_date, w.rationale, w.risk_impact_summary
                 FROM public.work_authorisations w WHERE w.id = p_item LOOP
        v := jsonb_build_array(
          jsonb_build_object('label', 'Action', 'value', initcap(replace(r.action_type, '_', ' '))),
          jsonb_build_object('label', 'Planned', 'value', concat_ws(' – ', public.bj_format_date(r.planned_start_date, v_fmt), public.bj_format_date(r.planned_end_date, v_fmt))),
          jsonb_build_object('label', 'Rationale', 'value', left(r.rationale, 280)),
          jsonb_build_object('label', 'Risk impact', 'value', left(r.risk_impact_summary, 280)));
      END LOOP;
    END IF;
  END IF;
  -- Drop empty facts.
  RETURN COALESCE((SELECT jsonb_agg(f) FROM jsonb_array_elements(v) f WHERE COALESCE(btrim(f ->> 'value'), '') <> ''), '[]'::jsonb);
END;
$$;

-- An item as the client sees it (no internal approver ids).
CREATE OR REPLACE FUNCTION public.ma_item_json(p_schema TEXT, p_item JSONB)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT jsonb_build_object(
    'item_type', p_item ->> 'item_type',
    'type_label', public.ma_type_label(p_item ->> 'item_type'),
    'item_ref', p_item ->> 'item_ref',
    'item_id', p_item ->> 'item_id',
    'record_id', p_item ->> 'record_id',
    'title', p_item ->> 'title',
    'project_id', p_item ->> 'project_id',
    'project_code', public.ma_project_code(p_schema, (p_item ->> 'project_id')::UUID),
    'project_name', public.ma_project_name(p_schema, (p_item ->> 'project_id')::UUID),
    'requester_name', public.bac_user_name((p_item ->> 'requester_id')::UUID),
    'requested_at', p_item ->> 'requested_at',
    'days_waiting', GREATEST(0, (CURRENT_DATE - ((p_item ->> 'requested_at')::TIMESTAMPTZ)::DATE)));
$$;

-- ── 2. Inbox, item, decide (M1, M2, M12, M14; rule 53) ───────────────────────
CREATE OR REPLACE FUNCTION public.ma_inbox_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me      UUID := public.ma_me();
  v_account UUID;
BEGIN
  IF auth.uid() IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_account := public.fc_reader_account(p_schema);
  IF NOT public.ma_module_on_for(p_schema, v_account, auth.uid()) THEN
    RETURN jsonb_build_object('module_on', FALSE, 'items', '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object(
    'module_on', TRUE,
    'items', COALESCE((
      SELECT jsonb_agg(public.ma_item_json(p_schema, to_jsonb(i)) ORDER BY i.requested_at, i.title)
        FROM public.ma_items(p_schema) i
       WHERE i.approver_id = v_me
         AND public.ma_module_on_for(p_schema, public.ma_project_account(p_schema, i.project_id), auth.uid())), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_item_impl(p_schema TEXT, p_type TEXT, p_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me      UUID := public.ma_me();
  v_item    JSONB;
  v_account UUID;
BEGIN
  IF auth.uid() IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF NOT public.ma_module_on_for(p_schema, public.fc_reader_account(p_schema), auth.uid()) THEN
    RETURN jsonb_build_object('status', 'module_off');
  END IF;
  v_item := public.ma_find(p_schema, p_type, p_ref);
  IF v_item IS NULL THEN
    RETURN jsonb_build_object('status', 'not_waiting', 'type_label', public.ma_type_label(p_type));
  END IF;
  -- Nothing about the record is returned to anyone but its approver (M12).
  IF (v_item ->> 'approver_id')::UUID IS DISTINCT FROM v_me THEN
    RETURN jsonb_build_object('status', 'not_for_you', 'type_label', public.ma_type_label(p_type));
  END IF;
  v_account := public.ma_project_account(p_schema, (v_item ->> 'project_id')::UUID);
  RETURN jsonb_build_object('status', 'waiting')
      || public.ma_item_json(p_schema, v_item)
      || jsonb_build_object('facts', public.ma_facts(p_schema, p_type, (v_item ->> 'item_id')::UUID, v_account));
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_decide_impl(p_schema TEXT, p_type TEXT, p_ref TEXT, p_decision TEXT, p_justification TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me       UUID := public.ma_me();
  v_auth     UUID := auth.uid();
  v_dec      TEXT := lower(btrim(COALESCE(p_decision, '')));
  v_status   TEXT;
  v_note     TEXT := btrim(COALESCE(p_justification, ''));
  v_item     JSONB;
  v_id       UUID;
  v_record   UUID;
  v_result   JSONB;
BEGIN
  IF v_auth IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF v_dec NOT IN ('approve', 'reject') THEN RAISE EXCEPTION 'Choose Approve or Reject.' USING ERRCODE = '22023'; END IF;
  IF v_note = '' THEN RAISE EXCEPTION 'Write a justification before you approve or reject.' USING ERRCODE = '22023'; END IF;
  IF char_length(v_note) > 2000 THEN RAISE EXCEPTION 'The justification can be at most 2000 characters.' USING ERRCODE = '22023'; END IF;
  v_status := CASE v_dec WHEN 'approve' THEN 'approved' ELSE 'rejected' END;

  v_item := public.ma_find(p_schema, p_type, p_ref);
  IF v_item IS NULL THEN
    RAISE EXCEPTION 'This approval is no longer waiting for a decision.' USING ERRCODE = 'P0002';
  END IF;
  IF (v_item ->> 'approver_id')::UUID IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'This approval is not for you.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.ma_module_on_for(p_schema, public.ma_project_account(p_schema, (v_item ->> 'project_id')::UUID), v_auth) THEN
    RAISE EXCEPTION 'Approvals on the move is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  v_id := (v_item ->> 'item_id')::UUID;
  v_record := (v_item ->> 'record_id')::UUID;

  -- Each branch does what that type's own page does (plan §1).
  IF p_schema = 'public' AND p_type = 'mandate' THEN
    -- mandateWorkflowService.approveMandate / rejectMandate
    UPDATE public.mandate_approvals
       SET approval_status = v_status, approval_comments = v_note, approval_date = CURRENT_DATE, approval_at = NOW(),
           approver_name = public.bac_user_name(v_me), updated_by = v_me, updated_at = NOW()
     WHERE id = v_id;
    UPDATE public.project_mandates SET document_status = v_status, updated_by = v_me, updated_at = NOW() WHERE id = v_record;
  ELSIF p_type = 'change_request' THEN
    -- Change request status decision (status + reason), as the register's approval status.
    IF p_schema = 'sim' THEN
      UPDATE sim.practice_change_requests SET status = v_status, status_reason = v_note, updated_by = v_auth, updated_at = NOW() WHERE id = v_id;
    ELSE
      UPDATE public.change_requests SET status = v_status, status_reason = v_note, updated_by = v_me, updated_at = NOW() WHERE id = v_id;
    END IF;
  ELSIF p_type = 'benefits_review_plan' THEN
    IF p_schema = 'sim' THEN
      UPDATE sim.practice_benefits_review_plans
         SET status = CASE v_status WHEN 'approved' THEN 'approved' ELSE 'draft' END, updated_at = NOW()
       WHERE id = v_id;
    ELSE
      -- benefitsReviewPlanService.updateApprovalStatus; the plan becomes approved when no approval is still open
      -- and none was rejected.
      UPDATE public.benefits_review_plan_approvals
         SET approval_status = v_status, comments = v_note, updated_by = v_me, updated_at = NOW(),
             approval_date = CASE WHEN v_status = 'approved' THEN CURRENT_DATE ELSE approval_date END
       WHERE id = v_id;
      IF NOT EXISTS (SELECT 1 FROM public.benefits_review_plan_approvals a
                      WHERE a.review_plan_id = v_record AND a.approval_status IN ('pending', 'requested_changes', 'rejected')) THEN
        UPDATE public.benefits_review_plans SET status = 'approved', updated_by = v_me, updated_at = NOW() WHERE id = v_record;
      END IF;
    END IF;
  ELSIF p_type = 'record_signoff' THEN
    IF p_schema = 'sim' THEN
      v_result := sim.process_authoriser_decision(v_id, v_status, v_note);
    ELSE
      v_result := public.process_authoriser_decision(v_id, v_status, v_note);
    END IF;
    IF NOT COALESCE((v_result ->> 'success')::BOOLEAN, FALSE) THEN
      RAISE EXCEPTION '%', COALESCE(v_result ->> 'error', 'The sign-off could not be recorded.') USING ERRCODE = 'P0001';
    END IF;
  ELSIF p_schema = 'public' AND p_type = 'stage_gate' THEN
    UPDATE public.stage_gate_reviews
       SET status = v_status, decision_date = CURRENT_DATE, outcome = v_note, updated_by = v_me, updated_at = NOW()
     WHERE id = v_id;
  ELSIF p_type = 'timesheet' THEN
    -- timesheetPeriodService.decideWeeklyTimesheet
    IF p_schema = 'sim' THEN
      INSERT INTO sim.timesheet_approvals (timesheet_id, approver_user_id, approval_status, approval_comment, decided_at)
      VALUES (v_id, v_auth, v_status, v_note, NOW());
      UPDATE sim.timesheets SET approval_status = v_status, updated_at = NOW() WHERE id = v_id;
    ELSE
      INSERT INTO public.timesheet_approvals (timesheet_id, approver_user_id, approval_status, approval_comment, decided_at)
      VALUES (v_id, v_auth, v_status, v_note, NOW());
      UPDATE public.timesheets SET approval_status = v_status, updated_at = NOW() WHERE id = v_id;
    END IF;
  ELSIF p_type = 'work_authorisation' THEN
    IF p_schema = 'sim' THEN
      v_result := sim.work_authorisation_transition(v_id, v_dec, v_note);
    ELSE
      v_result := public.work_authorisation_transition(v_id, v_dec, v_note);
    END IF;
    IF NOT COALESCE((v_result ->> 'success')::BOOLEAN, FALSE) THEN
      RAISE EXCEPTION '%', COALESCE(v_result ->> 'error', 'The work authorisation could not be decided.') USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown approval type: %', p_type USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object('decision', v_status, 'item_type', p_type, 'item_ref', v_item ->> 'item_ref',
                            'title', v_item ->> 'title', 'type_label', public.ma_type_label(p_type));
END;
$$;

-- ── 3. Settings (M5, M10) ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ma_settings(p_account UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  WITH d AS (SELECT * FROM public.mobile_approvals_settings WHERE account_id IS NULL LIMIT 1),
       o AS (SELECT * FROM public.mobile_approvals_settings WHERE p_account IS NOT NULL AND account_id = p_account LIMIT 1)
  SELECT jsonb_build_object(
    'messaging_enabled', COALESCE((SELECT messaging_enabled FROM o), FALSE),
    'reminder_working_days', COALESCE((SELECT reminder_working_days FROM o), (SELECT reminder_working_days FROM d), 2),
    'source', CASE WHEN EXISTS (SELECT 1 FROM o) THEN 'organisation' ELSE 'default' END);
$$;

-- Monthly WhatsApp / SMS allowance (M7): the plan's monthly_allowance (Step 0) + this month's top-ups − messages.
CREATE OR REPLACE FUNCTION public.ma_allowance(p_account UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_month   DATE := date_trunc('month', NOW())::DATE;
  v_monthly INTEGER;
  v_topups  INTEGER;
  v_used    INTEGER;
BEGIN
  IF p_account IS NULL THEN RETURN jsonb_build_object('monthly', 0, 'topups', 0, 'used', 0, 'left', 0, 'month', v_month); END IF;
  v_monthly := COALESCE((SELECT o_allow FROM (
                 SELECT MAX(s.monthly_allowance) AS o_allow FROM public.module_access_plan_settings s
                  WHERE s.module_code = 'mobile_approvals' AND s.included
                    AND s.plan_key = ANY (public.module_plan_keys_for(public.ma_app('public', p_account), NULL, p_account))) x), 0);
  v_topups := COALESCE((SELECT SUM(l.delta) FROM public.mobile_approvals_ledger l
                         WHERE l.account_id = p_account AND l.month = v_month AND l.kind = 'topup'), 0);
  v_used := COALESCE((SELECT COUNT(*) FROM public.mobile_approvals_ledger l
                       WHERE l.account_id = p_account AND l.month = v_month AND l.kind = 'message'), 0);
  RETURN jsonb_build_object('monthly', v_monthly, 'topups', v_topups, 'used', v_used,
                            'left', GREATEST(0, v_monthly + v_topups - v_used), 'month', v_month);
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_settings_get_impl(p_schema TEXT)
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
    'module_on', public.ma_module_on_for(p_schema, v_account, auth.uid()),
    'defaults', public.ma_settings(NULL),
    'effective', public.ma_settings(v_account),
    'organisation', (SELECT to_jsonb(s) || jsonb_build_object('updated_by_name', public.bac_user_name(s.updated_by),
                                                              'notice_accepted_by_name', public.bac_user_name(s.notice_accepted_by))
                       FROM public.mobile_approvals_settings s WHERE p_schema = 'public' AND v_account IS NOT NULL AND s.account_id = v_account),
    'allowance', CASE WHEN p_schema = 'public' THEN public.ma_allowance(v_account) END,
    'can_edit', p_schema = 'public' AND v_account IN (SELECT public.auth_user_pmo_admin_account_ids()));
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_settings_set_impl(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := public.auth_user_current_account_id();
  v_me      UUID := public.ma_me();
  v_on      BOOLEAN := COALESCE((p ->> 'messaging_enabled')::BOOLEAN, FALSE);
  v_days    INTEGER := COALESCE((p ->> 'reminder_working_days')::INT, (public.ma_settings(NULL) ->> 'reminder_working_days')::INT);
  v_prev    public.mobile_approvals_settings;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF v_account IS NULL OR v_account NOT IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN
    RAISE EXCEPTION 'Only a PMO admin can change these settings.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.ma_module_on_for('public', v_account, auth.uid()) THEN
    RAISE EXCEPTION 'Approvals on the move is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  v_prev := (SELECT s FROM public.mobile_approvals_settings s WHERE s.account_id = v_account);
  -- The notice is accepted each time WhatsApp / SMS is switched on (M5).
  IF v_on AND NOT COALESCE(v_prev.messaging_enabled, FALSE) AND NOT COALESCE((p ->> 'notice_accepted')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'Accept the notice before switching WhatsApp and SMS on.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.mobile_approvals_settings (account_id, messaging_enabled, reminder_working_days, notice_accepted_by, notice_accepted_at, updated_by)
  VALUES (v_account, v_on, v_days, CASE WHEN v_on THEN v_me END, CASE WHEN v_on THEN NOW() END, v_me)
  ON CONFLICT ((COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid))) DO UPDATE
    SET messaging_enabled = EXCLUDED.messaging_enabled,
        reminder_working_days = EXCLUDED.reminder_working_days,
        -- The notice is accepted again each time WhatsApp / SMS is switched on.
        notice_accepted_by = CASE WHEN EXCLUDED.messaging_enabled AND NOT public.mobile_approvals_settings.messaging_enabled
                                  THEN EXCLUDED.notice_accepted_by ELSE public.mobile_approvals_settings.notice_accepted_by END,
        notice_accepted_at = CASE WHEN EXCLUDED.messaging_enabled AND NOT public.mobile_approvals_settings.messaging_enabled
                                  THEN NOW() ELSE public.mobile_approvals_settings.notice_accepted_at END,
        updated_by = EXCLUDED.updated_by, updated_at = NOW();
  RETURN public.ma_settings_get_impl('public');
END;
$$;

-- ── 4. People: channels, number, consent (M3, M5) ────────────────────────────
CREATE OR REPLACE FUNCTION public.ma_mask_phone(p TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p IS NULL THEN NULL ELSE left(p, 3) || repeat('•', GREATEST(char_length(p) - 6, 0)) || right(p, 3) END;
$$;

CREATE OR REPLACE FUNCTION public.ma_contact_get_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me      UUID := public.ma_me();
  v_account UUID;
  c         JSONB;
BEGIN
  IF auth.uid() IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_account := public.fc_reader_account(p_schema);
  IF p_schema = 'sim' THEN
    c := (SELECT to_jsonb(x) FROM sim.mobile_approvals_contacts x WHERE x.user_id = auth.uid());
    RETURN jsonb_build_object(
      'module_on', public.ma_module_on_for('sim', v_account, auth.uid()),
      'practice', TRUE,
      'messaging_enabled', TRUE,
      'push_on', COALESCE((c ->> 'push_on')::BOOLEAN, TRUE),
      'email_on', COALESCE((c ->> 'email_on')::BOOLEAN, TRUE),
      'whatsapp_on', COALESCE((c ->> 'whatsapp_on')::BOOLEAN, TRUE),
      'sms_on', COALESCE((c ->> 'sms_on')::BOOLEAN, FALSE),
      'phone', c ->> 'phone_e164',
      'phone_verified', (c ->> 'phone_verified_at') IS NOT NULL,
      'whatsapp_consent', (c ->> 'whatsapp_consent_at') IS NOT NULL,
      'sms_consent', (c ->> 'sms_consent_at') IS NOT NULL,
      'pending_phone', CASE WHEN (c ->> 'pending_expires_at')::TIMESTAMPTZ > NOW() THEN c ->> 'pending_phone' END,
      'pending_code', CASE WHEN (c ->> 'pending_expires_at')::TIMESTAMPTZ > NOW() THEN c ->> 'pending_code' END,
      'updated_at', c ->> 'updated_at');
  END IF;
  c := (SELECT to_jsonb(x) FROM public.mobile_approvals_contacts x WHERE x.user_id = v_me);
  RETURN jsonb_build_object(
    'module_on', public.ma_module_on_for('public', v_account, auth.uid()),
    'practice', FALSE,
    'messaging_enabled', (public.ma_settings(v_account) ->> 'messaging_enabled')::BOOLEAN,
    'push_on', COALESCE((c ->> 'push_on')::BOOLEAN, TRUE),
    'email_on', COALESCE((c ->> 'email_on')::BOOLEAN, TRUE),
    'whatsapp_on', COALESCE((c ->> 'whatsapp_on')::BOOLEAN, FALSE),
    'sms_on', COALESCE((c ->> 'sms_on')::BOOLEAN, FALSE),
    'phone', public.ma_mask_phone(c ->> 'phone_e164'),
    'phone_verified', (c ->> 'phone_verified_at') IS NOT NULL,
    'whatsapp_consent', (c ->> 'whatsapp_consent_at') IS NOT NULL,
    'sms_consent', (c ->> 'sms_consent_at') IS NOT NULL,
    'pending_phone', (SELECT public.ma_mask_phone(k.phone_e164) FROM public.mobile_approvals_codes k
                       WHERE k.user_id = v_me AND k.used_at IS NULL AND k.expires_at > NOW() AND k.tries < 5
                       ORDER BY k.created_at DESC LIMIT 1),
    'created_at', c ->> 'created_at',
    'updated_at', c ->> 'updated_at');
END;
$$;

-- p: { push_on, email_on, whatsapp_on, sms_on, consent }. Switching WhatsApp or SMS on needs a confirmed number
-- and the person's consent (M5); switching it off withdraws that consent.
CREATE OR REPLACE FUNCTION public.ma_contact_set_impl(p_schema TEXT, p JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me       UUID := public.ma_me();
  v_auth     UUID := auth.uid();
  v_push     BOOLEAN := COALESCE((p ->> 'push_on')::BOOLEAN, TRUE);
  v_email    BOOLEAN := COALESCE((p ->> 'email_on')::BOOLEAN, TRUE);
  v_wa       BOOLEAN := COALESCE((p ->> 'whatsapp_on')::BOOLEAN, FALSE);
  v_sms      BOOLEAN := COALESCE((p ->> 'sms_on')::BOOLEAN, FALSE);
  v_consent  BOOLEAN := COALESCE((p ->> 'consent')::BOOLEAN, FALSE);
  v_verified BOOLEAN;
  v_has_wa   BOOLEAN;
  v_has_sms  BOOLEAN;
BEGIN
  IF v_auth IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF NOT public.ma_module_on_for(p_schema, public.fc_reader_account(p_schema), v_auth) THEN
    RAISE EXCEPTION 'Approvals on the move is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  IF p_schema = 'sim' THEN
    v_verified := COALESCE((SELECT x.phone_verified_at IS NOT NULL FROM sim.mobile_approvals_contacts x WHERE x.user_id = v_auth), FALSE);
    v_has_wa := COALESCE((SELECT x.whatsapp_consent_at IS NOT NULL FROM sim.mobile_approvals_contacts x WHERE x.user_id = v_auth), FALSE);
    v_has_sms := COALESCE((SELECT x.sms_consent_at IS NOT NULL FROM sim.mobile_approvals_contacts x WHERE x.user_id = v_auth), FALSE);
  ELSE
    IF (v_wa OR v_sms) AND NOT COALESCE((public.ma_settings(public.fc_reader_account('public')) ->> 'messaging_enabled')::BOOLEAN, FALSE) THEN
      RAISE EXCEPTION 'WhatsApp and SMS are switched off for your organisation. A PMO admin can switch them on.' USING ERRCODE = '22023';
    END IF;
    v_verified := COALESCE((SELECT x.phone_verified_at IS NOT NULL FROM public.mobile_approvals_contacts x WHERE x.user_id = v_me), FALSE);
    v_has_wa := COALESCE((SELECT x.whatsapp_consent_at IS NOT NULL FROM public.mobile_approvals_contacts x WHERE x.user_id = v_me), FALSE);
    v_has_sms := COALESCE((SELECT x.sms_consent_at IS NOT NULL FROM public.mobile_approvals_contacts x WHERE x.user_id = v_me), FALSE);
  END IF;
  IF (v_wa OR v_sms) AND NOT v_verified THEN
    RAISE EXCEPTION 'Confirm your mobile number before switching on WhatsApp or SMS.' USING ERRCODE = '22023';
  END IF;
  IF ((v_wa AND NOT v_has_wa) OR (v_sms AND NOT v_has_sms)) AND NOT v_consent THEN
    RAISE EXCEPTION 'Tick the consent box to receive WhatsApp or SMS messages.' USING ERRCODE = '22023';
  END IF;

  IF p_schema = 'sim' THEN
    INSERT INTO sim.mobile_approvals_contacts (user_id, push_on, email_on, whatsapp_on, sms_on, whatsapp_consent_at, sms_consent_at)
    VALUES (v_auth, v_push, v_email, v_wa, v_sms, CASE WHEN v_wa THEN NOW() END, CASE WHEN v_sms THEN NOW() END)
    ON CONFLICT (user_id) DO UPDATE SET
      push_on = EXCLUDED.push_on, email_on = EXCLUDED.email_on, whatsapp_on = EXCLUDED.whatsapp_on, sms_on = EXCLUDED.sms_on,
      whatsapp_consent_at = CASE WHEN EXCLUDED.whatsapp_on THEN COALESCE(sim.mobile_approvals_contacts.whatsapp_consent_at, NOW()) END,
      sms_consent_at = CASE WHEN EXCLUDED.sms_on THEN COALESCE(sim.mobile_approvals_contacts.sms_consent_at, NOW()) END,
      updated_at = NOW();
  ELSE
    INSERT INTO public.mobile_approvals_contacts (user_id, push_on, email_on, whatsapp_on, sms_on, whatsapp_consent_at, sms_consent_at)
    VALUES (v_me, v_push, v_email, v_wa, v_sms, CASE WHEN v_wa THEN NOW() END, CASE WHEN v_sms THEN NOW() END)
    ON CONFLICT (user_id) DO UPDATE SET
      push_on = EXCLUDED.push_on, email_on = EXCLUDED.email_on, whatsapp_on = EXCLUDED.whatsapp_on, sms_on = EXCLUDED.sms_on,
      whatsapp_consent_at = CASE WHEN EXCLUDED.whatsapp_on THEN COALESCE(public.mobile_approvals_contacts.whatsapp_consent_at, NOW()) END,
      sms_consent_at = CASE WHEN EXCLUDED.sms_on THEN COALESCE(public.mobile_approvals_contacts.sms_consent_at, NOW()) END,
      updated_at = NOW();
  END IF;
  RETURN public.ma_contact_get_impl(p_schema);
END;
$$;

-- Normalise a typed number to E.164 (+ and digits only).
CREATE OR REPLACE FUNCTION public.ma_normalise_phone(p TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN x ~ '^\+[1-9][0-9]{6,14}$' THEN x END
    FROM (SELECT CASE WHEN btrim(COALESCE(p, '')) LIKE '00%' THEN '+' || substr(regexp_replace(p, '[^0-9]', '', 'g'), 3)
                      ELSE '+' || regexp_replace(COALESCE(p, ''), '[^0-9]', '', 'g') END AS x) s;
$$;

CREATE OR REPLACE FUNCTION public.ma_code_hash(p_user UUID, p_code TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT encode(sha256(convert_to(p_user::TEXT || ':' || btrim(COALESCE(p_code, '')), 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.ma_number_start_impl(p_schema TEXT, p_phone TEXT, p_channel TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me      UUID := public.ma_me();
  v_auth    UUID := auth.uid();
  v_phone   TEXT := public.ma_normalise_phone(p_phone);
  v_channel TEXT := CASE WHEN p_channel = 'whatsapp' THEN 'whatsapp' ELSE 'sms' END;
  v_code    TEXT := lpad((floor(random() * 1000000))::INT::TEXT, 6, '0');
  v_account UUID;
  v_body    TEXT;
BEGIN
  IF v_auth IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_account := public.fc_reader_account(p_schema);
  IF NOT public.ma_module_on_for(p_schema, v_account, v_auth) THEN
    RAISE EXCEPTION 'Approvals on the move is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  IF v_phone IS NULL THEN
    RAISE EXCEPTION 'Enter the mobile number with its country code, for example +44 20 7946 0123.' USING ERRCODE = '22023';
  END IF;
  v_body := 'Your Nidus code is ' || v_code || '. It expires in 10 minutes. Do not share it.';

  IF p_schema = 'sim' THEN
    -- Practice (M13): the code is shown on screen and in the phone preview; nothing is sent.
    INSERT INTO sim.mobile_approvals_contacts (user_id, pending_code, pending_phone, pending_expires_at)
    VALUES (v_auth, v_code, v_phone, NOW() + INTERVAL '10 minutes')
    ON CONFLICT (user_id) DO UPDATE SET pending_code = EXCLUDED.pending_code, pending_phone = EXCLUDED.pending_phone,
      pending_expires_at = EXCLUDED.pending_expires_at, updated_at = NOW();
    INSERT INTO sim.mobile_approvals_preview (user_id, channel, kind, title, body)
    VALUES (v_auth, v_channel, 'code', 'Number code', v_body);
    RETURN jsonb_build_object('sent', TRUE, 'practice', TRUE, 'code', v_code, 'channel', v_channel);
  END IF;

  IF NOT COALESCE((public.ma_settings(v_account) ->> 'messaging_enabled')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION 'WhatsApp and SMS are switched off for your organisation. A PMO admin can switch them on.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT COUNT(*) FROM public.mobile_approvals_codes k WHERE k.user_id = v_me AND k.created_at > NOW() - INTERVAL '1 hour') >= 5 THEN
    RAISE EXCEPTION 'Too many codes in the last hour. Try again later.' USING ERRCODE = '22023';
  END IF;
  IF NOT public.ma_queue_message(v_account, v_me, v_channel, 'code', NULL, NULL, v_phone, v_body, jsonb_build_object('code', v_code)) THEN
    RAISE EXCEPTION 'Your organisation has used this month''s WhatsApp and SMS allowance. Ask a PMO admin.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.mobile_approvals_codes SET used_at = NOW() WHERE user_id = v_me AND used_at IS NULL;
  INSERT INTO public.mobile_approvals_codes (user_id, phone_e164, code_hash, expires_at)
  VALUES (v_me, v_phone, public.ma_code_hash(v_me, v_code), NOW() + INTERVAL '10 minutes');
  RETURN jsonb_build_object('sent', TRUE, 'practice', FALSE, 'channel', v_channel, 'phone', public.ma_mask_phone(v_phone));
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_number_confirm_impl(p_schema TEXT, p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me   UUID := public.ma_me();
  v_auth UUID := auth.uid();
  k      public.mobile_approvals_codes;
  s      sim.mobile_approvals_contacts;
BEGIN
  IF v_auth IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_schema = 'sim' THEN
    s := (SELECT x FROM sim.mobile_approvals_contacts x WHERE x.user_id = v_auth);
    IF s.pending_code IS NULL OR s.pending_expires_at < NOW() THEN
      RAISE EXCEPTION 'The code has expired. Send a new one.' USING ERRCODE = '22023';
    END IF;
    IF s.pending_code <> btrim(COALESCE(p_code, '')) THEN
      RAISE EXCEPTION 'That code is not right. Check it and try again.' USING ERRCODE = '22023';
    END IF;
    UPDATE sim.mobile_approvals_contacts
       SET phone_e164 = pending_phone, phone_verified_at = NOW(), pending_code = NULL, pending_phone = NULL,
           pending_expires_at = NULL, updated_at = NOW()
     WHERE user_id = v_auth;
    RETURN public.ma_contact_get_impl('sim');
  END IF;

  k := (SELECT x FROM public.mobile_approvals_codes x
         WHERE x.user_id = v_me AND x.used_at IS NULL ORDER BY x.created_at DESC LIMIT 1);
  IF k.id IS NULL OR k.expires_at < NOW() THEN
    RAISE EXCEPTION 'The code has expired. Send a new one.' USING ERRCODE = '22023';
  END IF;
  IF k.tries >= 5 THEN
    RAISE EXCEPTION 'Too many wrong tries. Send a new code.' USING ERRCODE = '22023';
  END IF;
  IF k.code_hash <> public.ma_code_hash(v_me, p_code) THEN
    UPDATE public.mobile_approvals_codes SET tries = tries + 1 WHERE id = k.id;
    RAISE EXCEPTION 'That code is not right. Check it and try again.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.mobile_approvals_codes SET used_at = NOW() WHERE id = k.id;
  INSERT INTO public.mobile_approvals_contacts (user_id, phone_e164, phone_verified_at)
  VALUES (v_me, k.phone_e164, NOW())
  ON CONFLICT (user_id) DO UPDATE SET
    phone_e164 = EXCLUDED.phone_e164, phone_verified_at = NOW(),
    -- A new number needs consent again.
    whatsapp_on = CASE WHEN public.mobile_approvals_contacts.phone_e164 IS DISTINCT FROM EXCLUDED.phone_e164 THEN FALSE ELSE public.mobile_approvals_contacts.whatsapp_on END,
    sms_on = CASE WHEN public.mobile_approvals_contacts.phone_e164 IS DISTINCT FROM EXCLUDED.phone_e164 THEN FALSE ELSE public.mobile_approvals_contacts.sms_on END,
    whatsapp_consent_at = CASE WHEN public.mobile_approvals_contacts.phone_e164 IS DISTINCT FROM EXCLUDED.phone_e164 THEN NULL ELSE public.mobile_approvals_contacts.whatsapp_consent_at END,
    sms_consent_at = CASE WHEN public.mobile_approvals_contacts.phone_e164 IS DISTINCT FROM EXCLUDED.phone_e164 THEN NULL ELSE public.mobile_approvals_contacts.sms_consent_at END,
    updated_at = NOW();
  RETURN public.ma_contact_get_impl('public');
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_number_remove_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me   UUID := public.ma_me();
  v_auth UUID := auth.uid();
BEGIN
  IF v_auth IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_schema = 'sim' THEN
    UPDATE sim.mobile_approvals_contacts
       SET phone_e164 = NULL, phone_verified_at = NULL, whatsapp_on = FALSE, sms_on = FALSE,
           whatsapp_consent_at = NULL, sms_consent_at = NULL, pending_code = NULL, pending_phone = NULL,
           pending_expires_at = NULL, updated_at = NOW()
     WHERE user_id = v_auth;
  ELSE
    UPDATE public.mobile_approvals_contacts
       SET phone_e164 = NULL, phone_verified_at = NULL, whatsapp_on = FALSE, sms_on = FALSE,
           whatsapp_consent_at = NULL, sms_consent_at = NULL, updated_at = NOW()
     WHERE user_id = v_me;
    UPDATE public.mobile_approvals_codes SET used_at = NOW() WHERE user_id = v_me AND used_at IS NULL;
  END IF;
  RETURN public.ma_contact_get_impl(p_schema);
END;
$$;

-- ── 5. Sending (M3, M4, M6, M7) ──────────────────────────────────────────────
-- One WhatsApp / SMS message, if the organisation still has allowance: log row + ledger −1 + queue item for the
-- provider handler. Returns FALSE when the allowance is used up (the caller falls back to push and email).
CREATE OR REPLACE FUNCTION public.ma_queue_message(p_account UUID, p_user UUID, p_channel TEXT, p_kind TEXT,
                                                   p_item_type TEXT, p_item_id UUID, p_to TEXT, p_body TEXT,
                                                   p_vars JSONB DEFAULT '{}'::jsonb, p_fallback_of UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_month   DATE := date_trunc('month', NOW())::DATE;
  v_allow   JSONB;
  v_id      UUID;
  v_monthly INTEGER;
  v_pct     NUMERIC;
BEGIN
  IF p_account IS NULL OR p_to IS NULL THEN RETURN FALSE; END IF;
  -- Serialise allowance checks per organisation within this transaction.
  PERFORM pg_advisory_xact_lock(hashtext('mobile_approvals_allowance:' || p_account::TEXT));
  v_allow := public.ma_allowance(p_account);
  IF (v_allow ->> 'left')::INT <= 0 THEN
    PERFORM public.ma_allowance_warn(p_account, 100);
    RETURN FALSE;
  END IF;
  v_id := gen_random_uuid();
  INSERT INTO public.mobile_approvals_messages (id, account_id, user_id, channel, kind, item_type, item_id, to_number, body, template_vars, fallback_of)
  VALUES (v_id, p_account, p_user, p_channel, p_kind, p_item_type, p_item_id, p_to, p_body, COALESCE(p_vars, '{}'::jsonb), p_fallback_of);
  INSERT INTO public.mobile_approvals_ledger (account_id, month, kind, delta, message_id)
  VALUES (p_account, v_month, 'message', -1, v_id);
  PERFORM public.enqueue_background_job('mobile_approvals.message', jsonb_build_object('message_id', v_id), NULL,
                                        'ma-message:' || v_id::TEXT, p_account);
  -- Warn the PMO admins once a month at 80% and 100% (M7).
  v_monthly := (v_allow ->> 'monthly')::INT + (v_allow ->> 'topups')::INT;
  IF v_monthly > 0 THEN
    v_pct := 100.0 * ((v_allow ->> 'used')::INT + 1) / v_monthly;
    IF v_pct >= 100 THEN PERFORM public.ma_allowance_warn(p_account, 100);
    ELSIF v_pct >= 80 THEN PERFORM public.ma_allowance_warn(p_account, 80); END IF;
  END IF;
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_allowance_warn(p_account UUID, p_level INT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_admin UUID;
  v_title TEXT;
  v_body  TEXT;
  v_email TEXT;
BEGIN
  IF NOT public.bj_mark_once('mobile_approvals.remind',
                             'allowance:' || p_level || ':' || p_account::TEXT || ':' || to_char(NOW(), 'YYYY-MM'), p_account) THEN
    RETURN;
  END IF;
  v_title := CASE WHEN p_level >= 100 THEN 'WhatsApp and SMS allowance used up' ELSE 'WhatsApp and SMS allowance 80% used' END;
  v_body := CASE WHEN p_level >= 100
    THEN 'Your organisation has used this month''s WhatsApp and SMS allowance. Approval messages now go by phone notification and email until next month. Ask your account owner about a top-up.'
    ELSE 'Your organisation has used 80% of this month''s WhatsApp and SMS allowance. When it runs out, approval messages go by phone notification and email until next month.' END;
  FOREACH v_admin IN ARRAY public.bj_account_admin_users(p_account) LOOP
    INSERT INTO public.notifications (user_id, notification_type, notification_category, title, message, delivery_method,
                                      action_url, action_label, notification_data)
    VALUES (v_admin, 'warning', 'mobile_approvals', v_title, v_body, 'in_app', '/pmo/oversight/approvals-on-the-move',
            'Open settings', jsonb_build_object('level', p_level));
    v_email := (SELECT u.email FROM public.users u WHERE u.id = v_admin);
    IF v_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
      PERFORM public.queue_email(v_email, v_title, NULL, v_body,
                                 'ma-allowance:' || p_level || ':' || p_account::TEXT || ':' || v_admin::TEXT || ':' || to_char(NOW(), 'YYYY-MM'),
                                 p_account, FALSE);
    END IF;
  END LOOP;
END;
$$;

-- Message text (M6). WhatsApp / SMS: type + reference + project code + link only. Push / email may add the title.
CREATE OR REPLACE FUNCTION public.ma_text(p_kind TEXT, p_channel TEXT, p_type_label TEXT, p_ref TEXT, p_project_code TEXT,
                                          p_title TEXT, p_decision TEXT DEFAULT NULL)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_channel IN ('whatsapp', 'sms') THEN
      'Nidus: ' || lower(p_type_label) || ' ' || COALESCE(p_ref, '') ||
      CASE WHEN COALESCE(p_project_code, '') <> '' THEN ' (' || p_project_code || ')' ELSE '' END ||
      CASE p_kind WHEN 'reminder' THEN ' is still waiting for your decision.' ELSE ' needs your decision.' END ||
      ' Open: {link}'
    ELSE
      p_type_label || ' ' || COALESCE(p_ref, '') ||
      CASE WHEN COALESCE(p_title, '') <> '' AND p_title IS DISTINCT FROM p_ref THEN ' — ' || p_title ELSE '' END ||
      CASE WHEN COALESCE(p_project_code, '') <> '' THEN ' (' || p_project_code || ')' ELSE '' END ||
      CASE p_kind
        WHEN 'waiting' THEN ' needs your decision.'
        WHEN 'reminder' THEN ' is still waiting for your decision.'
        WHEN 'still_waiting' THEN ' that you asked for is still waiting for a decision.'
        WHEN 'outcome' THEN ' was ' || COALESCE(p_decision, 'decided') || '.'
        WHEN 'no_approver' THEN ' is waiting, but the project has no executive or sponsor to decide it. Set one on the project.'
        ELSE '' END
  END;
$$;

-- Tell one person (public.users id) about one item on their chosen channels (M3). p_kind: waiting, reminder,
-- still_waiting, outcome, no_approver. WhatsApp / SMS only for waiting and reminder (M15), with the organisation
-- switch, the person's consent and allowance (M5, M7); otherwise push and email still go.
CREATE OR REPLACE FUNCTION public.ma_tell(p_schema TEXT, p_user UUID, p_kind TEXT, p_item JSONB, p_decision TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_type    TEXT := p_item ->> 'item_type';
  v_label   TEXT := public.ma_type_label(p_item ->> 'item_type');
  v_ref     TEXT := p_item ->> 'item_ref';
  v_project UUID := (p_item ->> 'project_id')::UUID;
  v_code    TEXT := public.ma_project_code(p_schema, (p_item ->> 'project_id')::UUID);
  v_title   TEXT := p_item ->> 'title';
  v_account UUID := public.ma_project_account(p_schema, (p_item ->> 'project_id')::UUID);
  v_path    TEXT;
  v_rich    TEXT;
  v_short   TEXT;
  v_heading TEXT;
  c         public.mobile_approvals_contacts;
  s         sim.mobile_approvals_contacts;
  v_auth    UUID := public.ma_auth(p_user);
  v_email   TEXT;
  -- One message per kind, item, person and request (a resubmitted item is told again).
  v_key     TEXT := p_kind || ':' || COALESCE(p_item ->> 'item_id', '') || ':' || p_user::TEXT || ':'
                    || COALESCE(floor(extract(epoch FROM (p_item ->> 'requested_at')::TIMESTAMPTZ))::BIGINT::TEXT, '0');
  v_sent_wa BOOLEAN := FALSE;
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  v_path := CASE WHEN p_kind IN ('outcome', 'still_waiting', 'no_approver')
                 THEN CASE WHEN p_schema = 'sim' THEN '/simulator/phone-approvals' ELSE '/platform/phone-approvals' END
                 ELSE CASE WHEN p_schema = 'sim' THEN '/simulator/phone-approvals/' ELSE '/platform/phone-approvals/' END
                      || v_type || '/' || replace(v_ref, '/', '%2F') END;
  v_rich := public.ma_text(p_kind, 'push', v_label, v_ref, v_code, v_title, p_decision);
  v_short := public.ma_text(p_kind, 'whatsapp', v_label, v_ref, v_code, v_title, p_decision);
  v_heading := CASE p_kind
    WHEN 'waiting' THEN 'Approval needed' WHEN 'reminder' THEN 'Reminder: approval waiting'
    WHEN 'still_waiting' THEN 'Your approval request is still waiting' WHEN 'outcome' THEN 'Approval ' || COALESCE(p_decision, 'decided')
    ELSE 'Approval has no approver' END;

  IF p_schema = 'sim' THEN
    -- Practice (M13): every chosen channel lands in the phone preview; nothing leaves Nidus.
    IF v_auth IS NULL THEN RETURN; END IF;
    s := (SELECT x FROM sim.mobile_approvals_contacts x WHERE x.user_id = v_auth);
    INSERT INTO sim.mobile_approvals_preview (user_id, practice_project_id, channel, kind, item_type, item_id, title, body, link)
    SELECT v_auth, v_project, ch, p_kind, v_type, (p_item ->> 'item_id')::UUID, v_heading,
           CASE WHEN ch IN ('whatsapp', 'sms') THEN replace(v_short, '{link}', v_path) ELSE v_rich END, v_path
      FROM unnest(ARRAY['push', 'email', 'whatsapp', 'sms']) ch
     WHERE (ch = 'push' AND COALESCE(s.push_on, TRUE))
        OR (ch = 'email' AND COALESCE(s.email_on, TRUE))
        OR (ch = 'whatsapp' AND p_kind IN ('waiting', 'reminder') AND COALESCE(s.whatsapp_on, TRUE))
        OR (ch = 'sms' AND p_kind IN ('waiting', 'reminder') AND COALESCE(s.sms_on, FALSE));
    RETURN;
  END IF;

  c := (SELECT x FROM public.mobile_approvals_contacts x WHERE x.user_id = p_user);

  -- In the app (always): the bell shows it with a link.
  INSERT INTO public.notifications (user_id, notification_type, notification_category, title, message, related_entity_type,
                                    related_entity_id, delivery_method, action_url, action_label, notification_data, project_id)
  VALUES (p_user, CASE WHEN p_kind IN ('waiting', 'reminder', 'no_approver') THEN 'warning' ELSE 'info' END,
          'mobile_approvals', left(v_heading, 200), v_rich, v_type, (p_item ->> 'item_id')::UUID, 'in_app', v_path,
          CASE WHEN p_kind IN ('waiting', 'reminder') THEN 'Decide' ELSE 'Open' END,
          jsonb_build_object('kind', p_kind, 'item_ref', v_ref), v_project);

  -- Phone notification.
  IF COALESCE(c.push_on, TRUE) AND v_auth IS NOT NULL THEN
    PERFORM public.enqueue_background_job('mobile_approvals.push',
      jsonb_build_object('auth_user_id', v_auth, 'title', v_heading, 'body', v_rich, 'path', v_path, 'tag', 'ma-' || COALESCE(p_item ->> 'item_id', p_kind)),
      NULL, 'ma-push:' || v_key, v_account);
  END IF;

  -- WhatsApp, then SMS when WhatsApp is not chosen (the provider handler falls back to SMS on a failed WhatsApp).
  IF p_kind IN ('waiting', 'reminder') AND c.phone_verified_at IS NOT NULL
     AND COALESCE((public.ma_settings(v_account) ->> 'messaging_enabled')::BOOLEAN, FALSE) THEN
    IF COALESCE(c.whatsapp_on, FALSE) AND c.whatsapp_consent_at IS NOT NULL THEN
      v_sent_wa := public.ma_queue_message(v_account, p_user, 'whatsapp', p_kind, v_type, (p_item ->> 'item_id')::UUID,
                                           c.phone_e164, v_short,
                                           jsonb_build_object('type', lower(v_label), 'ref', v_ref, 'project', COALESCE(v_code, ''), 'path', v_path));
    END IF;
    IF NOT v_sent_wa AND COALESCE(c.sms_on, FALSE) AND c.sms_consent_at IS NOT NULL
       AND NOT (COALESCE(c.whatsapp_on, FALSE) AND c.whatsapp_consent_at IS NOT NULL) THEN
      PERFORM public.ma_queue_message(v_account, p_user, 'sms', p_kind, v_type, (p_item ->> 'item_id')::UUID,
                                      c.phone_e164, v_short, jsonb_build_object('path', v_path));
    END IF;
  END IF;

  -- Email.
  IF COALESCE(c.email_on, TRUE) THEN
    v_email := (SELECT u.email FROM public.users u WHERE u.id = p_user);
    IF v_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
      PERFORM public.enqueue_background_job('mobile_approvals.email',
        jsonb_build_object('to', lower(v_email), 'subject', v_heading || ': ' || v_label || ' ' || COALESCE(v_ref, ''),
                           'body', v_rich, 'path', v_path),
        NULL, 'ma-email:' || v_key, v_account);
    END IF;
  END IF;
END;
$$;

-- ── 6. Client functions (both schemas) ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.mobile_approvals_inbox() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_inbox_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_inbox() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_inbox_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_item(p_type TEXT, p_ref TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_item_impl('public', p_type, p_ref); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_item(p_type TEXT, p_ref TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_item_impl('sim', p_type, p_ref); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_decide(p_type TEXT, p_ref TEXT, p_decision TEXT, p_justification TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_decide_impl('public', p_type, p_ref, p_decision, p_justification); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_decide(p_type TEXT, p_ref TEXT, p_decision TEXT, p_justification TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_decide_impl('sim', p_type, p_ref, p_decision, p_justification); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_contact_get() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_contact_get_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_contact_get() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_contact_get_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_contact_set(p JSONB) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_contact_set_impl('public', p); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_contact_set(p JSONB) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_contact_set_impl('sim', p); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_number_start(p_phone TEXT, p_channel TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_number_start_impl('public', p_phone, p_channel); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_number_start(p_phone TEXT, p_channel TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_number_start_impl('sim', p_phone, p_channel); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_number_confirm(p_code TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_number_confirm_impl('public', p_code); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_number_confirm(p_code TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_number_confirm_impl('sim', p_code); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_number_remove() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_number_remove_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_number_remove() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_number_remove_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_settings_get() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_settings_get_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_settings_get() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_settings_get_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_settings_set(p JSONB) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_settings_set_impl(p); $$;

-- Simulator phone preview (M13): the learner's own messages, newest first.
CREATE OR REPLACE FUNCTION sim.mobile_approvals_preview_list()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'module_on', public.ma_module_on_for('sim', public.fc_reader_account('sim'), auth.uid()),
    'rows', COALESCE((SELECT jsonb_agg(jsonb_build_object(
              'id', x.id, 'channel', x.channel, 'kind', x.kind, 'title', x.title, 'body', x.body, 'link', x.link,
              'item_type', x.item_type, 'project_code', public.ma_project_code('sim', x.practice_project_id),
              'read', x.read_at IS NOT NULL, 'created_at', x.created_at) ORDER BY x.created_at DESC)
              FROM (SELECT * FROM sim.mobile_approvals_preview p WHERE p.user_id = auth.uid() ORDER BY p.created_at DESC LIMIT 200) x), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION sim.mobile_approvals_preview_read(p_id UUID)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public, sim
AS $$
  UPDATE sim.mobile_approvals_preview SET read_at = COALESCE(read_at, NOW()) WHERE id = p_id AND user_id = auth.uid();
$$;

-- ── 7. Grants: client functions only; helpers stay server-side ───────────────
DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.ma_user(UUID)', 'public.ma_auth(UUID)', 'public.ma_me()', 'public.ma_project_account(TEXT, UUID)',
    'public.ma_project_code(TEXT, UUID)', 'public.ma_project_name(TEXT, UUID)', 'public.ma_app(TEXT, UUID)',
    'public.ma_module_on_for(TEXT, UUID, UUID)', 'public.ma_signoff_project(TEXT, TEXT, UUID)',
    'public.ma_timesheet_approver(UUID)', 'public.ma_items(TEXT, TEXT, UUID)', 'public.ma_find(TEXT, TEXT, TEXT)',
    'public.ma_facts(TEXT, TEXT, UUID, UUID)', 'public.ma_item_json(TEXT, JSONB)', 'public.ma_inbox_impl(TEXT)',
    'public.ma_item_impl(TEXT, TEXT, TEXT)', 'public.ma_decide_impl(TEXT, TEXT, TEXT, TEXT, TEXT)',
    'public.ma_settings(UUID)', 'public.ma_allowance(UUID)', 'public.ma_settings_get_impl(TEXT)',
    'public.ma_settings_set_impl(JSONB)', 'public.ma_contact_get_impl(TEXT)', 'public.ma_contact_set_impl(TEXT, JSONB)',
    'public.ma_number_start_impl(TEXT, TEXT, TEXT)', 'public.ma_number_confirm_impl(TEXT, TEXT)',
    'public.ma_number_remove_impl(TEXT)',
    'public.ma_queue_message(UUID, UUID, TEXT, TEXT, TEXT, UUID, TEXT, TEXT, JSONB, UUID)',
    'public.ma_allowance_warn(UUID, INT)', 'public.ma_tell(TEXT, UUID, TEXT, JSONB, TEXT)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.mobile_approvals_inbox()', 'sim.mobile_approvals_inbox()',
    'public.mobile_approvals_item(TEXT, TEXT)', 'sim.mobile_approvals_item(TEXT, TEXT)',
    'public.mobile_approvals_decide(TEXT, TEXT, TEXT, TEXT)', 'sim.mobile_approvals_decide(TEXT, TEXT, TEXT, TEXT)',
    'public.mobile_approvals_contact_get()', 'sim.mobile_approvals_contact_get()',
    'public.mobile_approvals_contact_set(JSONB)', 'sim.mobile_approvals_contact_set(JSONB)',
    'public.mobile_approvals_number_start(TEXT, TEXT)', 'sim.mobile_approvals_number_start(TEXT, TEXT)',
    'public.mobile_approvals_number_confirm(TEXT)', 'sim.mobile_approvals_number_confirm(TEXT)',
    'public.mobile_approvals_number_remove()', 'sim.mobile_approvals_number_remove()',
    'public.mobile_approvals_settings_get()', 'sim.mobile_approvals_settings_get()',
    'public.mobile_approvals_settings_set(JSONB)',
    'sim.mobile_approvals_preview_list()', 'sim.mobile_approvals_preview_read(UUID)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

DO $$ BEGIN RAISE NOTICE 'v1718_mobile_approvals_engine.sql completed'; END $$;
