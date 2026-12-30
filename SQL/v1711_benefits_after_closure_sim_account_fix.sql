-- ============================================================================
-- v1711 — v1368 Benefits after closure: Simulator module check uses the learner's organisation
-- ----------------------------------------------------------------------------
-- Found by v1710 T15: three Simulator checks of "is the module on" passed no organisation:
--   My benefits (bac_my_list_impl 'sim'), the PMO list (bac_list_impl 'sim') and the
--   Simulator reminder view (sim.benefit_aftercare_due).
-- So an organisation's early-access override (module_access_overrides) was ignored there and
-- only the plan settings counted. The project and benefit functions already use the learner's
-- organisation (bj_project_account('sim', …) = the learner's account). These three now do the same.
-- Run after v1706. Safe to run again (CREATE OR REPLACE). Then re-run v1710.
-- ============================================================================

-- The signed-in learner's organisation (same rule as bj_project_account for a practice project).
CREATE OR REPLACE FUNCTION public.bac_learner_account(p_auth UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT public.bj_user_account(public.bj_user_from_auth(p_auth));
$$;
REVOKE ALL ON FUNCTION public.bac_learner_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bac_learner_account(UUID) TO service_role;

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
    IF NOT public.bac_module_on('simulator', auth.uid(), public.bac_learner_account(auth.uid())) THEN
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
    IF NOT public.bac_module_on('simulator', auth.uid(), public.bac_learner_account(auth.uid())) THEN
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

-- Same columns as v1706; only the module check changes (reminders follow the learner's organisation).
CREATE OR REPLACE VIEW sim.benefit_aftercare_due WITH (security_invoker = true) AS
  SELECT ac.practice_benefit_id AS benefit_id, ac.practice_project_id AS project_id,
         COALESCE(b.owner_user_id, pp.user_id) AS owner_user_id,
         left(b.benefit_name || ' (' || pp.project_name || ')', 200) AS title,
         ac.next_due_date,
         (ac.next_due_date + ((public.bac_settings(NULL) ->> 'escalation_days')::INT))::DATE AS escalate_date,
         ac.review_by_date
    FROM sim.benefit_aftercare ac
    JOIN sim.practice_benefits b ON b.id = ac.practice_benefit_id AND NOT b.is_deleted
    JOIN sim.practice_projects pp ON pp.id = ac.practice_project_id
   WHERE ac.state = 'tracking' AND public.bac_module_on('simulator', pp.user_id, public.bac_learner_account(pp.user_id));

REVOKE ALL ON sim.benefit_aftercare_due FROM anon, authenticated;
GRANT SELECT ON sim.benefit_aftercare_due TO service_role;

DO $$ BEGIN RAISE NOTICE 'v1711_benefits_after_closure_sim_account_fix.sql completed'; END $$;
