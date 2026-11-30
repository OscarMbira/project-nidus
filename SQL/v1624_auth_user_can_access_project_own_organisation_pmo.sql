-- =====================================================================================
-- v1624 — auth_user_can_access_project(): PMO admins only for their own organisation's projects
--         (v1360 finding F27; Platform counterpart of the Simulator fix v1623)
-- =====================================================================================
-- Run after v1618 (uses public.auth_user_is_pmo_admin_of_project).
--
-- Problem: v841's public.auth_user_can_access_project(project_id) starts with
--   public.is_pmo_admin_user() OR …
-- so a PMO admin of ANY organisation passed for EVERY organisation's project. The function is used by
-- the RLS policies of many project tables (65 SQL files), so a PMO admin could read — and, where a
-- policy uses it for writes, change — other organisations' project records.
--
-- Owner decision 2026-11-30: a PMO admin sees only their own organisation's projects.
--
-- Fix: same function, same other branches (named Project Manager, accepted project membership,
-- user_projects, project user_roles). The PMO branch becomes
--   public.auth_user_is_pmo_admin_of_project(p_project_id)   (v1618)
-- = a PMO / org / system admin (public.is_user_pmo_admin) who belongs to the project's organisation
--   (organisation owner, accepted organisation invitation, or a project role / membership there).
-- Only the function body changes; no table is locked. Safe to re-run.
--
-- Not changed here: other policies that call public.is_pmo_admin_user() directly (≈ 53 SQL files)
-- still grant every organisation's rows to any PMO admin — listed by the check below for follow-up.
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.auth_user_can_access_project(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT
    p_project_id IS NOT NULL
    AND (
      -- PMO / org admin of this project's own organisation (v1624; was any organisation, v841)
      public.auth_user_is_pmo_admin_of_project(p_project_id)
      OR EXISTS (
        SELECT 1
        FROM public.projects p
        INNER JOIN public.users u ON u.id = p.project_manager_user_id
        WHERE p.id = p_project_id
          AND COALESCE(p.is_deleted, FALSE) = FALSE
          AND u.auth_user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1
        FROM public.project_memberships pm
        INNER JOIN public.users u ON u.id = pm.user_id
        WHERE pm.project_id = p_project_id
          AND u.auth_user_id = auth.uid()
          AND COALESCE(pm.is_active, TRUE) = TRUE
          AND pm.invitation_status = 'accepted'
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_projects up
        INNER JOIN public.users u ON u.id = up.user_id
        WHERE up.project_id = p_project_id
          AND u.auth_user_id = auth.uid()
          AND COALESCE(up.is_deleted, FALSE) = FALSE
          AND COALESCE(up.is_active, TRUE) = TRUE
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        INNER JOIN public.users u ON u.id = ur.user_id
        WHERE ur.project_id = p_project_id
          AND u.auth_user_id = auth.uid()
          AND ur.is_active = TRUE
          AND COALESCE(ur.is_deleted, FALSE) = FALSE
      )
    );
$$;

COMMENT ON FUNCTION public.auth_user_can_access_project(UUID) IS
  'TRUE if a PMO / org admin of the project''s own organisation (v1624), the named project manager, or linked via memberships / user_projects / user_roles (v841).';

-- Check 1 (read-only): the function no longer calls the unscoped is_pmo_admin_user().
SELECT 'auth_user_can_access_project' AS item,
       position('is_pmo_admin_user()' IN prosrc) = 0
       AND position('auth_user_is_pmo_admin_of_project' IN prosrc) > 0 AS scoped_to_own_organisation
FROM pg_proc
WHERE proname = 'auth_user_can_access_project' AND pronamespace = 'public'::regnamespace;

-- Check 2 (read-only, for follow-up): live policies that still call is_pmo_admin_user() directly.
SELECT schemaname || '.' || tablename AS table_name, policyname, cmd
FROM pg_policies
WHERE position('is_pmo_admin_user()' IN coalesce(qual, '') || coalesce(with_check, '')) > 0
ORDER BY schemaname, tablename, policyname;
