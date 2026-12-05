-- =====================================================================================
-- v1676 — Portfolio managers may create portfolios in their own organisation (v1360 F40, owner decision 2026-12-04)
-- =====================================================================================
-- Before: public.portfolios insert rule admitted only the organisation's PMO admins
-- (account_id IN auth_user_pmo_admin_account_ids(), v1641). Portfolio managers were shown "Create Portfolio"
-- and the save failed with HTTP 403.
-- After: PMO admins OR portfolio managers OF THAT organisation (rule 81 — never a role held anywhere).
-- A portfolio manager of one organisation still cannot create a portfolio in another.
--
-- auth_user_portfolio_manager_account_ids() follows auth_user_pmo_admin_account_ids() (v1667): the role counts
-- for an organisation when it was granted on one of its projects, through an accepted invitation to it, or as an
-- organisation-level role granted by its owner / one of its invited admins.
-- Idempotent. Run after v1667.
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.auth_user_portfolio_manager_account_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (SELECT public.auth_internal_user_id() AS id),
  pm_roles AS (
    SELECT r.id FROM public.roles r
    WHERE COALESCE(r.is_deleted, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE
      AND lower(regexp_replace(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]]+', '_', 'g'), '-', '_', 'g'))
          = 'portfolio_manager'
  ),
  admin_roles AS (
    SELECT r.id FROM public.roles r
    WHERE COALESCE(r.is_deleted, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE
      AND lower(regexp_replace(regexp_replace(trim(COALESCE(r.role_name, '')), '[[:space:]]+', '_', 'g'), '-', '_', 'g'))
          IN ('pmo_admin', 'org_admin', 'system_admin', 'super_admin')
  ),
  invited AS (
    SELECT oi.organisation_id AS account_id, x AS user_id, oi.role_id
    FROM public.organisation_invitations oi
    CROSS JOIN LATERAL (VALUES (oi.accepted_by_user_id), (oi.invited_user_id)) v(x)
    WHERE oi.invitation_status = 'accepted' AND COALESCE(oi.is_deleted, FALSE) = FALSE AND x IS NOT NULL
  )
  SELECT a.id
  FROM public.accounts a, me
  WHERE me.id IS NOT NULL
    AND COALESCE(a.is_deleted, FALSE) = FALSE
    AND a.id IN (SELECT public.auth_user_account_ids())
    AND (
      EXISTS (SELECT 1 FROM invited i WHERE i.account_id = a.id AND i.user_id = me.id AND i.role_id IN (SELECT id FROM pm_roles))
      OR EXISTS (
        SELECT 1 FROM public.user_roles ur JOIN public.projects p ON p.id = ur.project_id
        WHERE ur.user_id = me.id AND p.account_id = a.id AND ur.role_id IN (SELECT id FROM pm_roles)
          AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE AND COALESCE(p.is_deleted, FALSE) = FALSE)
      OR EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = me.id AND ur.project_id IS NULL AND ur.role_id IN (SELECT id FROM pm_roles)
          AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
          AND (ur.assigned_by = a.owner_user_id
               OR ur.assigned_by IN (SELECT i.user_id FROM invited i WHERE i.account_id = a.id AND i.role_id IN (SELECT id FROM admin_roles))))
    );
$$;

COMMENT ON FUNCTION public.auth_user_portfolio_manager_account_ids() IS
  'v1676: organisations where the signed-in user is a portfolio manager OF THAT organisation (role on one of its projects, accepted invitation as portfolio manager, or organisation-level role granted by its owner / an invited admin). Once per query.';

REVOKE ALL ON FUNCTION public.auth_user_portfolio_manager_account_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_portfolio_manager_account_ids() TO authenticated;

DROP POLICY IF EXISTS policy_portfolios_insert ON public.portfolios;
CREATE POLICY policy_portfolios_insert ON public.portfolios
  FOR INSERT TO authenticated
  WITH CHECK (
    public.portfolios.account_id IN (SELECT public.auth_user_pmo_admin_account_ids())
    OR public.portfolios.account_id IN (SELECT public.auth_user_portfolio_manager_account_ids())
  );

-- Update: unchanged (named owner / manager, or a PMO admin of the organisation), plus the person who created it
-- while they are still a portfolio manager of that organisation — the form leaves Owner / Manager blank on create,
-- so without this a portfolio manager could not edit the portfolio they had just created.
DROP POLICY IF EXISTS policy_portfolios_update ON public.portfolios;
CREATE POLICY policy_portfolios_update ON public.portfolios
  FOR UPDATE TO authenticated
  USING (
    is_deleted = false
    AND (
      EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.auth_user_id = auth.uid()
          AND (u.id = public.portfolios.portfolio_owner_user_id OR u.id = public.portfolios.portfolio_manager_user_id)
          AND u.is_deleted = false)
      OR public.portfolios.account_id IN (SELECT public.auth_user_pmo_admin_account_ids())
      OR (public.portfolios.created_by = public.auth_internal_user_id()
          AND public.portfolios.account_id IN (SELECT public.auth_user_portfolio_manager_account_ids()))
    )
  );

-- Check (read-only): the new rules.
SELECT policyname, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'portfolios' AND policyname IN ('policy_portfolios_insert', 'policy_portfolios_update')
ORDER BY policyname;
