-- =====================================================================================
-- v1663 — Fix v1662: "infinite recursion detected in policy for relation user_roles"; drop the old
--         "any role on any project for myself" rules (v1362 plan, stage 5)
-- =====================================================================================
-- After v1662 every insert / update on public.user_roles failed (500, 42P17): the new rule read public.projects
-- and public.users under their own rules, which read user_roles again. Role assignment is broken until this runs.
--
-- 1. public.auth_user_managed_project_ids() — projects the signed-in user manages or owns, read without row rules
--    (same pattern as the other set helpers); the rule uses it and public.auth_internal_user_id() instead of
--    reading projects / users directly.
-- 2. The same v1662 rule, rewritten with those helpers (policy_user_roles_insert / policy_user_roles_update).
-- 3. Drop user_roles_insert / user_roles_update (EMERGENCY_FIX era): user_id = me with no other condition, so a
--    user could still give themselves any role on any organisation's project. Self-assignment that is legitimate
--    (owning an organisation, accepting an invitation) is covered by the rule in 2.
-- Saved first (stage 'v1663'; undo: SELECT public.rls_policy_restore('v1663');).
-- =====================================================================================

SET lock_timeout = '10s';
SET statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.auth_user_managed_project_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT p.id FROM public.projects p
  WHERE COALESCE(p.is_deleted, FALSE) = FALSE
    AND public.auth_internal_user_id() IN (p.project_manager_user_id, p.owner_user_id);
$$;

REVOKE ALL ON FUNCTION public.auth_user_managed_project_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_managed_project_ids() TO authenticated;
COMMENT ON FUNCTION public.auth_user_managed_project_ids() IS
  'v1663: projects the signed-in user manages or owns, read without row rules (no recursion from user_roles rules). Once per query.';

DO $$
DECLARE
  v_expr CONSTANT TEXT := $e$(
    ((user_roles.project_id IS NOT NULL) AND (
        (user_roles.project_id IN (SELECT public.auth_user_pmo_admin_project_ids()))
        OR (user_roles.project_id IN (SELECT public.auth_user_managed_project_ids()))
    ))
    OR ((user_roles.project_id IS NULL) AND (
        (user_roles.user_id IN (SELECT public.auth_user_pmo_admin_colleague_ids()))
        OR ((user_roles.user_id = (SELECT public.auth_internal_user_id()))
            AND (user_roles.role_id IN (SELECT public.auth_user_self_assignable_role_ids())))
    ))
  )$e$;
BEGIN
  PERFORM public.rls_backup_policy('v1663', 'public', 'user_roles', 'policy_user_roles_insert', 'alter', NULL, v_expr);
  EXECUTE format('ALTER POLICY policy_user_roles_insert ON public.user_roles WITH CHECK (%s)', v_expr);
  PERFORM public.rls_backup_policy('v1663', 'public', 'user_roles', 'policy_user_roles_update', 'alter', v_expr, v_expr);
  EXECUTE format('ALTER POLICY policy_user_roles_update ON public.user_roles USING (%s) WITH CHECK (%s)', v_expr, v_expr);

  IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.user_roles'::regclass AND polname = 'user_roles_insert') THEN
    PERFORM public.rls_backup_policy('v1663', 'public', 'user_roles', 'user_roles_insert', 'drop');
    DROP POLICY user_roles_insert ON public.user_roles;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.user_roles'::regclass AND polname = 'user_roles_update') THEN
    PERFORM public.rls_backup_policy('v1663', 'public', 'user_roles', 'user_roles_update', 'drop');
    DROP POLICY user_roles_update ON public.user_roles;
  END IF;
END $$;

-- Check (read-only): write rules left on user_roles (expect the 3 Planner walls + the 2 policy_user_roles_* rules,
-- plus any delete rule).
SELECT pol.polname AS policyname,
       CASE pol.polcmd WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' WHEN '*' THEN 'ALL' ELSE 'SELECT' END AS cmd,
       CASE WHEN pol.polpermissive THEN 'permissive' ELSE 'restrictive' END AS kind
FROM pg_policy pol
WHERE pol.polrelid = 'public.user_roles'::regclass AND pol.polcmd <> 'r'
ORDER BY 2, 1;
