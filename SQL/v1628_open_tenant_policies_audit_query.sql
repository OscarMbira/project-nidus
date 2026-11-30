-- =====================================================================================
-- v1628 — Audit (READ-ONLY): read rules on organisation / project tables that do not limit rows to
--         the reader's own organisation (v1360 finding F30, part 2)
-- =====================================================================================
-- v1627 previews the rewrite of rules using the unscoped PMO admin checks. Two other kinds of rule
-- also let one organisation read another's rows and are not caught there:
--   open       — the rule never asks who the reader is (e.g. v162 policy_project_mandates_auth_select:
--                USING (is_deleted = FALSE); or only auth.role() = 'authenticated');
--   role_only  — the rule asks only whether the reader holds a role anywhere
--                (user_has_pmo_role(auth.uid()), user_has_pm_role(auth.uid()), v837).
-- Only tables that hold an organisation's records are listed (they have project_id,
-- practice_project_id, account_id or organisation_id). Lookup / reference tables are left out.
-- Nothing is changed.
--
-- Run it and use Export → Download CSV; save as CSV Files/open_tenant_policies_audit.csv
-- =====================================================================================

WITH tenant_tables AS (
  SELECT table_schema, table_name,
         string_agg(column_name, ', ' ORDER BY column_name) AS scope_columns
  FROM information_schema.columns
  WHERE table_schema IN ('public', 'sim')
    AND column_name IN ('project_id', 'practice_project_id', 'account_id', 'organisation_id')
  GROUP BY table_schema, table_name
),
pol AS (
  SELECT p.schemaname, p.tablename, p.policyname, p.cmd, p.roles::text AS roles,
         coalesce(p.qual, '') AS qual, coalesce(p.with_check, '') AS with_check, t.scope_columns
  FROM pg_policies p
  JOIN tenant_tables t ON t.table_schema = p.schemaname AND t.table_name = p.tablename
  WHERE p.schemaname IN ('public', 'sim')
    AND p.cmd IN ('SELECT', 'ALL')
)
SELECT
  CASE
    WHEN qual ~ '(user_has_pmo_role|user_has_pm_role)\(' THEN 'role_only'
    ELSE 'open'
  END AS kind,
  schemaname || '.' || tablename AS table_name,
  policyname,
  cmd,
  roles,
  scope_columns,
  left(regexp_replace(qual, '\s+', ' ', 'g'), 500) AS using_expression
FROM pol
WHERE
  -- role-only checks
  qual ~ '(user_has_pmo_role|user_has_pm_role)\('
  OR (
    -- never asks who the reader is: no auth.uid() / auth.jwt(), no current-user helper, no access helper
    qual !~ 'auth\.uid\(\)|auth\.jwt\(\)|get_current_user|current_user_id|auth_user_|auth_is_|user_has_|can_access|can_manage|check_[a-z_]*access|is_[a-z_]*(member|owner|admin|manager)[a-z_]*\(|has_[a-z_]*(role|access)[a-z_]*\(|_of_project\(|_of_account\('
    AND qual NOT IN ('', 'false')
  )
ORDER BY kind, table_name, policyname;
