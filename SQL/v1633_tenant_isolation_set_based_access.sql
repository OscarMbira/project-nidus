-- =====================================================================================
-- v1633 — Tenant isolation: check access once per query, not once per row (v1362 plan, stage 1c)
-- =====================================================================================
-- Run after v1629–v1632.
--
-- Problem (probe 2026-11-30, after v1632): reading risks without a project filter took 4–6 s for 50 rows
-- (1,319 risks in total) and a full count hit the statement timeout (57014) for every persona. The rules
-- call SECURITY DEFINER helpers per row — auth_user_can_access_project(project_id) runs about six lookups,
-- and since v1624 its first branch is auth_user_is_pmo_admin_of_project (five more). SECURITY DEFINER
-- functions are never inlined, so the cost is paid for every row. Requests filtered to one project stay
-- fast (≈0.3 s), but every list across projects (PMO, portfolio, "my work", dashboards) slows down.
--
-- Fix (Supabase's recommended RLS pattern): work out the reader's projects / organisations ONCE per query
-- with set-returning helpers, and test each row with an index-friendly `IN (SELECT …)` (an uncorrelated
-- subquery Postgres runs once and hashes). Who may see what does not change — each set helper returns
-- exactly the rows its per-row helper says yes to:
--   auth_user_can_access_project(x)        → (x IN (SELECT public.auth_user_accessible_project_ids()))
--   auth_user_is_pmo_admin_of_project(x)   → (x IN (SELECT public.auth_user_pmo_admin_project_ids()))
--   auth_user_is_pmo_admin_of_account(x)   → (x IN (SELECT public.auth_user_pmo_admin_account_ids()))
--   auth_user_belongs_to_account(x)        → (x IN (SELECT public.auth_user_account_ids()))
--   sim.auth_is_pmo_admin_of_practice_project(x) → (x IN (SELECT sim.auth_pmo_admin_practice_project_ids()))
-- The per-row helpers stay (other functions and code call them).
--
-- Every changed rule is saved first (stage 'v1633'); undo with SELECT public.rls_policy_restore('v1633');
-- One transaction; affected tables locked first in name order; stops cleanly after 15 s if busy.
-- =====================================================================================

BEGIN;

SET LOCAL lock_timeout = '15s';

-- Set helpers ------------------------------------------------------------------------------
-- Organisations the signed-in user belongs to (= auth_user_belongs_to_account, v1629).
CREATE OR REPLACE FUNCTION public.auth_user_account_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())
  SELECT a.id FROM public.accounts a JOIN me ON me.id = a.owner_user_id
  WHERE COALESCE(a.is_deleted, FALSE) = FALSE
  UNION
  SELECT oi.organisation_id FROM public.organisation_invitations oi JOIN me ON TRUE
  WHERE oi.invitation_status = 'accepted' AND COALESCE(oi.is_deleted, FALSE) = FALSE
    AND (oi.accepted_by_user_id = me.id OR oi.invited_user_id = me.id)
  UNION
  SELECT p.account_id FROM public.user_roles ur
  JOIN public.projects p ON p.id = ur.project_id
  JOIN me ON me.id = ur.user_id
  WHERE ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE AND COALESCE(p.is_deleted, FALSE) = FALSE
    AND p.account_id IS NOT NULL
  UNION
  SELECT p.account_id FROM public.project_memberships pm
  JOIN public.projects p ON p.id = pm.project_id
  JOIN me ON me.id = pm.user_id
  WHERE pm.is_active = TRUE AND COALESCE(p.is_deleted, FALSE) = FALSE AND p.account_id IS NOT NULL;
$$;

-- Organisations where the signed-in user is a PMO / org / system admin (= auth_user_is_pmo_admin_of_account).
CREATE OR REPLACE FUNCTION public.auth_user_pmo_admin_account_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT x FROM public.auth_user_account_ids() AS x
  WHERE public.is_user_pmo_admin(auth.uid());
$$;

-- Projects of those organisations (= auth_user_is_pmo_admin_of_project, v1618).
CREATE OR REPLACE FUNCTION public.auth_user_pmo_admin_project_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT p.id FROM public.projects p
  WHERE COALESCE(p.is_deleted, FALSE) = FALSE
    AND p.account_id IN (SELECT public.auth_user_pmo_admin_account_ids());
$$;

-- Projects the signed-in user can access (= auth_user_can_access_project, v1624).
CREATE OR REPLACE FUNCTION public.auth_user_accessible_project_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())
  SELECT public.auth_user_pmo_admin_project_ids()
  UNION
  SELECT p.id FROM public.projects p JOIN me ON me.id = p.project_manager_user_id
  WHERE COALESCE(p.is_deleted, FALSE) = FALSE
  UNION
  SELECT pm.project_id FROM public.project_memberships pm JOIN me ON me.id = pm.user_id
  WHERE COALESCE(pm.is_active, TRUE) = TRUE AND pm.invitation_status = 'accepted'
  UNION
  SELECT up.project_id FROM public.user_projects up JOIN me ON me.id = up.user_id
  WHERE COALESCE(up.is_deleted, FALSE) = FALSE AND COALESCE(up.is_active, TRUE) = TRUE
  UNION
  SELECT ur.project_id FROM public.user_roles ur JOIN me ON me.id = ur.user_id
  WHERE ur.project_id IS NOT NULL AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE;
$$;

-- Practice projects whose owner shares an organisation with a PMO-admin reader
-- (= sim.auth_is_pmo_admin_of_practice_project / auth_is_pmo_admin_for_practice_owner, v1623 / v1629).
CREATE OR REPLACE FUNCTION sim.auth_pmo_admin_practice_project_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = sim, public
SET row_security = off
AS $$
  WITH me AS (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()),
  my_accounts AS (
    SELECT a.id FROM public.accounts a JOIN me ON me.id = a.owner_user_id WHERE COALESCE(a.is_deleted, FALSE) = FALSE
    UNION
    SELECT oi.organisation_id FROM public.organisation_invitations oi JOIN me ON me.id IN (oi.accepted_by_user_id, oi.invited_user_id)
    JOIN public.accounts a ON a.id = oi.organisation_id AND COALESCE(a.is_deleted, FALSE) = FALSE
    WHERE oi.invitation_status = 'accepted' AND COALESCE(oi.is_deleted, FALSE) = FALSE
  ),
  colleagues AS (
    SELECT a.owner_user_id AS user_id FROM public.accounts a WHERE a.id IN (SELECT id FROM my_accounts)
    UNION
    SELECT u2 FROM public.organisation_invitations oi
    CROSS JOIN LATERAL (VALUES (oi.accepted_by_user_id), (oi.invited_user_id)) v(u2)
    WHERE oi.organisation_id IN (SELECT id FROM my_accounts)
      AND oi.invitation_status = 'accepted' AND COALESCE(oi.is_deleted, FALSE) = FALSE AND u2 IS NOT NULL
  )
  SELECT pp.id FROM sim.practice_projects pp
  WHERE public.is_user_pmo_admin(auth.uid())
    AND pp.user_id IN (SELECT u.auth_user_id FROM public.users u WHERE u.id IN (SELECT user_id FROM colleagues));
$$;

REVOKE ALL ON FUNCTION public.auth_user_account_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_pmo_admin_account_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_pmo_admin_project_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_accessible_project_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION sim.auth_pmo_admin_practice_project_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_account_ids() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_pmo_admin_account_ids() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_pmo_admin_project_ids() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_accessible_project_ids() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION sim.auth_pmo_admin_practice_project_ids() TO authenticated, anon;

COMMENT ON FUNCTION public.auth_user_accessible_project_ids() IS
  'v1633: the projects the signed-in user can access (same answer as auth_user_can_access_project), computed once per query for RLS: project_id IN (SELECT public.auth_user_accessible_project_ids()).';
COMMENT ON FUNCTION public.auth_user_pmo_admin_project_ids() IS
  'v1633: projects of organisations where the signed-in user is a PMO / org admin (same answer as auth_user_is_pmo_admin_of_project), once per query.';
COMMENT ON FUNCTION public.auth_user_pmo_admin_account_ids() IS
  'v1633: organisations where the signed-in user is a PMO / org admin (same answer as auth_user_is_pmo_admin_of_account), once per query.';
COMMENT ON FUNCTION public.auth_user_account_ids() IS
  'v1633: organisations the signed-in user belongs to (same answer as auth_user_belongs_to_account), once per query.';
COMMENT ON FUNCTION sim.auth_pmo_admin_practice_project_ids() IS
  'v1633: practice projects whose owner shares an organisation with a PMO-admin reader (same answer as sim.auth_is_pmo_admin_of_practice_project), once per query.';

-- Rewrite the rules -------------------------------------------------------------------------
DO $$
DECLARE
  v_arg CONSTANT TEXT := '([a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*)';
  v_rules JSONB := jsonb_build_array(
    jsonb_build_array('(public\.)?auth_user_can_access_project\(' || v_arg || '\)',      '(\2 IN (SELECT public.auth_user_accessible_project_ids()))'),
    jsonb_build_array('(public\.)?auth_user_is_pmo_admin_of_project\(' || v_arg || '\)', '(\2 IN (SELECT public.auth_user_pmo_admin_project_ids()))'),
    jsonb_build_array('(public\.)?auth_user_is_pmo_admin_of_account\(' || v_arg || '\)', '(\2 IN (SELECT public.auth_user_pmo_admin_account_ids()))'),
    jsonb_build_array('(public\.)?auth_user_belongs_to_account\(' || v_arg || '\)',      '(\2 IN (SELECT public.auth_user_account_ids()))'),
    jsonb_build_array('(sim\.)auth_is_pmo_admin_of_practice_project\(' || v_arg || '\)', '(\2 IN (SELECT sim.auth_pmo_admin_practice_project_ids()))')
  );
  v_any   CONSTANT TEXT := '(auth_user_can_access_project|auth_user_is_pmo_admin_of_project|auth_user_is_pmo_admin_of_account|auth_user_belongs_to_account|auth_is_pmo_admin_of_practice_project)\(';
  v_pol   RECORD;
  v_tbl   TEXT;
  v_rule  JSONB;
  v_using TEXT;
  v_check TEXT;
  v_n     INTEGER := 0;
BEGIN
  FOR v_tbl IN
    SELECT DISTINCT format('%I.%I', schemaname, tablename) FROM pg_policies
    WHERE schemaname IN ('public', 'sim') AND (coalesce(qual, '') || coalesce(with_check, '')) ~ v_any
    ORDER BY 1
  LOOP
    EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', v_tbl);
  END LOOP;

  FOR v_pol IN
    SELECT * FROM pg_policies
    WHERE schemaname IN ('public', 'sim') AND (coalesce(qual, '') || coalesce(with_check, '')) ~ v_any
    ORDER BY schemaname, tablename, policyname
  LOOP
    v_using := v_pol.qual;
    v_check := v_pol.with_check;
    FOR v_rule IN SELECT * FROM jsonb_array_elements(v_rules) LOOP
      IF v_using IS NOT NULL THEN v_using := regexp_replace(v_using, v_rule->>0, v_rule->>1, 'g'); END IF;
      IF v_check IS NOT NULL THEN v_check := regexp_replace(v_check, v_rule->>0, v_rule->>1, 'g'); END IF;
    END LOOP;
    CONTINUE WHEN v_using IS NOT DISTINCT FROM v_pol.qual AND v_check IS NOT DISTINCT FROM v_pol.with_check;
    PERFORM public.rls_backup_policy('v1633', v_pol.schemaname, v_pol.tablename, v_pol.policyname, 'alter', v_using, v_check);
    EXECUTE format('ALTER POLICY %I ON %I.%I%s%s', v_pol.policyname, v_pol.schemaname, v_pol.tablename,
      CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
      CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'v1633: % rule(s) now check access once per query', v_n;
END $$;

COMMIT;

-- Check (read-only): rules changed, and any rule still calling a per-row helper (argument not a plain column).
SELECT 'changed by v1633' AS item, schemaname AS detail, count(*) AS n
FROM public.rls_policy_backups WHERE stage = 'v1633' AND restored_at IS NULL GROUP BY schemaname
UNION ALL
SELECT 'still per-row (review)', schemaname || '.' || tablename || ' · ' || policyname, 1
FROM pg_policies
WHERE schemaname IN ('public', 'sim')
  AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(auth_user_can_access_project|auth_user_is_pmo_admin_of_project|auth_user_is_pmo_admin_of_account|auth_user_belongs_to_account|auth_is_pmo_admin_of_practice_project)\('
ORDER BY 1, 2;
