-- =====================================================================================
-- v1660 — Project Managers (and PMO admins) can create projects in their own organisation
--         (owner decision 2026-11-30, found by v1360 PS-01 step 02; v1362 rule 81)
-- =====================================================================================
-- Problem: the PM sidebar offers "Create Project", but (1) the page lived in the organisation area a PM cannot
-- open, (2) the page required the user to OWN an organisation, and (3) public.projects only allowed inserts by
-- the organisation owner (projects_all_account_owner, policy_projects_org_admin_all) — not by a PMO admin who is not
-- the owner, nor by a Project Manager. (1) and (2) are fixed in code (route /pm/projects/create, organisation
-- resolved by membership); this file fixes (3).
--
-- New rule: a project may be created in an organisation the reader belongs to when the reader is
--   a PMO / org admin of that organisation, or
--   a member of that organisation holding the Project Manager role,
-- and the new project is owned by its creator (the page sets owner_user_id = the signed-in user).
-- Existing rules are unchanged. Undo: SELECT public.rls_policy_restore('v1660');
-- =====================================================================================

SET lock_timeout = '10s';
SET statement_timeout = '30s';

DROP POLICY IF EXISTS projects_insert_pm_pmo_v1362 ON public.projects;

CREATE POLICY projects_insert_pm_pmo_v1362 ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())
    AND (
      account_id IN (SELECT public.auth_user_pmo_admin_account_ids())
      OR (
        account_id IN (SELECT public.auth_user_account_ids())
        AND EXISTS (
          SELECT 1
          FROM public.user_roles ur
          JOIN public.roles r ON r.id = ur.role_id
          WHERE ur.user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())
            AND ur.is_active = TRUE
            AND COALESCE(ur.is_deleted, FALSE) = FALSE
            AND r.role_name = 'project_manager'
        )
      )
    )
  );

INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, new_check)
SELECT 'v1660', 'create', 'public', 'projects', 'projects_insert_pm_pmo_v1362', 'INSERT', 'owner_user_id = me AND (PMO admin of the organisation OR member with the Project Manager role)'
WHERE NOT EXISTS (SELECT 1 FROM public.rls_policy_backups WHERE stage = 'v1660' AND policyname = 'projects_insert_pm_pmo_v1362');

-- Check (read-only)
SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'projects' AND policyname = 'projects_insert_pm_pmo_v1362';
