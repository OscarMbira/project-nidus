-- =============================================================================
-- v1720 — v1370 Approvals and updates on the move (module 5) — quick updates from the phone (M8, M9)
--
--   mobile_approvals_my_projects()                     projects I can update (for the quick-update page)
--   project_status_update_create(project, rag, note)   a RAG + short note on a project I am on
--   project_status_update_list(project)                history, newest first (also the highlight report start)
--   project_status_update_delete(id)                   my own update (or a PMO admin of the organisation)
--   mobile_approvals_quick_draft(project, kind, title, description)
--                                                      a quick issue or risk: Platform → the existing hold queue
--                                                      (public.draft_queue, rule 37), finished on the full form;
--                                                      Simulator → straight onto the practice register
-- Each exists in public (platformDb) and sim (simDb) and calls one public.ma_*_impl(p_schema, …).
-- Tables are in v1717 (display IDs through the Admin rule, Admin v288).
-- Idempotent. Run after v1719.
-- =============================================================================

-- ── 1. Access ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ma_can_use_project(p_schema TEXT, p_project UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT p_project IS NOT NULL AND auth.uid() IS NOT NULL
     AND CASE WHEN p_schema = 'sim' THEN p_project IN (SELECT sim.auth_user_visible_practice_project_ids())
              ELSE p_project IN (SELECT public.auth_user_accessible_project_ids()) END
     AND COALESCE(public.ma_module_on_for(p_schema, public.ma_project_account(p_schema, p_project), auth.uid()), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.ma_my_projects_impl(p_schema TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501'; END IF;
  IF p_schema = 'sim' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', pp.id, 'code', public.ma_project_code('sim', pp.id), 'name', pp.project_name)
                       ORDER BY lower(pp.project_name), pp.created_at)
        FROM sim.practice_projects pp
       WHERE pp.id IN (SELECT sim.auth_user_visible_practice_project_ids())
         AND NOT COALESCE((to_jsonb(pp) ->> 'is_deleted')::BOOLEAN, FALSE)
         AND public.ma_module_on_for('sim', public.ma_project_account('sim', pp.id), auth.uid())), '[]'::jsonb);
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', p.id, 'code', public.ma_project_code('public', p.id), 'name', p.project_name)
                     ORDER BY lower(p.project_name), p.created_at)
      FROM public.projects p
     WHERE p.id IN (SELECT public.auth_user_accessible_project_ids())
       AND NOT COALESCE(p.is_deleted, FALSE)
       AND public.ma_module_on_for('public', p.account_id, auth.uid())), '[]'::jsonb);
END;
$$;

-- ── 2. Status updates (M9) ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ma_status_create_impl(p_schema TEXT, p_project UUID, p_rag TEXT, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_rag  TEXT := lower(btrim(COALESCE(p_rag, '')));
  v_note TEXT := btrim(COALESCE(p_note, ''));
  v_id   UUID := gen_random_uuid();
  v_ref  TEXT;
BEGIN
  IF NOT public.ma_can_use_project(p_schema, p_project) THEN
    RAISE EXCEPTION 'You cannot update this project.' USING ERRCODE = '42501';
  END IF;
  IF v_rag NOT IN ('green', 'amber', 'red') THEN
    RAISE EXCEPTION 'Choose Green, Amber or Red.' USING ERRCODE = '22023';
  END IF;
  IF v_note = '' THEN RAISE EXCEPTION 'Write a short note.' USING ERRCODE = '22023'; END IF;
  IF char_length(v_note) > 1000 THEN RAISE EXCEPTION 'The note can be at most 1000 characters.' USING ERRCODE = '22023'; END IF;

  IF p_schema = 'sim' THEN
    INSERT INTO sim.practice_project_status_updates (id, status_reference, practice_project_id, rag, note, created_by)
    VALUES (v_id, '', p_project, v_rag, v_note, auth.uid());
    v_ref := (SELECT s.status_reference FROM sim.practice_project_status_updates s WHERE s.id = v_id);
  ELSE
    INSERT INTO public.project_status_updates (id, status_reference, project_id, rag, note, created_by)
    VALUES (v_id, '', p_project, v_rag, v_note, public.ma_me());
    v_ref := (SELECT s.status_reference FROM public.project_status_updates s WHERE s.id = v_id);
  END IF;
  RETURN jsonb_build_object('id', v_id, 'status_reference', COALESCE(NULLIF(v_ref, ''), v_id::TEXT), 'rag', v_rag);
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_status_list_impl(p_schema TEXT, p_project UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_admin BOOLEAN;
BEGIN
  IF NOT public.ma_can_use_project(p_schema, p_project) THEN
    RAISE EXCEPTION 'You cannot see this project.' USING ERRCODE = '42501';
  END IF;
  v_admin := public.ma_project_account(p_schema, p_project) IN (SELECT public.auth_user_pmo_admin_account_ids());
  IF p_schema = 'sim' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', s.id, 'status_reference', COALESCE(NULLIF(s.status_reference, ''), s.id::TEXT), 'rag', s.rag,
               'note', s.note, 'created_at', s.created_at, 'created_by_name', public.bac_user_name(public.ma_user(s.created_by)),
               'can_delete', s.created_by = auth.uid())
             ORDER BY s.created_at DESC)
        FROM sim.practice_project_status_updates s
       WHERE s.practice_project_id = p_project AND NOT s.is_deleted), '[]'::jsonb);
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', s.id, 'status_reference', COALESCE(NULLIF(s.status_reference, ''), s.id::TEXT), 'rag', s.rag,
             'note', s.note, 'created_at', s.created_at, 'created_by_name', public.bac_user_name(s.created_by),
             'can_delete', s.created_by = public.ma_me() OR v_admin)
           ORDER BY s.created_at DESC)
      FROM public.project_status_updates s
     WHERE s.project_id = p_project AND NOT s.is_deleted), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.ma_status_delete_impl(p_schema TEXT, p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_project UUID;
  v_by      UUID;
  v_ref     TEXT;
BEGIN
  IF p_schema = 'sim' THEN
    v_project := (SELECT s.practice_project_id FROM sim.practice_project_status_updates s WHERE s.id = p_id AND NOT s.is_deleted);
    v_by := (SELECT s.created_by FROM sim.practice_project_status_updates s WHERE s.id = p_id);
  ELSE
    v_project := (SELECT s.project_id FROM public.project_status_updates s WHERE s.id = p_id AND NOT s.is_deleted);
    v_by := (SELECT s.created_by FROM public.project_status_updates s WHERE s.id = p_id);
  END IF;
  IF v_project IS NULL OR NOT public.ma_can_use_project(p_schema, v_project) THEN
    RAISE EXCEPTION 'Status update not found.' USING ERRCODE = 'P0002';
  END IF;
  IF p_schema = 'sim' THEN
    IF v_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the person who wrote it can delete it.' USING ERRCODE = '42501'; END IF;
    UPDATE sim.practice_project_status_updates SET is_deleted = TRUE, deleted_at = NOW(), deleted_by = auth.uid(), updated_at = NOW()
     WHERE id = p_id;
    v_ref := (SELECT s.status_reference FROM sim.practice_project_status_updates s WHERE s.id = p_id);
  ELSE
    IF v_by IS DISTINCT FROM public.ma_me()
       AND NOT (public.ma_project_account('public', v_project) IN (SELECT public.auth_user_pmo_admin_account_ids())) THEN
      RAISE EXCEPTION 'Only the person who wrote it or a PMO admin can delete it.' USING ERRCODE = '42501';
    END IF;
    UPDATE public.project_status_updates SET is_deleted = TRUE, deleted_at = NOW(), deleted_by = public.ma_me(), updated_at = NOW()
     WHERE id = p_id;
    v_ref := (SELECT s.status_reference FROM public.project_status_updates s WHERE s.id = p_id);
  END IF;
  RETURN jsonb_build_object('id', p_id, 'status_reference', COALESCE(NULLIF(v_ref, ''), p_id::TEXT));
END;
$$;

-- ── 3. Quick issue / risk (M8) ──────────────────────────────────────────────
-- Platform: saved on the existing hold queue (public.draft_queue, rule 37) and finished on the full form from
-- Risks / Issues on hold. Simulator: practice risks and issues have no hold queue, so the quick one is saved straight
-- onto the practice register with the essential fields and finished there (plan §7).
CREATE OR REPLACE FUNCTION public.ma_quick_draft_impl(p_schema TEXT, p_project UUID, p_kind TEXT, p_title TEXT, p_description TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_kind   TEXT := lower(btrim(COALESCE(p_kind, '')));
  v_title  TEXT := btrim(COALESCE(p_title, ''));
  v_desc   TEXT := btrim(COALESCE(p_description, ''));
  v_days   INTEGER;
  v_data   JSONB;
  v_id     UUID := gen_random_uuid();
BEGIN
  IF NOT public.ma_can_use_project(p_schema, p_project) THEN
    RAISE EXCEPTION 'You cannot update this project.' USING ERRCODE = '42501';
  END IF;
  IF v_kind NOT IN ('issue', 'risk') THEN RAISE EXCEPTION 'Choose Issue or Risk.' USING ERRCODE = '22023'; END IF;
  IF v_title = '' THEN RAISE EXCEPTION 'Give it a short title.' USING ERRCODE = '22023'; END IF;
  IF char_length(v_title) > 200 THEN RAISE EXCEPTION 'The title can be at most 200 characters.' USING ERRCODE = '22023'; END IF;
  IF char_length(v_desc) > 2000 THEN RAISE EXCEPTION 'The description can be at most 2000 characters.' USING ERRCODE = '22023'; END IF;

  IF p_schema = 'sim' THEN
    IF v_kind = 'risk' THEN
      INSERT INTO sim.practice_risks (id, practice_project_id, user_id, risk_title, risk_description, is_ai_generated,
                                      impact_distribution, identified_by_user_id, identified_date, created_by, updated_by)
      VALUES (v_id, p_project, auth.uid(), v_title, COALESCE(NULLIF(v_desc, ''), v_title), FALSE, 'triangular',
              auth.uid(), CURRENT_DATE, auth.uid(), auth.uid());
    ELSE
      INSERT INTO sim.practice_issues (id, practice_project_id, user_id, issue_title, issue_description, is_ai_generated,
                                       reported_by_user_id, created_by, updated_by)
      VALUES (v_id, p_project, auth.uid(), v_title, COALESCE(NULLIF(v_desc, ''), v_title), FALSE,
              auth.uid(), auth.uid(), auth.uid());
    END IF;
    RETURN jsonb_build_object('id', v_id, 'kind', v_kind, 'title', v_title, 'saved_on', 'register',
                              'route', '/simulator/practice-' || v_kind || 's');
  END IF;

  IF (SELECT COUNT(*) FROM public.draft_queue d
       WHERE d.user_id = auth.uid() AND d.hold_status = 'active' AND NOT COALESCE(d.is_deleted, FALSE)) >= 15 THEN
    RAISE EXCEPTION 'You already have 15 records on hold. Finish or delete one first.' USING ERRCODE = '23514';
  END IF;
  v_days := CASE v_kind WHEN 'issue' THEN 7 ELSE 14 END;
  v_data := CASE v_kind
    WHEN 'issue' THEN jsonb_build_object('issue_title', v_title, 'issue_description', v_desc)
    ELSE jsonb_build_object('risk_title', v_title, 'risk_description', v_desc) END
    || jsonb_build_object('project_id', p_project);
  INSERT INTO public.draft_queue (id, user_id, organisation_id, project_id, entity_type, entity_title, form_data, form_mode,
                                  form_route, hold_reason, hold_status, expiry_days, expires_at, completion_percentage,
                                  required_fields_total, required_fields_completed, created_by)
  VALUES (v_id, auth.uid(), public.ma_project_account('public', p_project), p_project,
          v_kind, left(v_title, 255), v_data, 'create', '/platform/' || v_kind || 's/create', 'Quick capture from the phone',
          'active', v_days, NOW() + make_interval(days => v_days), 33, 3, 1, auth.uid());
  RETURN jsonb_build_object('id', v_id, 'kind', v_kind, 'title', v_title, 'saved_on', 'hold',
                            'route', '/platform/' || v_kind || 's/on-hold');
END;
$$;

-- ── 4. Client functions (both schemas) ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.mobile_approvals_my_projects() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_my_projects_impl('public'); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_my_projects() RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_my_projects_impl('sim'); $$;

CREATE OR REPLACE FUNCTION public.project_status_update_create(p_project UUID, p_rag TEXT, p_note TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_status_create_impl('public', p_project, p_rag, p_note); $$;
CREATE OR REPLACE FUNCTION sim.project_status_update_create(p_project UUID, p_rag TEXT, p_note TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_status_create_impl('sim', p_project, p_rag, p_note); $$;

CREATE OR REPLACE FUNCTION public.project_status_update_list(p_project UUID) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_status_list_impl('public', p_project); $$;
CREATE OR REPLACE FUNCTION sim.project_status_update_list(p_project UUID) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_status_list_impl('sim', p_project); $$;

CREATE OR REPLACE FUNCTION public.project_status_update_delete(p_id UUID) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_status_delete_impl('public', p_id); $$;
CREATE OR REPLACE FUNCTION sim.project_status_update_delete(p_id UUID) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_status_delete_impl('sim', p_id); $$;

CREATE OR REPLACE FUNCTION public.mobile_approvals_quick_draft(p_project UUID, p_kind TEXT, p_title TEXT, p_description TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_quick_draft_impl('public', p_project, p_kind, p_title, p_description); $$;
CREATE OR REPLACE FUNCTION sim.mobile_approvals_quick_draft(p_project UUID, p_kind TEXT, p_title TEXT, p_description TEXT) RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.ma_quick_draft_impl('sim', p_project, p_kind, p_title, p_description); $$;

-- ── 5. Grants ────────────────────────────────────────────────────────────────
DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.ma_can_use_project(TEXT, UUID)', 'public.ma_my_projects_impl(TEXT)',
    'public.ma_status_create_impl(TEXT, UUID, TEXT, TEXT)', 'public.ma_status_list_impl(TEXT, UUID)',
    'public.ma_status_delete_impl(TEXT, UUID)', 'public.ma_quick_draft_impl(TEXT, UUID, TEXT, TEXT, TEXT)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.mobile_approvals_my_projects()', 'sim.mobile_approvals_my_projects()',
    'public.project_status_update_create(UUID, TEXT, TEXT)', 'sim.project_status_update_create(UUID, TEXT, TEXT)',
    'public.project_status_update_list(UUID)', 'sim.project_status_update_list(UUID)',
    'public.project_status_update_delete(UUID)', 'sim.project_status_update_delete(UUID)',
    'public.mobile_approvals_quick_draft(UUID, TEXT, TEXT, TEXT)', 'sim.mobile_approvals_quick_draft(UUID, TEXT, TEXT, TEXT)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

DO $$ BEGIN RAISE NOTICE 'v1720_project_status_updates.sql completed'; END $$;
