-- =====================================================================================
-- v1662 — Tenant isolation (urgent): anyone signed in could give themselves a role on ANY organisation's project
--         (v1362 plan; found by the v1661 write-rule audit, proven by probe 2026-11-30)
-- =====================================================================================
-- public.user_roles had
--   policy_user_roles_insert  FOR INSERT WITH CHECK (true)
--   policy_user_roles_update  FOR UPDATE USING (is_deleted = false)
-- A user of another organisation inserted {user_id: self, project_id: <our project>} and could then read that
-- project — auth_user_accessible_project_ids() / auth_user_account_ids() count the user's own role rows.
-- (Probe: outsider saw 0 rows, inserted 201, then saw the project; row removed.)
--
-- New rule (both insert and update; USING = WITH CHECK):
--   project roles (project_id set)  → the writer is a PMO admin of the project's organisation, or the project's
--                                      manager / owner (project creation and team set-up)
--   organisation roles (no project) → the writer is a PMO admin and the person is in the writer's organisations
--                                      (Role Assignment page, ownership transfer), or
--                                      the person is the writer, assigning a role they are entitled to:
--                                        account_owner / pmo_admin when they own an organisation (registration,
--                                        "Become PMO Admin"), or the role of an organisation invitation sent to
--                                        their email (accepting the invitation)
-- Role rows with no project carry no organisation, so an admin may only set them for people in the admin's own
-- organisations. An existing user who is not yet in the organisation gets an invitation instead (the app already
-- falls back to that when the direct assignment is refused).
-- Saved first (stage 'v1662'; undo: SELECT public.rls_policy_restore('v1662');).
-- =====================================================================================

SET lock_timeout = '10s';
SET statement_timeout = '60s';

-- Roles the signed-in user may give themselves (organisation-level), computed once per query.
CREATE OR REPLACE FUNCTION public.auth_user_self_assignable_role_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (SELECT u.id, lower(u.email) AS email FROM public.users u WHERE u.auth_user_id = auth.uid())
  SELECT r.id FROM public.roles r
  WHERE r.role_name IN ('account_owner', 'pmo_admin')
    AND EXISTS (SELECT 1 FROM public.accounts a JOIN me ON me.id = a.owner_user_id WHERE COALESCE(a.is_deleted, FALSE) = FALSE)
  UNION
  SELECT oi.role_id FROM public.organisation_invitations oi JOIN me ON TRUE
  WHERE oi.invitation_status IN ('pending', 'accepted')
    AND COALESCE(oi.is_deleted, FALSE) = FALSE
    AND (oi.invitation_expires_at IS NULL OR oi.invitation_expires_at > now() OR oi.invitation_status = 'accepted')
    AND (lower(oi.invited_email) = me.email OR oi.invited_user_id = me.id OR oi.accepted_by_user_id = me.id);
$$;

REVOKE ALL ON FUNCTION public.auth_user_self_assignable_role_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_self_assignable_role_ids() TO authenticated;
COMMENT ON FUNCTION public.auth_user_self_assignable_role_ids() IS
  'v1662: organisation-level roles the signed-in user may give themselves — account_owner / pmo_admin when they own an organisation, or the role of an organisation invitation to them. Once per query.';

DO $$
DECLARE
  v_expr CONSTANT TEXT := $e$(
    ((user_roles.project_id IS NOT NULL) AND (
        (user_roles.project_id IN (SELECT public.auth_user_pmo_admin_project_ids()))
        OR (user_roles.project_id IN (
              SELECT p.id FROM public.projects p
              WHERE p.project_manager_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())
                 OR p.owner_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))
    ))
    OR ((user_roles.project_id IS NULL) AND (
        (user_roles.user_id IN (SELECT public.auth_user_pmo_admin_colleague_ids()))
        OR ((user_roles.user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()))
            AND (user_roles.role_id IN (SELECT public.auth_user_self_assignable_role_ids())))
    ))
  )$e$;
BEGIN
  PERFORM public.rls_backup_policy('v1662', 'public', 'user_roles', 'policy_user_roles_insert', 'alter', NULL, v_expr);
  EXECUTE format('ALTER POLICY policy_user_roles_insert ON public.user_roles WITH CHECK (%s)', v_expr);
  PERFORM public.rls_backup_policy('v1662', 'public', 'user_roles', 'policy_user_roles_update', 'alter', v_expr, v_expr);
  EXECUTE format('ALTER POLICY policy_user_roles_update ON public.user_roles USING (%s) WITH CHECK (%s)', v_expr, v_expr);
END $$;

-- Check (read-only): every insert / update / delete rule left on user_roles — none may be open.
SELECT pol.polname AS policyname,
       CASE pol.polcmd WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' WHEN '*' THEN 'ALL' ELSE 'SELECT' END AS cmd,
       CASE WHEN pol.polpermissive THEN 'permissive' ELSE 'restrictive' END AS kind,
       left(regexp_replace(coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ' /CHECK/ ' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '\s+', ' ', 'g'), 300) AS expression
FROM pg_policy pol
WHERE pol.polrelid = 'public.user_roles'::regclass AND pol.polcmd <> 'r'
ORDER BY 2, 1;
