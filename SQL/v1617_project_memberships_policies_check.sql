-- =====================================================================================
-- v1617 — Read-only check after v1616: the live policies on project_memberships
-- =====================================================================================
-- Run after v1616. Changes nothing. Expected: exactly one INSERT policy
-- (policy_project_memberships_insert_v1616) and one UPDATE-only policy
-- (policy_project_memberships_update_v1616), plus the unchanged SELECT policies,
-- policy_project_memberships_self_update (v106) and policy_project_memberships_pmo_admin_all
-- (v556, ALL). Any other INSERT / UPDATE / ALL policy listed here was created outside the
-- versioned SQL files and may still cause the recursion; send the result back.
-- =====================================================================================

SELECT
  policyname,
  cmd,
  roles,
  left(regexp_replace(COALESCE(qual, ''), '\s+', ' ', 'g'), 160)       AS using_clause,
  left(regexp_replace(COALESCE(with_check, ''), '\s+', ' ', 'g'), 160) AS check_clause,
  (SELECT count(*) FROM pg_proc WHERE proname = 'auth_user_can_manage_project_members') AS helper_present
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'project_memberships'
ORDER BY cmd, policyname;
