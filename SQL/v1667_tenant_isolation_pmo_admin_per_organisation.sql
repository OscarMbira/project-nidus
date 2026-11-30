-- =====================================================================================
-- v1667 — Tenant isolation, stage 6: "PMO admin of an organisation" means admin OF THAT organisation
--         (v1362 plan; preview v1666 — every current admin keeps their rights)
-- =====================================================================================
-- Before: public.auth_user_pmo_admin_account_ids() returned every organisation the reader belongs to whenever
-- public.is_user_pmo_admin(auth.uid()) was true — an admin role held ANYWHERE. A PMO admin of one organisation
-- who joined another (e.g. as a Team Member) became PMO admin there too.
--
-- After: an organisation the reader belongs to counts only when, for THAT organisation, the reader
--   owns it, or
--   accepted an organisation invitation to it with an admin role, or
--   holds an admin role on one of its projects, or
--   holds an organisation-level admin role assigned by its owner or by one of its invited admins.
-- Admin roles: pmo_admin, org_admin, system_admin, super_admin (same names as is_user_pmo_admin()).
--
-- v1666 preview (2026-11-30): every (person, organisation) treated as admin today has this evidence → no one
-- loses rights. auth_user_pmo_admin_project_ids() / auth_user_pmo_admin_colleague_ids() and every rule using them
-- follow automatically. is_user_pmo_admin() itself is unchanged (app screens still use it).
-- Undo: re-run the function from SQL/v1633_tenant_isolation_set_based_access.sql.
-- =====================================================================================

SET lock_timeout = '10s';
SET statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.auth_user_pmo_admin_account_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (SELECT public.auth_internal_user_id() AS id),
  admin_roles AS (
    SELECT r.id FROM public.roles r
    WHERE COALESCE(r.is_deleted, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE
      AND lower(regexp_replace(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]]+', '_', 'g'), '-', '_', 'g'))
          IN ('pmo_admin', 'org_admin', 'system_admin', 'super_admin')
  ),
  invited_admins AS (
    SELECT oi.organisation_id AS account_id, x AS user_id
    FROM public.organisation_invitations oi
    CROSS JOIN LATERAL (VALUES (oi.accepted_by_user_id), (oi.invited_user_id)) v(x)
    WHERE oi.invitation_status = 'accepted' AND COALESCE(oi.is_deleted, FALSE) = FALSE AND x IS NOT NULL
      AND oi.role_id IN (SELECT id FROM admin_roles)
  )
  SELECT a.id
  FROM public.accounts a, me
  WHERE me.id IS NOT NULL
    AND COALESCE(a.is_deleted, FALSE) = FALSE
    AND a.id IN (SELECT public.auth_user_account_ids())
    AND (
      a.owner_user_id = me.id
      OR EXISTS (SELECT 1 FROM invited_admins ia WHERE ia.account_id = a.id AND ia.user_id = me.id)
      OR EXISTS (
        SELECT 1 FROM public.user_roles ur JOIN public.projects p ON p.id = ur.project_id
        WHERE ur.user_id = me.id AND p.account_id = a.id AND ur.role_id IN (SELECT id FROM admin_roles)
          AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE AND COALESCE(p.is_deleted, FALSE) = FALSE)
      OR EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = me.id AND ur.project_id IS NULL AND ur.role_id IN (SELECT id FROM admin_roles)
          AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
          AND (ur.assigned_by = a.owner_user_id
               OR ur.assigned_by IN (SELECT ia.user_id FROM invited_admins ia WHERE ia.account_id = a.id)))
    );
$$;

COMMENT ON FUNCTION public.auth_user_pmo_admin_account_ids() IS
  'v1667: organisations where the signed-in user is a PMO / org admin OF THAT organisation (owner, invited as admin, admin on one of its projects, or granted admin by its owner / an invited admin). Once per query.';

-- Check (read-only): the organisations each test persona is PMO admin of now is visible through the probe
-- (e2e/tools/tenant-probe.mjs); here, the function definition is confirmed.
SELECT p.proname, p.prosecdef AS security_definer, p.proconfig
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'auth_user_pmo_admin_account_ids';
