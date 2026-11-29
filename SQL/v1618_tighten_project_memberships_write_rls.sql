-- =====================================================================================
-- v1618 — Tighten who may write project_memberships (v1360 finding F11, follow-up)
-- =====================================================================================
-- Run after v1616. Owner decision 2026-11-30: close the two broad rules kept in v1616.
--
-- 1. "Own row" rule (v108, kept in v1616) and policy_project_memberships_self_update (v106).
--    Any signed-in user could add themself to ANY project with ANY role, and any member could
--    change their own role (for example Team Member → Project Manager).
--    Now: nobody writes their own membership row unless one of the managing rules below already
--    allows it. Nothing in the app needs the self rule:
--      - accepting an invitation goes through accept_project_invitation() (SECURITY DEFINER);
--      - declining writes project_invitations, not project_memberships;
--      - a project creator adding themself as Project Manager is allowed by the creator rule.
--
-- 2. PMO Admin of ANY organisation (v179, kept in v1616) and policy_project_memberships_pmo_admin_all
--    (v556, FOR ALL with is_user_pmo_admin(), no organisation check).
--    Now: a PMO / organisation / system admin role counts only for projects of an organisation
--    the person belongs to — owner, accepted organisation invitation, or an active project role
--    or membership in that organisation (the same membership get_user_accounts() uses).
--    Checked before writing this file: all 6 active admin-role users belong to an organisation
--    this way, so no current admin loses access to their own organisation's projects.
--
-- Still allowed to add / update a membership (unchanged from v1616 otherwise):
--   - the organisation's owner
--   - the project's owner, creator or project manager
--   - a member of the project in role project_manager / programme_manager / project_sponsor /
--     project_board_member
--   - user_projects access_level owner / admin
--   - a PMO / org / system / super admin of the project's own organisation
-- SELECT policies are not changed. Simulator is not affected (it uses
-- sim.practice_project_memberships).
--
-- Safe to re-run.
-- =====================================================================================

-- Admin role of the project's own organisation.
CREATE OR REPLACE FUNCTION public.auth_user_is_pmo_admin_of_project(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (
    SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()
  ),
  proj AS (
    SELECT p.account_id
    FROM public.projects p
    WHERE p.id = p_project_id
      AND COALESCE(p.is_deleted, FALSE) = FALSE
  )
  SELECT
    auth.uid() IS NOT NULL
    AND public.is_user_pmo_admin(auth.uid())
    AND EXISTS (SELECT 1 FROM proj WHERE proj.account_id IS NOT NULL)
    AND (
      -- organisation owner
      EXISTS (
        SELECT 1 FROM public.accounts a JOIN proj ON proj.account_id = a.id JOIN me ON me.id = a.owner_user_id
        WHERE COALESCE(a.is_deleted, FALSE) = FALSE
      )
      -- accepted organisation invitation
      OR EXISTS (
        SELECT 1 FROM public.organisation_invitations oi JOIN proj ON proj.account_id = oi.organisation_id JOIN me ON TRUE
        WHERE oi.invitation_status = 'accepted'
          AND COALESCE(oi.is_deleted, FALSE) = FALSE
          AND (oi.accepted_by_user_id = me.id OR oi.invited_user_id = me.id)
      )
      -- an active project role in the same organisation
      OR EXISTS (
        SELECT 1 FROM public.user_roles ur
        JOIN public.projects p2 ON p2.id = ur.project_id
        JOIN proj ON proj.account_id = p2.account_id
        JOIN me ON me.id = ur.user_id
        WHERE ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
          AND COALESCE(p2.is_deleted, FALSE) = FALSE
      )
      -- an active project membership in the same organisation
      OR EXISTS (
        SELECT 1 FROM public.project_memberships pm
        JOIN public.projects p3 ON p3.id = pm.project_id
        JOIN proj ON proj.account_id = p3.account_id
        JOIN me ON me.id = pm.user_id
        WHERE pm.is_active = TRUE AND COALESCE(p3.is_deleted, FALSE) = FALSE
      )
    );
$$;

REVOKE ALL ON FUNCTION public.auth_user_is_pmo_admin_of_project(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_is_pmo_admin_of_project(UUID) TO authenticated;

COMMENT ON FUNCTION public.auth_user_is_pmo_admin_of_project(UUID) IS
  'v1618: true when the signed-in user has a PMO / org / system / super admin role (is_user_pmo_admin) AND belongs to the organisation that owns the project. Evaluated without RLS.';

-- Same signature as v1616 (the policies call it); the own-row and any-organisation admin rules are removed.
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
    SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()
  )
  SELECT
    auth.uid() IS NOT NULL
    AND (
      -- organisation owner; project owner, creator or project manager
      EXISTS (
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
      -- project member in a managing project role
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
      -- user_projects owner / admin
      OR EXISTS (
        SELECT 1
        FROM public.user_projects up
        JOIN me ON me.id = up.user_id
        WHERE up.project_id = p_project_id
          AND up.access_level IN ('owner', 'admin')
          AND up.is_deleted = FALSE
      )
      -- admin role, own organisation only
      OR public.auth_user_is_pmo_admin_of_project(p_project_id)
    );
$$;

COMMENT ON FUNCTION public.auth_user_can_manage_project_members(UUID, UUID) IS
  'v1618: true when the signed-in user may add or update the project_memberships row of a project. No own-row rule; admin roles count only in their own organisation. p_member_user_id is kept for the policy signature.';

-- v106 self update: removed (a member could change their own role).
DROP POLICY IF EXISTS policy_project_memberships_self_update ON public.project_memberships;

-- v556 PMO Admin ALL: now limited to the project's own organisation.
DROP POLICY IF EXISTS policy_project_memberships_pmo_admin_all ON public.project_memberships;
DROP POLICY IF EXISTS policy_project_memberships_pmo_admin_all_v1618 ON public.project_memberships;
CREATE POLICY policy_project_memberships_pmo_admin_all_v1618 ON public.project_memberships
  FOR ALL
  TO authenticated
  USING (public.auth_user_is_pmo_admin_of_project(project_memberships.project_id))
  WITH CHECK (public.auth_user_is_pmo_admin_of_project(project_memberships.project_id));

COMMENT ON POLICY policy_project_memberships_pmo_admin_all_v1618 ON public.project_memberships IS
  'v1618: replaces v556 policy_project_memberships_pmo_admin_all — PMO / org / system admins only for projects of their own organisation.';

-- Check (read-only): expected INSERT insert_v1616, UPDATE update_v1616, ALL pmo_admin_all_v1618,
-- the unchanged SELECT policies and the planner_write_wall_* policies; no self_update.
SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'project_memberships'
ORDER BY cmd, policyname;
