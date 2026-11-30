-- =====================================================================================
-- v1625 — Audit (READ-ONLY): where does an unscoped PMO admin check still grant access?
--         (v1360 finding F27 follow-up)
-- =====================================================================================
-- public.is_pmo_admin_user() and public.is_user_pmo_admin(uuid) are true for a PMO / org / system
-- admin of ANY organisation (the role has no organisation). F25 (v1623) and F27 (v1624) scoped two
-- uses to the admin's own organisation. This lists every remaining live use so the rest can be fixed
-- in batches. Nothing is changed.
--
-- One result set, one row per policy or function. Run it and use "Download CSV"; save the file as
--   CSV Files/pmo_admin_scope_audit.csv
--
-- Columns:
--   kind            policy | function
--   object          schema.table (policy) or schema.function(args) (function)
--   name, cmd       policy name and command (ALL / SELECT / INSERT / UPDATE / DELETE); function: blank
--   other_scope     the same expression also calls an organisation / project check
--                   (user_has_access_to_account, auth_user_can_access_*, *_of_project, account_id = …)
--   has_account / has_project / is_master_table
--                   the table has account_id or organisation_id / project_id or practice_project_id /
--                   is_master (policies only)
--   expression      the policy expression or function body (first 600 characters)
-- =====================================================================================

WITH uses AS (
  SELECT
    'policy'::text AS kind,
    p.schemaname || '.' || p.tablename AS object,
    p.schemaname, p.tablename,
    p.policyname::text AS name,
    p.cmd::text AS cmd,
    coalesce(p.qual, '') || CASE WHEN p.with_check IS NOT NULL THEN ' /CHECK/ ' || p.with_check ELSE '' END AS expression
  FROM pg_policies p
  WHERE p.schemaname IN ('public', 'sim')
    AND (coalesce(p.qual, '') || coalesce(p.with_check, '')) ~ '(is_pmo_admin_user\(|is_user_pmo_admin\()'
  UNION ALL
  SELECT
    'function',
    n.nspname || '.' || f.proname || '(' || pg_get_function_identity_arguments(f.oid) || ')',
    n.nspname, NULL,
    f.proname::text,
    '',
    f.prosrc
  FROM pg_proc f
  JOIN pg_namespace n ON n.oid = f.pronamespace
  WHERE n.nspname IN ('public', 'sim')
    AND f.prosrc ~ '(is_pmo_admin_user\(|is_user_pmo_admin\()'
    AND f.proname NOT IN ('is_pmo_admin_user', 'is_user_pmo_admin',
                          'auth_user_is_pmo_admin_of_project', 'auth_is_pmo_admin_for_practice_owner')
),
cols AS (
  SELECT table_schema, table_name,
         bool_or(column_name IN ('account_id', 'organisation_id')) AS has_account,
         bool_or(column_name IN ('project_id', 'practice_project_id')) AS has_project,
         bool_or(column_name = 'is_master') AS is_master_table
  FROM information_schema.columns
  WHERE table_schema IN ('public', 'sim')
  GROUP BY table_schema, table_name
)
SELECT
  u.kind,
  u.object,
  u.name,
  u.cmd,
  (u.expression ~ '(user_has_access_to_account|auth_user_can_access_|_of_project\(|auth_is_pmo_admin_for_practice_owner|account_id\s*=|organisation_id\s*=)') AS other_scope,
  c.has_account,
  c.has_project,
  c.is_master_table,
  left(regexp_replace(u.expression, '\s+', ' ', 'g'), 600) AS expression
FROM uses u
LEFT JOIN cols c ON c.table_schema = u.schemaname AND c.table_name = u.tablename
ORDER BY u.kind DESC, u.object, u.name;
