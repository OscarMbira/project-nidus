-- =============================================================================
-- v1706 — v1368 Benefits that survive closure (module 3) — engine, client functions, reminders
--
-- Each client function exists twice with the same name: public.benefits_after_closure_* (platformDb) and
-- sim.benefits_after_closure_* (simDb), both calling one public.bac_*_impl(p_schema, …) implementation.
-- Every call checks: signed in, module 'benefits_after_closure' on (Step 0), and the reader's access to the
-- benefit (B3) — never project membership alone, so an owner keeps access after the project closes.
--
-- Access (B3), public.bac_access:
--   manage  PMO admin of the benefit's organisation (Simulator: the learner / practice PMO admin)
--   record  the benefit owner
--   view    programme / portfolio manager or owner of a linked programme / portfolio; current or former
--           member of the project
-- Due state (B4): overdue (more than escalation days past the due date) > due (due date reached) > review
--   (review-by date reached) > due_soon (within lead days) > on_track; end_proposed → awaiting_confirmation.
--
--   benefits_after_closure_handover_list(p_project)               closure step: open benefits + owners (B2)
--   benefits_after_closure_handover_save(p_project, p_rows)       save one or more rows; derives the flag (B10)
--   benefits_after_closure_my_list()                              My benefits (owner)
--   benefits_after_closure_list()                                 PMO page: every benefit the reader can see,
--                                                                 plus closures with an incomplete transition
--   benefits_after_closure_get(p_benefit)                         one benefit: details, measurements, history
--   benefits_after_closure_record(p_benefit, date, value, quality, note)
--   benefits_after_closure_reassign(p_benefit, p_owner)           PMO (B3)
--   benefits_after_closure_propose_end(p_benefit, p_status, p_note)
--   benefits_after_closure_decide_end(p_benefit, p_confirm, p_comment)   PMO, comment required (B5, rule 53)
--   benefits_after_closure_extend(p_benefit, p_review_by, p_reason)
--   benefits_after_closure_settings_get() / _settings_set(…)      organisation settings (B7)
--   sim.benefits_after_closure_advance(p_project)                 Simulator "Advance one period" (B11)
-- Reminders (B4, B8): views public|sim.benefit_aftercare_due + four reminder record types per schema in the
-- existing engine (run_due_reminders, v1562): due (lead days), due today, overdue → PMO, review-by → owner.
-- Idempotent. Run after v1705.
-- =============================================================================

-- ── 0. Helpers ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.bac_module_on(p_app TEXT, p_auth_user UUID, p_account UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT public.module_available_for('benefits_after_closure', p_app, p_auth_user, p_account);
$$;

CREATE OR REPLACE FUNCTION public.bac_settings(p_account UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  WITH d AS (SELECT * FROM public.benefits_after_closure_settings WHERE account_id IS NULL LIMIT 1),
       o AS (SELECT * FROM public.benefits_after_closure_settings WHERE p_account IS NOT NULL AND account_id = p_account LIMIT 1)
  SELECT jsonb_build_object(
    'review_by_months', COALESCE((SELECT review_by_months FROM o), (SELECT review_by_months FROM d), 12),
    'lead_days',        COALESCE((SELECT lead_days FROM o), (SELECT lead_days FROM d), 7),
    'escalation_days',  COALESCE((SELECT escalation_days FROM o), (SELECT escalation_days FROM d), 14),
    'source',           CASE WHEN EXISTS (SELECT 1 FROM o) THEN 'organisation' ELSE 'default' END);
$$;

-- One tracking period (B4); on_demand has none.
CREATE OR REPLACE FUNCTION public.bac_period(p_frequency TEXT)
RETURNS INTERVAL
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE lower(COALESCE(p_frequency, 'monthly'))
           WHEN 'weekly' THEN INTERVAL '7 days'
           WHEN 'monthly' THEN INTERVAL '1 month'
           WHEN 'quarterly' THEN INTERVAL '3 months'
           WHEN 'annually' THEN INTERVAL '1 year'
           ELSE NULL END;
$$;

CREATE OR REPLACE FUNCTION public.bac_next_due(p_frequency TEXT, p_from DATE)
RETURNS DATE
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p_from IS NULL OR public.bac_period(p_frequency) IS NULL THEN NULL
              ELSE (p_from + public.bac_period(p_frequency))::DATE END;
$$;

CREATE OR REPLACE FUNCTION public.bac_due_state(p_state TEXT, p_next_due DATE, p_review_by DATE, p_today DATE,
                                                p_lead INT, p_escalation INT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_state = 'ended' THEN 'ended'
    WHEN p_state = 'end_proposed' THEN 'awaiting_confirmation'
    WHEN p_next_due IS NOT NULL AND p_today > p_next_due + COALESCE(p_escalation, 14) THEN 'overdue'
    WHEN p_next_due IS NOT NULL AND p_today >= p_next_due THEN 'due'
    WHEN p_review_by IS NOT NULL AND p_today >= p_review_by THEN 'review'
    WHEN p_next_due IS NOT NULL AND p_today >= p_next_due - COALESCE(p_lead, 7) THEN 'due_soon'
    ELSE 'on_track' END;
$$;

-- People of one organisation (owner, accepted invitations, active roles or memberships on its projects),
-- active and not suspended. Used for "owner must be an active member" (B2).
CREATE OR REPLACE FUNCTION public.bac_org_member_ids(p_account UUID)
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT u.id FROM public.users u
   WHERE COALESCE(u.is_active, TRUE) AND NOT COALESCE(u.is_deleted, FALSE) AND NOT COALESCE(u.is_suspended, FALSE)
     AND NOT COALESCE(u.is_service_account, FALSE)
     AND u.id IN (
       SELECT a.owner_user_id FROM public.accounts a WHERE a.id = p_account
       UNION
       SELECT x FROM public.organisation_invitations oi
        CROSS JOIN LATERAL (VALUES (oi.accepted_by_user_id), (oi.invited_user_id)) v(x)
        WHERE oi.organisation_id = p_account AND oi.invitation_status = 'accepted' AND NOT COALESCE(oi.is_deleted, FALSE)
       UNION
       SELECT ur.user_id FROM public.user_roles ur JOIN public.projects p ON p.id = ur.project_id
        WHERE p.account_id = p_account AND ur.is_active AND NOT COALESCE(ur.is_deleted, FALSE)
       UNION
       SELECT pm.user_id FROM public.project_memberships pm JOIN public.projects p ON p.id = pm.project_id
        WHERE p.account_id = p_account AND COALESCE(pm.is_active, TRUE));
$$;

CREATE OR REPLACE FUNCTION public.bac_user_name(p_user UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE(NULLIF(btrim(u.full_name), ''), u.email) FROM public.users u WHERE u.id = p_user;
$$;

CREATE OR REPLACE FUNCTION public.bac_auth_name(p_auth UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE(NULLIF(btrim(u.full_name), ''), u.email) FROM public.users u WHERE u.auth_user_id = p_auth LIMIT 1;
$$;

-- Project after the usual checks (module on, reader on the project); p_manage → project manager / PMO admin.
CREATE OR REPLACE FUNCTION public.bac_require_project(p_schema TEXT, p_ref TEXT, p_manage BOOLEAN DEFAULT FALSE)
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
  IF NOT public.bac_module_on(v_info ->> 'app',
       CASE WHEN p_schema = 'sim' THEN (v_info ->> 'owner_auth_id')::UUID ELSE auth.uid() END,
       (v_info ->> 'account_id')::UUID) THEN
    RAISE EXCEPTION 'Benefits after closure is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  IF p_manage AND NOT public.ew_can_manage(p_schema, v_id) THEN
    RAISE EXCEPTION 'Only the project manager or a PMO admin can hand benefits over.' USING ERRCODE = '42501';
  END IF;
  RETURN v_info;
END;
$$;

-- A benefit's place: project, organisation, app, owner (public: users id; sim: auth id).
CREATE OR REPLACE FUNCTION public.bac_benefit_info(p_schema TEXT, p_benefit UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_benefit IS NULL THEN RETURN NULL; END IF;
  IF p_schema = 'sim' THEN
    RETURN (SELECT jsonb_build_object('id', b.id, 'project_id', b.practice_project_id, 'owner', b.owner_user_id,
                                      'learner', pp.user_id, 'account_id', public.bj_project_account('sim', pp.id),
                                      'frequency', b.tracking_frequency, 'name', b.benefit_name, 'code', b.benefit_code,
                                      'status', b.benefit_status)
              FROM sim.practice_benefits b JOIN sim.practice_projects pp ON pp.id = b.practice_project_id
             WHERE b.id = p_benefit AND NOT b.is_deleted);
  END IF;
  RETURN (SELECT jsonb_build_object('id', b.id, 'project_id', b.project_id, 'owner', b.benefit_owner_user_id,
                                    'account_id', COALESCE(ac.account_id, p.account_id), 'programme_id', b.programme_id,
                                    'portfolio_id', b.portfolio_id, 'frequency', b.tracking_frequency,
                                    'name', b.benefit_name, 'code', b.benefit_code, 'status', b.benefit_status)
            FROM public.benefits b
            LEFT JOIN public.projects p ON p.id = b.project_id
            LEFT JOIN public.benefit_aftercare ac ON ac.benefit_id = b.id
           WHERE b.id = p_benefit AND NOT COALESCE(b.is_deleted, FALSE));
END;
$$;

-- B3: 'manage' | 'record' | 'view' | NULL.
CREATE OR REPLACE FUNCTION public.bac_access(p_schema TEXT, p_benefit UUID)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  b     JSONB := public.bac_benefit_info(p_schema, p_benefit);
  v_me  UUID;
  v_prj UUID;
BEGIN
  IF b IS NULL OR auth.uid() IS NULL THEN RETURN NULL; END IF;
  v_prj := (b ->> 'project_id')::UUID;
  IF p_schema = 'sim' THEN
    IF public.ew_can_manage('sim', v_prj) THEN RETURN 'manage'; END IF;
    IF (b ->> 'owner')::UUID = auth.uid() THEN RETURN 'record'; END IF;
    IF public.ew_can_read('sim', v_prj) THEN RETURN 'view'; END IF;
    RETURN NULL;
  END IF;
  v_me := public.auth_internal_user_id();
  IF (b ->> 'account_id')::UUID IN (SELECT public.auth_user_pmo_admin_account_ids()) THEN RETURN 'manage'; END IF;
  IF v_me IS NOT NULL AND (b ->> 'owner')::UUID = v_me THEN RETURN 'record'; END IF;
  IF v_me IS NOT NULL AND (
       EXISTS (SELECT 1 FROM public.programmes g
                WHERE (g.id = (b ->> 'programme_id')::UUID
                       OR g.id IN (SELECT pp.programme_id FROM public.programme_projects pp WHERE pp.project_id = v_prj))
                  AND v_me IN (g.programme_manager_user_id, g.programme_owner_user_id, g.owner_user_id))
    OR EXISTS (SELECT 1 FROM public.portfolios f
                WHERE (f.id = (b ->> 'portfolio_id')::UUID
                       OR f.id IN (SELECT pf.portfolio_id FROM public.portfolio_projects pf WHERE pf.project_id = v_prj))
                  AND v_me IN (f.portfolio_manager_user_id, f.portfolio_owner_user_id))) THEN
    RETURN 'view';
  END IF;
  IF v_prj IN (SELECT public.auth_user_accessible_project_ids())
     OR (v_me IS NOT NULL AND EXISTS (SELECT 1 FROM public.project_memberships pm WHERE pm.project_id = v_prj AND pm.user_id = v_me)) THEN
    RETURN 'view';
  END IF;
  RETURN NULL;
END;
$$;

-- Benefit reference: UUID, or benefit_code among the benefits the reader can reach.
CREATE OR REPLACE FUNCTION public.bac_resolve_benefit(p_schema TEXT, p_ref TEXT)
RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_ref TEXT := NULLIF(btrim(COALESCE(p_ref, '')), '');
BEGIN
  IF v_ref IS NULL THEN RETURN NULL; END IF;
  IF v_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN v_ref::UUID; END IF;
  IF p_schema = 'sim' THEN
    RETURN (SELECT b.id FROM sim.practice_benefits b
             WHERE b.benefit_code = v_ref AND NOT b.is_deleted
               AND b.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())
             ORDER BY b.created_at LIMIT 1);
  END IF;
  RETURN (SELECT b.id FROM public.benefits b
            JOIN public.projects p ON p.id = b.project_id
           WHERE b.benefit_code = v_ref AND NOT COALESCE(b.is_deleted, FALSE)
             AND p.account_id IN (SELECT public.auth_user_account_ids())
           ORDER BY b.created_at LIMIT 1);
END;
$$;

-- Benefit after all checks; p_need: 'view' | 'record' | 'manage'.
CREATE OR REPLACE FUNCTION public.bac_require_benefit(p_schema TEXT, p_ref TEXT, p_need TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_id     UUID;
  v_info   JSONB;
  v_access TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  v_id := public.bac_resolve_benefit(p_schema, p_ref);
  v_access := public.bac_access(p_schema, v_id);
  IF v_id IS NULL OR v_access IS NULL THEN RAISE EXCEPTION 'Benefit not found.' USING ERRCODE = 'P0002'; END IF;
  v_info := public.bac_benefit_info(p_schema, v_id);
  IF NOT public.bac_module_on(CASE WHEN p_schema = 'sim' THEN 'simulator' ELSE 'platform' END,
       CASE WHEN p_schema = 'sim' THEN (v_info ->> 'learner')::UUID ELSE auth.uid() END,
       (v_info ->> 'account_id')::UUID) THEN
    RAISE EXCEPTION 'Benefits after closure is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  IF (p_need = 'record' AND v_access NOT IN ('record', 'manage')) OR (p_need = 'manage' AND v_access <> 'manage') THEN
    RAISE EXCEPTION '%', CASE WHEN p_need = 'manage' THEN 'Only a PMO admin can do this.'
                              ELSE 'Only the benefit owner or a PMO admin can do this.' END USING ERRCODE = '42501';
  END IF;
  RETURN v_info || jsonb_build_object('access', v_access);
END;
$$;

CREATE OR REPLACE FUNCTION public.bac_log(p_schema TEXT, p_benefit UUID, p_project UUID, p_account UUID, p_type TEXT, p_details JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_schema = 'sim' THEN
    INSERT INTO sim.benefit_aftercare_events (practice_benefit_id, practice_project_id, event_type, actor_id, details)
    VALUES (p_benefit, p_project, p_type, auth.uid(), COALESCE(p_details, '{}'::jsonb));
  ELSE
    INSERT INTO public.benefit_aftercare_events (benefit_id, account_id, project_id, event_type, actor_id, details)
    VALUES (p_benefit, p_account, p_project, p_type, public.auth_internal_user_id(), COALESCE(p_details, '{}'::jsonb));
  END IF;
END;
$$;

-- B10: derived transition status of a project (open = not realised / lost / cancelled).
CREATE OR REPLACE FUNCTION public.bac_transition_status(p_project UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  WITH o AS (
    SELECT b.id, EXISTS (SELECT 1 FROM public.benefit_aftercare ac WHERE ac.benefit_id = b.id) AS handed
      FROM public.benefits b
     WHERE b.project_id = p_project AND NOT COALESCE(b.is_deleted, FALSE)
       AND lower(COALESCE(b.benefit_status, 'identified')) NOT IN ('realized', 'lost', 'cancelled'))
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM o WHERE NOT handed) THEN 'complete'
              WHEN EXISTS (SELECT 1 FROM o WHERE handed) THEN 'in_progress'
              ELSE 'not_started' END;
$$;

-- B10: while the module is on, the flag follows the handover. New closures get the derived value; a hand
-- edit of an existing closure is ignored (the handover save sets it, flag bac.derive = on).
CREATE OR REPLACE FUNCTION public.bac_closure_transition_guard()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID := (SELECT p.account_id FROM public.projects p WHERE p.id = NEW.project_id);
BEGIN
  IF NOT public.bac_module_on('platform', auth.uid(), v_account) THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.benefits_transition_status := public.bac_transition_status(NEW.project_id);
  ELSIF NEW.benefits_transition_status IS DISTINCT FROM OLD.benefits_transition_status
        AND COALESCE(current_setting('bac.derive', true), '') <> 'on' THEN
    NEW.benefits_transition_status := OLD.benefits_transition_status;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_project_closures_bac_transition ON public.project_closures;
CREATE TRIGGER trg_project_closures_bac_transition
  BEFORE INSERT OR UPDATE OF benefits_transition_status ON public.project_closures
  FOR EACH ROW EXECUTE FUNCTION public.bac_closure_transition_guard();

-- ── 1. Rows (internal): every aftercare row the reader can see, with access and due state ──
CREATE OR REPLACE FUNCTION public.bac_rows(p_schema TEXT)
RETURNS SETOF JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF p_schema = 'sim' THEN
    RETURN QUERY
    SELECT jsonb_build_object(
             'benefit_id', b.id, 'benefit_ref', COALESCE(NULLIF(b.benefit_code, ''), b.id::TEXT), 'name', b.benefit_name,
             'project_id', pp.id, 'project_name', pp.project_name,
             'project_code', COALESCE(pp.project_code, pp.practice_code, pp.id::TEXT),
             'unit', b.measurement_unit, 'baseline_value', b.baseline_value, 'target_value', b.target_value,
             'current_value', b.current_value, 'realized_value', b.realized_value, 'benefit_status', b.benefit_status,
             'frequency', b.tracking_frequency, 'owner_id', b.owner_user_id, 'owner_name', public.bac_auth_name(b.owner_user_id),
             'next_due_date', ac.next_due_date, 'review_by_date', ac.review_by_date, 'state', ac.state,
             'due_state', public.bac_due_state(ac.state, ac.next_due_date, ac.review_by_date, CURRENT_DATE,
                                               (s ->> 'lead_days')::INT, (s ->> 'escalation_days')::INT),
             'last_measured_date', b.last_measured_date, 'proposed_status', ac.proposed_status,
             'handed_over_at', ac.handed_over_at, 'decided_at', ac.decided_at,
             'access', public.bac_access('sim', b.id))
      FROM sim.benefit_aftercare ac
      JOIN sim.practice_benefits b ON b.id = ac.practice_benefit_id AND NOT b.is_deleted
      JOIN sim.practice_projects pp ON pp.id = ac.practice_project_id
      CROSS JOIN LATERAL (SELECT public.bac_settings(public.bj_project_account('sim', pp.id)) AS s) st
     WHERE ac.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids());
    RETURN;
  END IF;
  RETURN QUERY
  SELECT r FROM (
    SELECT jsonb_build_object(
             'benefit_id', b.id, 'benefit_ref', COALESCE(NULLIF(b.benefit_code, ''), b.id::TEXT), 'name', b.benefit_name,
             'project_id', p.id, 'project_name', p.project_name, 'project_code', p.project_code,
             'unit', b.measurement_unit, 'baseline_value', b.baseline_value, 'target_value', b.target_value,
             'current_value', b.current_value, 'realized_value', b.realized_value, 'benefit_status', b.benefit_status,
             'frequency', b.tracking_frequency, 'owner_id', b.benefit_owner_user_id,
             'owner_name', public.bac_user_name(b.benefit_owner_user_id),
             'next_due_date', ac.next_due_date, 'review_by_date', ac.review_by_date, 'state', ac.state,
             'due_state', public.bac_due_state(ac.state, ac.next_due_date, ac.review_by_date,
                                               public.ew_project_today('public', p.id, ac.account_id),
                                               (st.s ->> 'lead_days')::INT, (st.s ->> 'escalation_days')::INT),
             'last_measured_date', b.last_measured_date, 'proposed_status', ac.proposed_status,
             'handed_over_at', ac.handed_over_at, 'decided_at', ac.decided_at,
             'access', public.bac_access('public', b.id)) AS r
      FROM public.benefit_aftercare ac
      JOIN public.benefits b ON b.id = ac.benefit_id AND NOT COALESCE(b.is_deleted, FALSE)
      JOIN public.projects p ON p.id = ac.project_id
      CROSS JOIN LATERAL (SELECT public.bac_settings(ac.account_id) AS s) st
     WHERE ac.account_id IN (SELECT public.auth_user_account_ids())) x
   WHERE r ->> 'access' IS NOT NULL;
END;
$$;

-- ── 2. Handover at closure (B2, B10) ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.bac_handover_list_impl(p_schema TEXT, p_project TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info    JSONB := public.bac_require_project(p_schema, p_project, FALSE);
  v_id      UUID := (v_info ->> 'id')::UUID;
  v_account UUID := (v_info ->> 'account_id')::UUID;
  v_set     JSONB := public.bac_settings(v_account);
  v_today   DATE := public.ew_project_today(p_schema, v_id, v_account);
  v_rows    JSONB;
  v_members JSONB;
BEGIN
  IF p_schema = 'sim' THEN
    v_rows := COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'benefit_id', b.id, 'benefit_ref', COALESCE(NULLIF(b.benefit_code, ''), b.id::TEXT), 'name', b.benefit_name,
                 'benefit_status', b.benefit_status, 'frequency', b.tracking_frequency, 'owner_id', b.owner_user_id,
                 'owner_name', public.bac_auth_name(b.owner_user_id), 'handed_over', ac.practice_benefit_id IS NOT NULL,
                 'state', ac.state, 'next_due_date', ac.next_due_date, 'review_by_date', ac.review_by_date)
                 ORDER BY lower(b.benefit_name), b.created_at)
               FROM sim.practice_benefits b
               LEFT JOIN sim.benefit_aftercare ac ON ac.practice_benefit_id = b.id
              WHERE b.practice_project_id = v_id AND NOT b.is_deleted
                AND b.benefit_status NOT IN ('realized', 'lost', 'cancelled')), '[]'::jsonb);
    v_members := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', COALESCE(public.bac_auth_name(m.id), 'Practice team member'))
                                            ORDER BY lower(COALESCE(public.bac_auth_name(m.id), '')))
                  FROM (SELECT pp.user_id AS id FROM sim.practice_projects pp WHERE pp.id = v_id
                        UNION
                        SELECT m.user_id FROM sim.practice_project_memberships m
                         WHERE m.practice_project_id = v_id AND COALESCE(m.is_active, TRUE)) m), '[]'::jsonb);
  ELSE
    v_rows := COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'benefit_id', b.id, 'benefit_ref', COALESCE(NULLIF(b.benefit_code, ''), b.id::TEXT), 'name', b.benefit_name,
                 'benefit_status', b.benefit_status, 'frequency', b.tracking_frequency, 'owner_id', b.benefit_owner_user_id,
                 'owner_name', public.bac_user_name(b.benefit_owner_user_id), 'handed_over', ac.benefit_id IS NOT NULL,
                 'state', ac.state, 'next_due_date', ac.next_due_date, 'review_by_date', ac.review_by_date)
                 ORDER BY lower(b.benefit_name), b.created_at)
               FROM public.benefits b
               LEFT JOIN public.benefit_aftercare ac ON ac.benefit_id = b.id
              WHERE b.project_id = v_id AND NOT COALESCE(b.is_deleted, FALSE)
                AND lower(COALESCE(b.benefit_status, 'identified')) NOT IN ('realized', 'lost', 'cancelled')), '[]'::jsonb);
    v_members := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', COALESCE(NULLIF(btrim(u.full_name), ''), u.email))
                                            ORDER BY lower(COALESCE(NULLIF(btrim(u.full_name), ''), u.email)))
                  FROM public.users u WHERE u.id IN (SELECT public.bac_org_member_ids(v_account))), '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object(
    'project', jsonb_build_object('id', v_id, 'name', v_info ->> 'name', 'code', v_info ->> 'code'),
    'can_edit', public.ew_can_manage(p_schema, v_id),
    'transition_status', CASE WHEN p_schema = 'public' THEN public.bac_transition_status(v_id) END,
    'default_review_by', (v_today + make_interval(months => (v_set ->> 'review_by_months')::INT))::DATE,
    'today', v_today,
    'benefits', v_rows,
    'members', v_members);
END;
$$;

CREATE OR REPLACE FUNCTION public.bac_handover_save_impl(p_schema TEXT, p_project TEXT, p_rows JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info    JSONB := public.bac_require_project(p_schema, p_project, TRUE);
  v_id      UUID := (v_info ->> 'id')::UUID;
  v_account UUID := (v_info ->> 'account_id')::UUID;
  v_today   DATE := public.ew_project_today(p_schema, v_id, v_account);
  r         JSONB;
  v_ben     UUID;
  v_owner   UUID;
  v_due     DATE;
  v_review  DATE;
  v_freq    TEXT;
  v_status  TEXT;
  v_state   TEXT;
  v_name    TEXT;
  v_row     JSONB;
BEGIN
  IF jsonb_typeof(COALESCE(p_rows, 'null'::jsonb)) <> 'array' OR jsonb_array_length(p_rows) = 0 THEN
    RAISE EXCEPTION 'Nothing to save.' USING ERRCODE = '22023';
  END IF;
  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_ben := NULLIF(r ->> 'benefit_id', '')::UUID;
    v_owner := NULLIF(r ->> 'owner_id', '')::UUID;
    v_due := NULLIF(r ->> 'next_due_date', '')::DATE;
    v_review := NULLIF(r ->> 'review_by_date', '')::DATE;
    IF p_schema = 'sim' THEN
      v_row := (SELECT jsonb_build_object('freq', b.tracking_frequency, 'status', b.benefit_status, 'name', b.benefit_name, 'state', ac.state)
                  FROM sim.practice_benefits b LEFT JOIN sim.benefit_aftercare ac ON ac.practice_benefit_id = b.id
                 WHERE b.id = v_ben AND b.practice_project_id = v_id AND NOT b.is_deleted);
    ELSE
      v_row := (SELECT jsonb_build_object('freq', b.tracking_frequency, 'status', b.benefit_status, 'name', b.benefit_name, 'state', ac.state)
                  FROM public.benefits b LEFT JOIN public.benefit_aftercare ac ON ac.benefit_id = b.id
                 WHERE b.id = v_ben AND b.project_id = v_id AND NOT COALESCE(b.is_deleted, FALSE));
    END IF;
    v_freq := v_row ->> 'freq';
    v_status := v_row ->> 'status';
    v_name := v_row ->> 'name';
    v_state := v_row ->> 'state';
    IF v_name IS NULL THEN RAISE EXCEPTION 'That benefit is not on this project.' USING ERRCODE = 'P0002'; END IF;
    IF lower(COALESCE(v_status, '')) IN ('realized', 'lost', 'cancelled') THEN
      RAISE EXCEPTION '"%" is already closed (%), so it is not handed over.', v_name, v_status USING ERRCODE = '22023';
    END IF;
    IF v_state = 'ended' THEN RAISE EXCEPTION 'Tracking of "%" has already ended.', v_name USING ERRCODE = '22023'; END IF;
    IF v_owner IS NULL THEN RAISE EXCEPTION 'Choose an owner for "%".', v_name USING ERRCODE = '22023'; END IF;
    IF p_schema = 'sim' THEN
      IF v_owner NOT IN (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = v_id
                         UNION SELECT m.user_id FROM sim.practice_project_memberships m
                                WHERE m.practice_project_id = v_id AND COALESCE(m.is_active, TRUE)) THEN
        RAISE EXCEPTION 'The owner of "%" must be on the practice project.', v_name USING ERRCODE = '22023';
      END IF;
    ELSIF v_owner NOT IN (SELECT public.bac_org_member_ids(v_account)) THEN
      RAISE EXCEPTION 'The owner of "%" must be an active member of your organisation.', v_name USING ERRCODE = '22023';
    END IF;
    IF v_due IS NULL AND public.bac_period(v_freq) IS NOT NULL THEN
      RAISE EXCEPTION 'Choose the next measurement date for "%".', v_name USING ERRCODE = '22023';
    END IF;
    IF v_review IS NULL THEN RAISE EXCEPTION 'Choose a review-by date for "%".', v_name USING ERRCODE = '22023'; END IF;
    IF v_review < v_today THEN RAISE EXCEPTION 'The review-by date of "%" is in the past.', v_name USING ERRCODE = '22023'; END IF;
    IF v_due IS NOT NULL AND v_due > v_review THEN
      RAISE EXCEPTION 'The next measurement of "%" is after its review-by date.', v_name USING ERRCODE = '22023';
    END IF;
    IF public.bac_period(v_freq) IS NULL THEN v_due := NULL; END IF;

    IF p_schema = 'sim' THEN
      UPDATE sim.practice_benefits SET owner_user_id = v_owner, updated_by = auth.uid() WHERE id = v_ben;
      INSERT INTO sim.benefit_aftercare (practice_benefit_id, practice_project_id, next_due_date, review_by_date, handed_over_by)
      VALUES (v_ben, v_id, v_due, v_review, auth.uid())
      ON CONFLICT (practice_benefit_id) DO UPDATE
        SET next_due_date = EXCLUDED.next_due_date, review_by_date = EXCLUDED.review_by_date, updated_at = NOW();
    ELSE
      UPDATE public.benefits SET benefit_owner_user_id = v_owner, next_measurement_date = v_due, updated_at = NOW(),
                                 updated_by = public.auth_internal_user_id()
       WHERE id = v_ben;
      INSERT INTO public.benefit_aftercare (benefit_id, account_id, project_id, next_due_date, review_by_date, handed_over_by)
      VALUES (v_ben, v_account, v_id, v_due, v_review, public.auth_internal_user_id())
      ON CONFLICT (benefit_id) DO UPDATE
        SET next_due_date = EXCLUDED.next_due_date, review_by_date = EXCLUDED.review_by_date, updated_at = NOW();
    END IF;
    PERFORM public.bac_log(p_schema, v_ben, v_id, v_account, 'handover',
      jsonb_build_object('owner_id', v_owner, 'next_due_date', v_due, 'review_by_date', v_review));
  END LOOP;

  IF p_schema = 'public' THEN
    PERFORM set_config('bac.derive', 'on', true);
    UPDATE public.project_closures SET benefits_transition_status = public.bac_transition_status(v_id), updated_at = NOW()
     WHERE project_id = v_id AND NOT COALESCE(is_deleted, FALSE);
    PERFORM set_config('bac.derive', 'off', true);
  END IF;
  RETURN public.bac_handover_list_impl(p_schema, p_project);
END;
$$;

-- ── 3. Lists ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.bac_my_list_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_me UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_schema = 'sim' THEN
    IF NOT public.bac_module_on('simulator', auth.uid(), NULL) THEN
      RAISE EXCEPTION 'Benefits after closure is not available for this organisation.' USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object('rows', COALESCE((SELECT jsonb_agg(r ORDER BY lower(r ->> 'name'))
      FROM public.bac_rows('sim') r WHERE (r ->> 'owner_id')::UUID = auth.uid() OR r ->> 'access' = 'manage'), '[]'::jsonb));
  END IF;
  IF NOT public.bac_module_on('platform', auth.uid(), public.auth_user_current_account_id()) THEN
    RAISE EXCEPTION 'Benefits after closure is not available for this organisation.' USING ERRCODE = '42501';
  END IF;
  v_me := public.auth_internal_user_id();
  RETURN jsonb_build_object('rows', COALESCE((SELECT jsonb_agg(r ORDER BY lower(r ->> 'name'))
    FROM public.bac_rows('public') r WHERE (r ->> 'owner_id')::UUID = v_me), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.bac_list_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_account UUID;
  v_incomplete JSONB := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_schema = 'sim' THEN
    IF NOT public.bac_module_on('simulator', auth.uid(), NULL) THEN
      RAISE EXCEPTION 'Benefits after closure is not available for this organisation.' USING ERRCODE = '42501';
    END IF;
  ELSE
    v_account := public.auth_user_current_account_id();
    IF NOT public.bac_module_on('platform', auth.uid(), v_account) THEN
      RAISE EXCEPTION 'Benefits after closure is not available for this organisation.' USING ERRCODE = '42501';
    END IF;
    -- Closures whose transition is not complete (B2), organisations the reader is PMO admin of.
    v_incomplete := COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'project_id', p.id, 'project_name', p.project_name, 'project_code', p.project_code,
                        'transition_status', public.bac_transition_status(p.id),
                        'closure_status', pc.closure_status, 'closure_date', COALESCE(pc.actual_closure_date, pc.planned_closure_date))
                        ORDER BY lower(p.project_name))
                      FROM public.project_closures pc JOIN public.projects p ON p.id = pc.project_id
                     WHERE NOT COALESCE(pc.is_deleted, FALSE) AND NOT COALESCE(p.is_deleted, FALSE)
                       AND p.account_id IN (SELECT public.auth_user_pmo_admin_account_ids())
                       AND public.bac_transition_status(p.id) <> 'complete'), '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object(
    'rows', COALESCE((SELECT jsonb_agg(r ORDER BY lower(r ->> 'name')) FROM public.bac_rows(p_schema) r), '[]'::jsonb),
    'incomplete_closures', v_incomplete,
    'can_manage', CASE WHEN p_schema = 'sim' THEN TRUE
                       ELSE v_account IN (SELECT public.auth_user_pmo_admin_account_ids()) END,
    'settings', public.bac_settings(CASE WHEN p_schema = 'sim' THEN NULL ELSE v_account END));
END;
$$;

-- ── 4. One benefit ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.bac_get_impl(p_schema TEXT, p_benefit TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.bac_require_benefit(p_schema, p_benefit, 'view');
  v_id   UUID := (v_info ->> 'id')::UUID;
  v_row  JSONB;
  v_meas JSONB;
  v_hist JSONB;
  v_ac   JSONB;
  v_members JSONB := '[]'::jsonb;
BEGIN
  v_row := (SELECT r FROM public.bac_rows(p_schema) r WHERE (r ->> 'benefit_id')::UUID = v_id LIMIT 1);
  IF p_schema = 'sim' THEN
    v_ac := (SELECT to_jsonb(ac) FROM sim.benefit_aftercare ac WHERE ac.practice_benefit_id = v_id);
    v_meas := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'measurement_date', m.measurement_date,
                 'measurement_value', m.measurement_value, 'data_quality', m.data_quality, 'notes', m.notes,
                 'recorded_by', public.bac_auth_name(m.user_id), 'created_at', m.created_at)
                 ORDER BY m.measurement_date DESC, m.created_at DESC)
               FROM sim.practice_benefit_measurements m WHERE m.practice_benefit_id = v_id AND NOT m.is_deleted), '[]'::jsonb);
    v_hist := COALESCE((SELECT jsonb_agg(jsonb_build_object('event_type', e.event_type, 'details', e.details,
                 'actor', public.bac_auth_name(e.actor_id), 'created_at', e.created_at) ORDER BY e.created_at DESC)
               FROM sim.benefit_aftercare_events e WHERE e.practice_benefit_id = v_id), '[]'::jsonb);
  ELSE
    v_ac := (SELECT to_jsonb(ac) || jsonb_build_object('handed_over_by_name', public.bac_user_name(ac.handed_over_by),
                                                        'decided_by_name', public.bac_user_name(ac.decided_by),
                                                        'proposed_by_name', public.bac_user_name(ac.proposed_by))
               FROM public.benefit_aftercare ac WHERE ac.benefit_id = v_id);
    v_meas := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'measurement_date', m.measurement_date,
                 'measurement_value', m.measurement_value, 'data_quality', m.data_quality, 'notes', m.notes,
                 'recorded_by', public.bac_user_name(m.created_by), 'created_at', m.created_at)
                 ORDER BY m.measurement_date DESC, m.created_at DESC)
               FROM public.benefit_measurements m WHERE m.benefit_id = v_id AND NOT COALESCE(m.is_deleted, FALSE)), '[]'::jsonb);
    v_hist := COALESCE((SELECT jsonb_agg(jsonb_build_object('event_type', e.event_type, 'details', e.details,
                 'actor', public.bac_user_name(e.actor_id), 'created_at', e.created_at) ORDER BY e.created_at DESC)
               FROM public.benefit_aftercare_events e WHERE e.benefit_id = v_id), '[]'::jsonb);
    IF v_info ->> 'access' = 'manage' THEN
      v_members := COALESCE((SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', COALESCE(NULLIF(btrim(u.full_name), ''), u.email))
                                              ORDER BY lower(COALESCE(NULLIF(btrim(u.full_name), ''), u.email)))
                    FROM public.users u WHERE u.id IN (SELECT public.bac_org_member_ids((v_info ->> 'account_id')::UUID))), '[]'::jsonb);
    END IF;
  END IF;
  IF v_ac IS NULL THEN RAISE EXCEPTION 'This benefit has not been handed over yet.' USING ERRCODE = 'P0002'; END IF;
  RETURN jsonb_build_object('benefit', v_row, 'aftercare', v_ac, 'measurements', v_meas, 'history', v_hist,
                            'access', v_info ->> 'access', 'members', v_members);
END;
$$;

-- ── 5. Record a measurement (B4: next due = this measurement + one period) ───
CREATE OR REPLACE FUNCTION public.bac_record_impl(p_schema TEXT, p_benefit TEXT, p_date DATE, p_value NUMERIC,
                                                  p_quality TEXT, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info  JSONB := public.bac_require_benefit(p_schema, p_benefit, 'record');
  v_id    UUID := (v_info ->> 'id')::UUID;
  v_prj   UUID := (v_info ->> 'project_id')::UUID;
  v_acc   UUID := (v_info ->> 'account_id')::UUID;
  v_state TEXT;
  v_next  DATE;
  v_mid   UUID;
BEGIN
  v_state := CASE WHEN p_schema = 'sim' THEN (SELECT state FROM sim.benefit_aftercare WHERE practice_benefit_id = v_id)
                  ELSE (SELECT state FROM public.benefit_aftercare WHERE benefit_id = v_id) END;
  IF v_state IS NULL THEN RAISE EXCEPTION 'This benefit has not been handed over yet.' USING ERRCODE = 'P0002'; END IF;
  IF v_state <> 'tracking' THEN RAISE EXCEPTION 'Tracking of this benefit is ending, so no new measurement can be added.' USING ERRCODE = '22023'; END IF;
  IF p_date IS NULL OR p_value IS NULL THEN RAISE EXCEPTION 'Enter the date and the value.' USING ERRCODE = '22023'; END IF;
  IF p_date > public.ew_project_today(p_schema, v_prj, v_acc) THEN
    RAISE EXCEPTION 'The measurement date cannot be in the future.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_quality, 'good') NOT IN ('excellent', 'good', 'fair', 'poor', 'unknown') THEN
    RAISE EXCEPTION 'Choose a data quality.' USING ERRCODE = '22023';
  END IF;
  IF length(COALESCE(p_note, '')) > 2000 THEN RAISE EXCEPTION 'Keep the note to 2000 characters.' USING ERRCODE = '22023'; END IF;
  v_next := public.bac_next_due(v_info ->> 'frequency', p_date);
  v_mid := gen_random_uuid();

  IF p_schema = 'sim' THEN
    INSERT INTO sim.practice_benefit_measurements (id, practice_benefit_id, measurement_date, measurement_value, data_quality, notes, user_id)
    VALUES (v_mid, v_id, p_date, p_value, COALESCE(p_quality, 'good'), NULLIF(btrim(COALESCE(p_note, '')), ''), auth.uid());
    UPDATE sim.practice_benefits SET current_value = p_value, last_measured_date = GREATEST(COALESCE(last_measured_date, p_date), p_date),
                                     updated_by = auth.uid()
     WHERE id = v_id;
    UPDATE sim.benefit_aftercare SET next_due_date = v_next, updated_at = NOW() WHERE practice_benefit_id = v_id;
  ELSE
    INSERT INTO public.benefit_measurements (id, benefit_id, measurement_date, measurement_value, measurement_unit, measurement_type,
                                             data_quality, notes, created_by)
    VALUES (v_mid, v_id, p_date, p_value, (SELECT measurement_unit FROM public.benefits WHERE id = v_id), 'actual',
            COALESCE(p_quality, 'good'), NULLIF(btrim(COALESCE(p_note, '')), ''), public.auth_internal_user_id());
    UPDATE public.benefits SET current_value = p_value, last_measured_date = GREATEST(COALESCE(last_measured_date, p_date), p_date),
                               next_measurement_date = v_next, updated_at = NOW(), updated_by = public.auth_internal_user_id()
     WHERE id = v_id;
    UPDATE public.benefit_aftercare SET next_due_date = v_next, updated_at = NOW() WHERE benefit_id = v_id;
  END IF;
  PERFORM public.bac_log(p_schema, v_id, v_prj, v_acc, 'measurement',
    jsonb_build_object('measurement_id', v_mid, 'measurement_date', p_date, 'value', p_value, 'next_due_date', v_next));
  RETURN jsonb_build_object('measurement_id', v_mid, 'next_due_date', v_next, 'benefit_ref', v_info ->> 'code');
END;
$$;

-- ── 6. Owner change, end of tracking, extension (B3, B5) ─────────────────────
CREATE OR REPLACE FUNCTION public.bac_reassign_impl(p_schema TEXT, p_benefit TEXT, p_owner UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.bac_require_benefit(p_schema, p_benefit, 'manage');
  v_id   UUID := (v_info ->> 'id')::UUID;
  v_prj  UUID := (v_info ->> 'project_id')::UUID;
  v_acc  UUID := (v_info ->> 'account_id')::UUID;
BEGIN
  IF p_owner IS NULL THEN RAISE EXCEPTION 'Choose the new owner.' USING ERRCODE = '22023'; END IF;
  IF p_schema = 'sim' THEN
    IF p_owner NOT IN (SELECT pp.user_id FROM sim.practice_projects pp WHERE pp.id = v_prj
                       UNION SELECT m.user_id FROM sim.practice_project_memberships m
                              WHERE m.practice_project_id = v_prj AND COALESCE(m.is_active, TRUE)) THEN
      RAISE EXCEPTION 'The owner must be on the practice project.' USING ERRCODE = '22023';
    END IF;
    UPDATE sim.practice_benefits SET owner_user_id = p_owner, updated_by = auth.uid() WHERE id = v_id;
  ELSE
    IF p_owner NOT IN (SELECT public.bac_org_member_ids(v_acc)) THEN
      RAISE EXCEPTION 'The owner must be an active member of your organisation.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.benefits SET benefit_owner_user_id = p_owner, updated_at = NOW(), updated_by = public.auth_internal_user_id()
     WHERE id = v_id;
  END IF;
  PERFORM public.bac_log(p_schema, v_id, v_prj, v_acc, 'owner_reassigned',
    jsonb_build_object('from', v_info ->> 'owner', 'to', p_owner));
  RETURN jsonb_build_object('benefit_ref', v_info ->> 'code', 'owner_id', p_owner);
END;
$$;

CREATE OR REPLACE FUNCTION public.bac_propose_end_impl(p_schema TEXT, p_benefit TEXT, p_status TEXT, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info  JSONB := public.bac_require_benefit(p_schema, p_benefit, 'record');
  v_id    UUID := (v_info ->> 'id')::UUID;
  v_note  TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_state TEXT;
BEGIN
  IF COALESCE(p_status, '') NOT IN ('realized', 'partially_realized', 'lost') THEN
    RAISE EXCEPTION 'Choose the final status.' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NULL THEN RAISE EXCEPTION 'Add a closing note.' USING ERRCODE = '22023'; END IF;
  IF length(v_note) > 2000 THEN RAISE EXCEPTION 'Keep the closing note to 2000 characters.' USING ERRCODE = '22023'; END IF;
  v_state := CASE WHEN p_schema = 'sim' THEN (SELECT state FROM sim.benefit_aftercare WHERE practice_benefit_id = v_id)
                  ELSE (SELECT state FROM public.benefit_aftercare WHERE benefit_id = v_id) END;
  IF v_state IS DISTINCT FROM 'tracking' THEN RAISE EXCEPTION 'Tracking of this benefit is not open.' USING ERRCODE = '22023'; END IF;
  IF p_schema = 'sim' THEN
    UPDATE sim.benefit_aftercare SET state = 'end_proposed', proposed_status = p_status, closing_note = v_note,
                                     proposed_at = NOW(), proposed_by = auth.uid(), decided_at = NULL, decided_by = NULL,
                                     decision_comment = NULL, updated_at = NOW()
     WHERE practice_benefit_id = v_id;
  ELSE
    UPDATE public.benefit_aftercare SET state = 'end_proposed', proposed_status = p_status, closing_note = v_note,
                                        proposed_at = NOW(), proposed_by = public.auth_internal_user_id(), decided_at = NULL,
                                        decided_by = NULL, decision_comment = NULL, updated_at = NOW()
     WHERE benefit_id = v_id;
  END IF;
  PERFORM public.bac_log(p_schema, v_id, (v_info ->> 'project_id')::UUID, (v_info ->> 'account_id')::UUID, 'end_proposed',
    jsonb_build_object('status', p_status));
  RETURN jsonb_build_object('benefit_ref', v_info ->> 'code', 'state', 'end_proposed');
END;
$$;

CREATE OR REPLACE FUNCTION public.bac_decide_end_impl(p_schema TEXT, p_benefit TEXT, p_confirm BOOLEAN, p_comment TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info    JSONB := public.bac_require_benefit(p_schema, p_benefit, 'manage');
  v_id      UUID := (v_info ->> 'id')::UUID;
  v_prj     UUID := (v_info ->> 'project_id')::UUID;
  v_acc     UUID := (v_info ->> 'account_id')::UUID;
  v_comment TEXT := NULLIF(btrim(COALESCE(p_comment, '')), '');
  v_state   TEXT;
  v_status  TEXT;
  v_today   DATE := public.ew_project_today(p_schema, v_prj, v_acc);
BEGIN
  IF p_confirm IS NULL THEN RAISE EXCEPTION 'Confirm or send back.' USING ERRCODE = '22023'; END IF;
  IF v_comment IS NULL THEN RAISE EXCEPTION 'Add a comment.' USING ERRCODE = '22023'; END IF;
  IF length(v_comment) > 2000 THEN RAISE EXCEPTION 'Keep the comment to 2000 characters.' USING ERRCODE = '22023'; END IF;
  IF p_schema = 'sim' THEN
    v_state := (SELECT state FROM sim.benefit_aftercare WHERE practice_benefit_id = v_id);
    v_status := (SELECT proposed_status FROM sim.benefit_aftercare WHERE practice_benefit_id = v_id);
  ELSE
    v_state := (SELECT state FROM public.benefit_aftercare WHERE benefit_id = v_id);
    v_status := (SELECT proposed_status FROM public.benefit_aftercare WHERE benefit_id = v_id);
  END IF;
  IF v_state IS DISTINCT FROM 'end_proposed' THEN RAISE EXCEPTION 'Nothing is waiting for confirmation.' USING ERRCODE = '22023'; END IF;

  IF p_schema = 'sim' THEN
    UPDATE sim.benefit_aftercare
       SET state = CASE WHEN p_confirm THEN 'ended' ELSE 'tracking' END, decided_at = NOW(), decided_by = auth.uid(),
           decision_comment = v_comment, updated_at = NOW()
     WHERE practice_benefit_id = v_id;
    IF p_confirm THEN
      UPDATE sim.practice_benefits
         SET benefit_status = v_status,
             realized_value = CASE WHEN v_status IN ('realized', 'partially_realized') THEN COALESCE(current_value, realized_value) ELSE realized_value END,
             actual_realization_date = CASE WHEN v_status IN ('realized', 'partially_realized') THEN v_today ELSE actual_realization_date END,
             updated_by = auth.uid()
       WHERE id = v_id;
    END IF;
  ELSE
    UPDATE public.benefit_aftercare
       SET state = CASE WHEN p_confirm THEN 'ended' ELSE 'tracking' END, decided_at = NOW(),
           decided_by = public.auth_internal_user_id(), decision_comment = v_comment, updated_at = NOW()
     WHERE benefit_id = v_id;
    IF p_confirm THEN
      UPDATE public.benefits
         SET benefit_status = v_status,
             realized_value = CASE WHEN v_status IN ('realized', 'partially_realized') THEN COALESCE(current_value, realized_value) ELSE realized_value END,
             actual_realization_date = CASE WHEN v_status IN ('realized', 'partially_realized') THEN v_today ELSE actual_realization_date END,
             next_measurement_date = NULL, updated_at = NOW(), updated_by = public.auth_internal_user_id()
       WHERE id = v_id;
    END IF;
  END IF;
  PERFORM public.bac_log(p_schema, v_id, v_prj, v_acc, CASE WHEN p_confirm THEN 'end_confirmed' ELSE 'end_sent_back' END,
    jsonb_build_object('status', v_status, 'comment', v_comment));
  RETURN jsonb_build_object('benefit_ref', v_info ->> 'code', 'state', CASE WHEN p_confirm THEN 'ended' ELSE 'tracking' END);
END;
$$;

CREATE OR REPLACE FUNCTION public.bac_extend_impl(p_schema TEXT, p_benefit TEXT, p_review_by DATE, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info   JSONB := public.bac_require_benefit(p_schema, p_benefit, 'record');
  v_id     UUID := (v_info ->> 'id')::UUID;
  v_prj    UUID := (v_info ->> 'project_id')::UUID;
  v_acc    UUID := (v_info ->> 'account_id')::UUID;
  v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_old    DATE;
  v_state  TEXT;
BEGIN
  IF p_schema = 'sim' THEN
    v_old := (SELECT review_by_date FROM sim.benefit_aftercare WHERE practice_benefit_id = v_id);
    v_state := (SELECT state FROM sim.benefit_aftercare WHERE practice_benefit_id = v_id);
  ELSE
    v_old := (SELECT review_by_date FROM public.benefit_aftercare WHERE benefit_id = v_id);
    v_state := (SELECT state FROM public.benefit_aftercare WHERE benefit_id = v_id);
  END IF;
  IF v_state IS DISTINCT FROM 'tracking' THEN RAISE EXCEPTION 'Tracking of this benefit is not open.' USING ERRCODE = '22023'; END IF;
  IF p_review_by IS NULL OR p_review_by <= GREATEST(COALESCE(v_old, p_review_by), public.ew_project_today(p_schema, v_prj, v_acc)) THEN
    RAISE EXCEPTION 'Choose a new review-by date after the current one.' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'Give a reason for extending.' USING ERRCODE = '22023'; END IF;
  IF length(v_reason) > 1000 THEN RAISE EXCEPTION 'Keep the reason to 1000 characters.' USING ERRCODE = '22023'; END IF;
  IF p_schema = 'sim' THEN
    UPDATE sim.benefit_aftercare SET review_by_date = p_review_by, updated_at = NOW() WHERE practice_benefit_id = v_id;
  ELSE
    UPDATE public.benefit_aftercare SET review_by_date = p_review_by, updated_at = NOW() WHERE benefit_id = v_id;
  END IF;
  PERFORM public.bac_log(p_schema, v_id, v_prj, v_acc, 'extend',
    jsonb_build_object('from', v_old, 'to', p_review_by, 'reason', v_reason));
  RETURN jsonb_build_object('benefit_ref', v_info ->> 'code', 'review_by_date', p_review_by);
END;
$$;

-- ── 7. Simulator: "Advance one period" (B11) ─────────────────────────────────
-- Moves the practice project's due and review-by dates one tracking period earlier (on_demand: one month),
-- so the next measurement falls due now. Same effect as time passing; no clock table.
CREATE OR REPLACE FUNCTION public.bac_advance_impl(p_project TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_info JSONB := public.bac_require_project('sim', p_project, TRUE);
  v_id   UUID := (v_info ->> 'id')::UUID;
  v_n    INT;
BEGIN
  UPDATE sim.benefit_aftercare ac
     SET next_due_date = CASE WHEN ac.next_due_date IS NULL THEN NULL
                              ELSE (ac.next_due_date - COALESCE(public.bac_period(b.tracking_frequency), INTERVAL '1 month'))::DATE END,
         review_by_date = (ac.review_by_date - COALESCE(public.bac_period(b.tracking_frequency), INTERVAL '1 month'))::DATE,
         updated_at = NOW()
    FROM sim.practice_benefits b
   WHERE b.id = ac.practice_benefit_id AND ac.practice_project_id = v_id AND ac.state = 'tracking';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  INSERT INTO sim.benefit_aftercare_events (practice_benefit_id, practice_project_id, event_type, actor_id, details)
  SELECT ac.practice_benefit_id, v_id, 'advance', auth.uid(), jsonb_build_object('next_due_date', ac.next_due_date)
    FROM sim.benefit_aftercare ac WHERE ac.practice_project_id = v_id AND ac.state = 'tracking';
  RETURN jsonb_build_object('advanced', v_n);
END;
$$;

-- ── 8. Settings (B7) ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.bac_settings_get_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_account UUID;
  v_org     JSONB;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF p_schema = 'public' THEN v_account := public.auth_user_current_account_id(); END IF;
  v_org := (SELECT to_jsonb(s) || jsonb_build_object('updated_by_name', public.bac_user_name(s.updated_by))
              FROM public.benefits_after_closure_settings s WHERE v_account IS NOT NULL AND s.account_id = v_account);
  RETURN jsonb_build_object(
    'defaults', public.bac_settings(NULL),
    'effective', public.bac_settings(v_account),
    'organisation', v_org,
    'can_edit', p_schema = 'public' AND v_account IN (SELECT public.auth_user_pmo_admin_account_ids()));
END;
$$;

CREATE OR REPLACE FUNCTION public.bac_settings_set_impl(p_review_by_months INT, p_lead_days INT, p_escalation_days INT, p_inherit BOOLEAN)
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
    DELETE FROM public.benefits_after_closure_settings WHERE account_id = v_account;
    DELETE FROM public.reminder_lead_time_settings
     WHERE account_id = v_account AND record_type IN ('benefit_measurement_due', 'benefit_review_due');
  ELSE
    IF p_review_by_months IS NULL OR p_review_by_months NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Review-by period must be 1 to 120 months.' USING ERRCODE = '22023';
    END IF;
    IF p_lead_days IS NULL OR p_lead_days NOT BETWEEN 0 AND 60 THEN
      RAISE EXCEPTION 'Reminder lead time must be 0 to 60 days.' USING ERRCODE = '22023';
    END IF;
    IF p_escalation_days IS NULL OR p_escalation_days NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Escalation must be 1 to 120 days.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.benefits_after_closure_settings (account_id, review_by_months, lead_days, escalation_days, updated_by)
    VALUES (v_account, p_review_by_months, p_lead_days, p_escalation_days, v_me)
    ON CONFLICT ((COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid))) DO UPDATE
      SET review_by_months = EXCLUDED.review_by_months, lead_days = EXCLUDED.lead_days,
          escalation_days = EXCLUDED.escalation_days, updated_by = EXCLUDED.updated_by, updated_at = NOW();
    -- Keep the reminder engine's lead time in step (B7 / plan §1).
    INSERT INTO public.reminder_lead_time_settings (account_id, record_type, lead_days, created_by, updated_by)
    SELECT v_account, t, p_lead_days, v_me, v_me FROM unnest(ARRAY['benefit_measurement_due', 'benefit_review_due']) t
    ON CONFLICT (account_id, record_type) DO UPDATE SET lead_days = EXCLUDED.lead_days, updated_by = EXCLUDED.updated_by, updated_at = NOW();
  END IF;
  RETURN public.bac_settings_get_impl('public');
END;
$$;

-- ── 9. Client functions (public = Platform, sim = Simulator) ─────────────────
CREATE OR REPLACE FUNCTION public.benefits_after_closure_handover_list(p_project TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_handover_list_impl('public', p_project); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_handover_list(p_project TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_handover_list_impl('sim', p_project); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_handover_save(p_project TEXT, p_rows JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_handover_save_impl('public', p_project, p_rows); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_handover_save(p_project TEXT, p_rows JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_handover_save_impl('sim', p_project, p_rows); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_my_list()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_my_list_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_my_list()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_my_list_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_list()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_list_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_list()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_list_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_get(p_benefit TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_get_impl('public', p_benefit); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_get(p_benefit TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_get_impl('sim', p_benefit); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_record(p_benefit TEXT, p_date DATE, p_value NUMERIC, p_quality TEXT, p_note TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_record_impl('public', p_benefit, p_date, p_value, p_quality, p_note); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_record(p_benefit TEXT, p_date DATE, p_value NUMERIC, p_quality TEXT, p_note TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_record_impl('sim', p_benefit, p_date, p_value, p_quality, p_note); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_reassign(p_benefit TEXT, p_owner UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_reassign_impl('public', p_benefit, p_owner); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_reassign(p_benefit TEXT, p_owner UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_reassign_impl('sim', p_benefit, p_owner); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_propose_end(p_benefit TEXT, p_status TEXT, p_note TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_propose_end_impl('public', p_benefit, p_status, p_note); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_propose_end(p_benefit TEXT, p_status TEXT, p_note TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_propose_end_impl('sim', p_benefit, p_status, p_note); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_decide_end(p_benefit TEXT, p_confirm BOOLEAN, p_comment TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_decide_end_impl('public', p_benefit, p_confirm, p_comment); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_decide_end(p_benefit TEXT, p_confirm BOOLEAN, p_comment TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_decide_end_impl('sim', p_benefit, p_confirm, p_comment); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_extend(p_benefit TEXT, p_review_by DATE, p_reason TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_extend_impl('public', p_benefit, p_review_by, p_reason); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_extend(p_benefit TEXT, p_review_by DATE, p_reason TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_extend_impl('sim', p_benefit, p_review_by, p_reason); $$;

CREATE OR REPLACE FUNCTION sim.benefits_after_closure_advance(p_project TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_advance_impl(p_project); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_settings_get()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_settings_get_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.benefits_after_closure_settings_get()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sim AS $$ SELECT public.bac_settings_get_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.benefits_after_closure_settings_set(p_review_by_months INT, p_lead_days INT, p_escalation_days INT, p_inherit BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.bac_settings_set_impl(p_review_by_months, p_lead_days, p_escalation_days, p_inherit); $$;

-- Grants: internal helpers for nobody; client functions for signed-in users.
DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.bac_module_on(text, uuid, uuid)', 'public.bac_settings(uuid)', 'public.bac_org_member_ids(uuid)',
    'public.bac_user_name(uuid)', 'public.bac_auth_name(uuid)', 'public.bac_require_project(text, text, boolean)',
    'public.bac_benefit_info(text, uuid)', 'public.bac_access(text, uuid)', 'public.bac_resolve_benefit(text, text)',
    'public.bac_require_benefit(text, text, text)', 'public.bac_log(text, uuid, uuid, uuid, text, jsonb)',
    'public.bac_transition_status(uuid)', 'public.bac_rows(text)', 'public.bac_handover_list_impl(text, text)',
    'public.bac_handover_save_impl(text, text, jsonb)', 'public.bac_my_list_impl(text)', 'public.bac_list_impl(text)',
    'public.bac_get_impl(text, text)', 'public.bac_record_impl(text, text, date, numeric, text, text)',
    'public.bac_reassign_impl(text, text, uuid)', 'public.bac_propose_end_impl(text, text, text, text)',
    'public.bac_decide_end_impl(text, text, boolean, text)', 'public.bac_extend_impl(text, text, date, text)',
    'public.bac_advance_impl(text)', 'public.bac_settings_get_impl(text)',
    'public.bac_settings_set_impl(integer, integer, integer, boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.benefits_after_closure_handover_list(text)', 'sim.benefits_after_closure_handover_list(text)',
    'public.benefits_after_closure_handover_save(text, jsonb)', 'sim.benefits_after_closure_handover_save(text, jsonb)',
    'public.benefits_after_closure_my_list()', 'sim.benefits_after_closure_my_list()',
    'public.benefits_after_closure_list()', 'sim.benefits_after_closure_list()',
    'public.benefits_after_closure_get(text)', 'sim.benefits_after_closure_get(text)',
    'public.benefits_after_closure_record(text, date, numeric, text, text)', 'sim.benefits_after_closure_record(text, date, numeric, text, text)',
    'public.benefits_after_closure_reassign(text, uuid)', 'sim.benefits_after_closure_reassign(text, uuid)',
    'public.benefits_after_closure_propose_end(text, text, text)', 'sim.benefits_after_closure_propose_end(text, text, text)',
    'public.benefits_after_closure_decide_end(text, boolean, text)', 'sim.benefits_after_closure_decide_end(text, boolean, text)',
    'public.benefits_after_closure_extend(text, date, text)', 'sim.benefits_after_closure_extend(text, date, text)',
    'sim.benefits_after_closure_advance(text)',
    'public.benefits_after_closure_settings_get()', 'sim.benefits_after_closure_settings_get()',
    'public.benefits_after_closure_settings_set(integer, integer, integer, boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- ── 10. Reminders through the existing engine (B4, B8) ───────────────────────
-- The engine's source: one row per benefit still being tracked, where the module is on for its organisation.
DROP VIEW IF EXISTS public.benefit_aftercare_due;
CREATE VIEW public.benefit_aftercare_due WITH (security_invoker = true) AS
  SELECT ac.benefit_id, ac.account_id, ac.project_id, b.benefit_owner_user_id AS owner_user_id,
         left(b.benefit_name || ' (' || p.project_name || ')', 200) AS title,
         ac.next_due_date,
         (ac.next_due_date + ((public.bac_settings(ac.account_id) ->> 'escalation_days')::INT))::DATE AS escalate_date,
         ac.review_by_date
    FROM public.benefit_aftercare ac
    JOIN public.benefits b ON b.id = ac.benefit_id AND NOT COALESCE(b.is_deleted, FALSE)
    JOIN public.projects p ON p.id = ac.project_id
   WHERE ac.state = 'tracking' AND public.bac_module_on('platform', NULL, ac.account_id);

DROP VIEW IF EXISTS sim.benefit_aftercare_due;
CREATE VIEW sim.benefit_aftercare_due WITH (security_invoker = true) AS
  SELECT ac.practice_benefit_id AS benefit_id, ac.practice_project_id AS project_id,
         COALESCE(b.owner_user_id, pp.user_id) AS owner_user_id,
         left(b.benefit_name || ' (' || pp.project_name || ')', 200) AS title,
         ac.next_due_date,
         (ac.next_due_date + ((public.bac_settings(NULL) ->> 'escalation_days')::INT))::DATE AS escalate_date,
         ac.review_by_date
    FROM sim.benefit_aftercare ac
    JOIN sim.practice_benefits b ON b.id = ac.practice_benefit_id AND NOT b.is_deleted
    JOIN sim.practice_projects pp ON pp.id = ac.practice_project_id
   WHERE ac.state = 'tracking' AND public.bac_module_on('simulator', pp.user_id, NULL);

REVOKE ALL ON public.benefit_aftercare_due FROM anon, authenticated;
REVOKE ALL ON sim.benefit_aftercare_due FROM anon, authenticated;
GRANT SELECT ON public.benefit_aftercare_due, sim.benefit_aftercare_due TO service_role;

INSERT INTO public.reminder_messages (message_key, before_title, before_body, overdue_title, overdue_body) VALUES
  ('benefit_measurement_due', 'Benefit measurement due {date}',
     'Please record the next measurement of the benefit “{title}” by {date}. Open My benefits to record it.',
     'Benefit measurement overdue', 'The measurement of the benefit “{title}” was due on {date}.'),
  ('benefit_measurement_today', 'Benefit measurement due today',
     'The next measurement of the benefit “{title}” is due today ({date}). Open My benefits to record it.',
     'Benefit measurement overdue', 'The measurement of the benefit “{title}” was due on {date}.'),
  ('benefit_measurement_overdue', 'Benefit measurement overdue',
     'The benefit “{title}” has not been measured since its measurement fell due. It now shows as Overdue on Benefits after closure.',
     'Benefit measurement overdue', 'The benefit “{title}” has not been measured since its measurement fell due.'),
  ('benefit_review_due', 'Benefit review due {date}',
     'Tracking of the benefit “{title}” reaches its review-by date on {date}. End tracking with a final status, or extend it with a reason.',
     'Benefit review overdue', 'Tracking of the benefit “{title}” passed its review-by date on {date}.')
ON CONFLICT (message_key) DO UPDATE SET before_title = EXCLUDED.before_title, before_body = EXCLUDED.before_body,
  overdue_title = EXCLUDED.overdue_title, overdue_body = EXCLUDED.overdue_body, updated_at = NOW();

INSERT INTO public.reminder_record_types (schema_name, record_type, label, description, table_name, id_column, date_column,
  due_offset_days, title_column, project_column, account_column, owner_columns, owner_id_kind, status_filter,
  recipient_rule, default_lead_days, overdue_window_days, message_key, planner_tables, sort_order) VALUES
  ('public', 'benefit_measurement_due', 'Benefit measurements (before)', 'Benefits after closure: reminds the benefit owner before the next measurement is due.',
   'benefit_aftercare_due', 'benefit_id', 'next_due_date', 0, 'title', 'project_id', 'account_id', ARRAY['owner_user_id'], 'user',
   'TRUE', 'owner', 7, 0, 'benefit_measurement_due', NULL, 300),
  ('public', 'benefit_measurement_due_today', 'Benefit measurements (on the day)', 'Benefits after closure: reminds the benefit owner on the day the measurement is due.',
   'benefit_aftercare_due', 'benefit_id', 'next_due_date', 0, 'title', 'project_id', 'account_id', ARRAY['owner_user_id'], 'user',
   'TRUE', 'owner', 0, 0, 'benefit_measurement_today', NULL, 301),
  ('public', 'benefit_measurement_overdue', 'Benefit measurements overdue (PMO)', 'Benefits after closure: tells the PMO when a measurement is still missing after the escalation days.',
   'benefit_aftercare_due', 'benefit_id', 'escalate_date', 0, 'title', 'project_id', 'account_id', ARRAY['owner_user_id'], 'user',
   'TRUE', 'org_admins', 0, 0, 'benefit_measurement_overdue', NULL, 302),
  ('public', 'benefit_review_due', 'Benefit review-by dates', 'Benefits after closure: asks the benefit owner to end or extend tracking at the review-by date.',
   'benefit_aftercare_due', 'benefit_id', 'review_by_date', 0, 'title', 'project_id', 'account_id', ARRAY['owner_user_id'], 'user',
   'TRUE', 'owner', 7, 0, 'benefit_review_due', NULL, 303),
  ('sim', 'benefit_measurement_due', 'Practice benefit measurements (before)', 'Practice benefits after closure: reminds the learner before the next measurement is due.',
   'benefit_aftercare_due', 'benefit_id', 'next_due_date', 0, 'title', 'project_id', NULL, ARRAY['owner_user_id'], 'auth',
   'TRUE', 'owner', 7, 0, 'benefit_measurement_due', ARRAY['sim.benefit_aftercare_due'], 300),
  ('sim', 'benefit_measurement_due_today', 'Practice benefit measurements (on the day)', 'Practice benefits after closure: reminds the learner on the due day.',
   'benefit_aftercare_due', 'benefit_id', 'next_due_date', 0, 'title', 'project_id', NULL, ARRAY['owner_user_id'], 'auth',
   'TRUE', 'owner', 0, 0, 'benefit_measurement_today', ARRAY['sim.benefit_aftercare_due'], 301),
  ('sim', 'benefit_measurement_overdue', 'Practice benefit measurements overdue', 'Practice benefits after closure: tells the learner (as practice PMO) when a measurement is still missing.',
   'benefit_aftercare_due', 'benefit_id', 'escalate_date', 0, 'title', 'project_id', NULL, ARRAY['owner_user_id'], 'auth',
   'TRUE', 'owner', 0, 0, 'benefit_measurement_overdue', ARRAY['sim.benefit_aftercare_due'], 302),
  ('sim', 'benefit_review_due', 'Practice benefit review-by dates', 'Practice benefits after closure: asks the learner to end or extend tracking.',
   'benefit_aftercare_due', 'benefit_id', 'review_by_date', 0, 'title', 'project_id', NULL, ARRAY['owner_user_id'], 'auth',
   'TRUE', 'owner', 7, 0, 'benefit_review_due', ARRAY['sim.benefit_aftercare_due'], 303)
ON CONFLICT (schema_name, record_type) DO UPDATE SET
  label = EXCLUDED.label, description = EXCLUDED.description, table_name = EXCLUDED.table_name, id_column = EXCLUDED.id_column,
  date_column = EXCLUDED.date_column, title_column = EXCLUDED.title_column, project_column = EXCLUDED.project_column,
  account_column = EXCLUDED.account_column, owner_columns = EXCLUDED.owner_columns, owner_id_kind = EXCLUDED.owner_id_kind,
  status_filter = EXCLUDED.status_filter, recipient_rule = EXCLUDED.recipient_rule, default_lead_days = EXCLUDED.default_lead_days,
  overdue_window_days = EXCLUDED.overdue_window_days, message_key = EXCLUDED.message_key, planner_tables = EXCLUDED.planner_tables,
  sort_order = EXCLUDED.sort_order, is_active = TRUE, updated_at = NOW();
