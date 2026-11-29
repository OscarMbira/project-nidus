-- =====================================================================================
-- v1619 — Project Product Description: the project's managers may create and edit it
--         (v1360 finding F17)
-- =====================================================================================
-- Run after v1618 (uses auth_user_can_manage_project_members and
-- auth_user_is_pmo_admin_of_project from v1616 / v1618).
--
-- Problem: v178 allowed only user_projects owner / admin and PMO Admins to create or edit
-- project_product_descriptions, and only user_projects members to read it and its child tables.
-- The Project Manager (projects.project_manager_user_id / project_memberships) was refused
-- (HTTP 403 on Acceptance). The PMO Admin rules also covered every organisation's projects.
--
-- Owner decision 2026-11-30 (recommended fix):
--   - the Acceptance page no longer creates the record when opened (code change, same release);
--   - read: anyone on the project (named Project Manager, accepted membership, user_projects,
--     project user_roles) or a PMO / org / system admin of the project's own organisation;
--   - create: the project's managers — organisation owner, project owner / creator / Project
--     Manager, a member in a managing project role, user_projects owner / admin, or an admin
--     of the project's own organisation (same rule as adding project members, v1618);
--   - edit: those managers while the description is draft / under review; an admin of the
--     project's own organisation at any status (as v178, now limited to their organisation);
--   - child tables (composition, derivations, acceptance criteria, quality expectations, skills,
--     acceptance responsibilities, revision history, approvals, distribution) keep v178's rule
--     "anyone who can read the description", now with the wider project membership above and
--     no cross-organisation admin access. Their policies call check_ppd_access(), which is
--     replaced here; the policies themselves are unchanged.
--
-- Safe to re-run.
-- =====================================================================================

-- Anyone on the project, or an admin of its own organisation.
CREATE OR REPLACE FUNCTION public.auth_user_is_project_member(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (
    SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()
  )
  SELECT
    p_project_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.projects p JOIN me ON TRUE
        WHERE p.id = p_project_id
          AND COALESCE(p.is_deleted, FALSE) = FALSE
          AND (p.project_manager_user_id = me.id OR p.owner_user_id = me.id OR p.created_by = me.id)
      )
      OR EXISTS (
        SELECT 1 FROM public.projects p
        JOIN public.accounts a ON a.id = p.account_id
        JOIN me ON me.id = a.owner_user_id
        WHERE p.id = p_project_id AND COALESCE(a.is_deleted, FALSE) = FALSE
      )
      OR EXISTS (
        SELECT 1 FROM public.project_memberships pm JOIN me ON me.id = pm.user_id
        WHERE pm.project_id = p_project_id
          AND COALESCE(pm.is_active, TRUE) = TRUE
          AND pm.invitation_status = 'accepted'
      )
      OR EXISTS (
        SELECT 1 FROM public.user_projects up JOIN me ON me.id = up.user_id
        WHERE up.project_id = p_project_id
          AND COALESCE(up.is_deleted, FALSE) = FALSE
          AND COALESCE(up.is_active, TRUE) = TRUE
      )
      OR EXISTS (
        SELECT 1 FROM public.user_roles ur JOIN me ON me.id = ur.user_id
        WHERE ur.project_id = p_project_id
          AND ur.is_active = TRUE
          AND COALESCE(ur.is_deleted, FALSE) = FALSE
      )
      OR public.auth_user_is_pmo_admin_of_project(p_project_id)
    );
$$;

REVOKE ALL ON FUNCTION public.auth_user_is_project_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_is_project_member(UUID) TO authenticated;

COMMENT ON FUNCTION public.auth_user_is_project_member(UUID) IS
  'v1619: true for anyone on the project (named PM / owner / creator, organisation owner, accepted membership, user_projects, project user_roles) or a PMO / org admin of its own organisation. Evaluated without RLS.';

-- The project's managers (same rule as adding project members, v1618).
CREATE OR REPLACE FUNCTION public.auth_user_can_manage_project(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT p_project_id IS NOT NULL
    AND public.auth_user_can_manage_project_members(p_project_id, NULL);
$$;

REVOKE ALL ON FUNCTION public.auth_user_can_manage_project(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_can_manage_project(UUID) TO authenticated;

COMMENT ON FUNCTION public.auth_user_can_manage_project(UUID) IS
  'v1619: true for the project''s managers — organisation owner, project owner / creator / PM, managing project role, user_projects owner / admin, admin of the project''s own organisation (rules of auth_user_can_manage_project_members, v1618).';

-- project_product_descriptions policies (replace v178).
DROP POLICY IF EXISTS policy_ppd_select ON public.project_product_descriptions;
DROP POLICY IF EXISTS policy_ppd_insert ON public.project_product_descriptions;
DROP POLICY IF EXISTS policy_ppd_update ON public.project_product_descriptions;
DROP POLICY IF EXISTS policy_ppd_pmo_admin ON public.project_product_descriptions;
DROP POLICY IF EXISTS policy_ppd_select_v1619 ON public.project_product_descriptions;
DROP POLICY IF EXISTS policy_ppd_insert_v1619 ON public.project_product_descriptions;
DROP POLICY IF EXISTS policy_ppd_update_v1619 ON public.project_product_descriptions;
DROP POLICY IF EXISTS policy_ppd_pmo_admin_v1619 ON public.project_product_descriptions;

CREATE POLICY policy_ppd_select_v1619 ON public.project_product_descriptions
  FOR SELECT TO authenticated
  USING (is_deleted = FALSE AND public.auth_user_is_project_member(project_id));

CREATE POLICY policy_ppd_insert_v1619 ON public.project_product_descriptions
  FOR INSERT TO authenticated
  WITH CHECK (public.auth_user_can_manage_project(project_id));

CREATE POLICY policy_ppd_update_v1619 ON public.project_product_descriptions
  FOR UPDATE TO authenticated
  USING (
    is_deleted = FALSE
    AND status IN ('draft', 'under_review')
    AND public.auth_user_can_manage_project(project_id)
  )
  WITH CHECK (public.auth_user_can_manage_project(project_id));

-- Admins of the project's own organisation: any status, all actions (v178 had every organisation).
CREATE POLICY policy_ppd_pmo_admin_v1619 ON public.project_product_descriptions
  FOR ALL TO authenticated
  USING (public.auth_user_is_pmo_admin_of_project(project_id))
  WITH CHECK (public.auth_user_is_pmo_admin_of_project(project_id));

-- Child tables: same policies, new access rule.
CREATE OR REPLACE FUNCTION public.check_ppd_access(p_ppd_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.project_product_descriptions ppd
    WHERE ppd.id = p_ppd_id
      AND ppd.is_deleted = FALSE
      AND public.auth_user_is_project_member(ppd.project_id)
  );
$$;

REVOKE ALL ON FUNCTION public.check_ppd_access(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_ppd_access(UUID) TO authenticated;

COMMENT ON FUNCTION public.check_ppd_access(UUID) IS
  'v1619: true when the signed-in user is on the description''s project (auth_user_is_project_member). Used by the ppd_* child table policies (v178).';

-- Check (read-only): the four v1619 policies on project_product_descriptions and helper presence.
SELECT policyname, cmd,
  (SELECT count(*) FROM pg_proc WHERE proname IN ('auth_user_is_project_member', 'auth_user_can_manage_project')) AS helpers_present
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'project_product_descriptions'
ORDER BY cmd, policyname;
