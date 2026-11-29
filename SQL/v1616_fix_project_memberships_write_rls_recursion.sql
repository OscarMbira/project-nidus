-- =====================================================================================
-- v1616 — Fix "infinite recursion detected in policy for relation project_memberships"
--         on INSERT / UPDATE (v1360 finding F11)
-- =====================================================================================
-- Problem: the Account Owner could not add a member to a project. Add Team Member
-- (projectMembershipService) and Assign Project Manager (managerAssignmentService) both
-- failed with HTTP 500 "infinite recursion detected in policy for relation
-- project_memberships". The INSERT / UPDATE policies from v108 and v179 read projects,
-- accounts, users, user_projects and user_roles as the signed-in user, so those tables'
-- own RLS policies ran inside them, and the projects policies read project_memberships
-- again.
--
-- Fix: one SECURITY DEFINER helper with row_security = off (the v1016 pattern,
-- auth_user_can_access_project), and one INSERT and one UPDATE policy that call it.
--
-- Who may add or update a membership is UNCHANGED. It is still the union of the v108 and
-- v179 rules:
--   - the organisation's owner
--   - the project's owner, creator or project manager (projects columns)
--   - a project member with role project_manager / programme_manager / project_sponsor /
--     project_board_member (v108 is_project_manager)
--   - user_projects access_level owner / admin
--   - a user with role pmo_admin / System Admin (v179)
--   - the person themself, for their own membership row (v108: accepting an invitation)
-- The SELECT policies and policy_project_memberships_pmo_admin_all (v556) are not changed.
-- The two broad rules (own row; PMO Admin of any organisation) are kept here on purpose
-- and are raised with the owner separately.
--
-- Safe to re-run.
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.auth_user_can_manage_project_members(
  p_project_id UUID,
  p_member_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (
    SELECT u.id
    FROM public.users u
    WHERE u.auth_user_id = auth.uid()
  )
  SELECT
    auth.uid() IS NOT NULL
    AND (
      -- own membership row (v108)
      EXISTS (SELECT 1 FROM me WHERE me.id = p_member_user_id)
      -- organisation owner; project owner, creator or project manager (v108, v179)
      OR EXISTS (
        SELECT 1
        FROM public.projects p
        JOIN public.accounts a ON a.id = p.account_id
        JOIN me ON TRUE
        WHERE p.id = p_project_id
          AND p.is_deleted = FALSE
          AND (
            (a.owner_user_id = me.id AND a.is_deleted = FALSE)
            OR p.owner_user_id = me.id
            OR p.created_by = me.id
            OR p.project_manager_user_id = me.id
          )
      )
      -- project member in a managing project role (v108 is_project_manager)
      OR EXISTS (
        SELECT 1
        FROM public.project_memberships pm
        JOIN me ON me.id = pm.user_id
        JOIN public.project_roles pr ON pr.id = pm.project_role_id
        WHERE pm.project_id = p_project_id
          AND pm.is_active = TRUE
          AND pr.is_active = TRUE
          AND pr.role_name IN ('project_manager', 'programme_manager', 'project_sponsor', 'project_board_member')
      )
      -- user_projects owner / admin (v179)
      OR EXISTS (
        SELECT 1
        FROM public.user_projects up
        JOIN me ON me.id = up.user_id
        WHERE up.project_id = p_project_id
          AND up.access_level IN ('owner', 'admin')
          AND up.is_deleted = FALSE
      )
      -- pmo_admin / System Admin role (v179)
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN me ON me.id = ur.user_id
        JOIN public.roles r ON r.id = ur.role_id
        WHERE r.role_name IN ('pmo_admin', 'System Admin')
          AND ur.is_active = TRUE
          AND ur.is_deleted = FALSE
      )
    );
$$;

REVOKE ALL ON FUNCTION public.auth_user_can_manage_project_members(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_can_manage_project_members(UUID, UUID) TO authenticated;

COMMENT ON FUNCTION public.auth_user_can_manage_project_members(UUID, UUID) IS
  'v1616: true when the signed-in user may add or update the project_memberships row for (project, member). Same rules as the v108 / v179 policies it replaces, evaluated without RLS so the policies no longer recurse.';

-- Replace the four write policies (v108 + v179) with one INSERT and one UPDATE policy.
DROP POLICY IF EXISTS policy_project_memberships_insert ON public.project_memberships;
DROP POLICY IF EXISTS policy_project_memberships_update ON public.project_memberships;
DROP POLICY IF EXISTS policy_project_memberships_project_manager_insert ON public.project_memberships;
DROP POLICY IF EXISTS policy_project_memberships_project_manager_update ON public.project_memberships;
DROP POLICY IF EXISTS policy_project_memberships_insert_v1616 ON public.project_memberships;
DROP POLICY IF EXISTS policy_project_memberships_update_v1616 ON public.project_memberships;

CREATE POLICY policy_project_memberships_insert_v1616 ON public.project_memberships
  FOR INSERT
  TO authenticated
  WITH CHECK (public.auth_user_can_manage_project_members(project_memberships.project_id, project_memberships.user_id));

CREATE POLICY policy_project_memberships_update_v1616 ON public.project_memberships
  FOR UPDATE
  TO authenticated
  USING (public.auth_user_can_manage_project_members(project_memberships.project_id, project_memberships.user_id))
  WITH CHECK (public.auth_user_can_manage_project_members(project_memberships.project_id, project_memberships.user_id));

COMMENT ON POLICY policy_project_memberships_insert_v1616 ON public.project_memberships IS
  'v1616: replaces v108 policy_project_memberships_insert and v179 policy_project_memberships_project_manager_insert (they recursed). Rules in auth_user_can_manage_project_members().';
COMMENT ON POLICY policy_project_memberships_update_v1616 ON public.project_memberships IS
  'v1616: replaces v108 policy_project_memberships_update and v179 policy_project_memberships_project_manager_update (they recursed). Rules in auth_user_can_manage_project_members().';
