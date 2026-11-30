-- =====================================================================================
-- v1661 — Tenant isolation: anyone signed in could create a project in ANY organisation;
--         audit of every unscoped insert / update / delete rule (v1362 plan; v1360 PS-01 F32 follow-up)
-- =====================================================================================
-- Found 2026-11-30 (probe after v1660): the Team Member AND a user of another organisation could insert a
-- project into the test organisation. public.projects has projects_insert_authenticated
--   FOR INSERT … WITH CHECK (auth.uid() IS NOT NULL)
-- which allows any signed-in user to create a project in any organisation (permissive rules are OR'ed, so it
-- also overrides v1660). Legitimate creation stays covered: the organisation owner (projects_all_account_owner,
-- FOR ALL) and PMO admins / Project Managers of the organisation (v1660).
--
-- 1. Drop projects_insert_authenticated (saved first, stage 'v1661'; undo: SELECT public.rls_policy_restore('v1661');).
-- 2. READ-ONLY audit — the earlier audits covered read (SELECT / ALL) rules; this lists every INSERT / UPDATE /
--    DELETE rule on an organisation / project table whose expression never limits the row to the reader's
--    organisation or project (only "signed in", true, or "the row is mine" such as created_by = me — which still
--    lets a user add or change rows under ANOTHER organisation's project). Export → Download CSV as
--    CSV Files/open_write_rules_audit.csv
-- =====================================================================================

SET lock_timeout = '10s';
SET statement_timeout = '60s';

SELECT public.rls_backup_policy('v1661', 'public', 'projects', 'projects_insert_authenticated', 'drop');
DROP POLICY IF EXISTS projects_insert_authenticated ON public.projects;

-- Audit (read-only)
WITH tenant AS (
  SELECT c.oid AS rel, n.nspname AS schemaname, c.relname AS tablename,
         string_agg(a.attname, ', ' ORDER BY a.attname) AS scope_columns
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE n.nspname IN ('public', 'sim') AND c.relkind IN ('r', 'p')
    AND a.attname IN ('project_id', 'practice_project_id', 'account_id', 'organisation_id', 'organization_id')
  GROUP BY c.oid, n.nspname, c.relname
),
rules AS (
  SELECT t.schemaname, t.tablename, t.scope_columns, pol.polname AS policyname,
         CASE pol.polcmd WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END AS cmd,
         coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ' /CHECK/ ' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') AS expr
  FROM pg_policy pol
  JOIN tenant t ON t.rel = pol.polrelid
  WHERE pol.polpermissive AND pol.polcmd IN ('a', 'w', 'd')
)
SELECT schemaname || '.' || tablename AS table_name, policyname, cmd, scope_columns,
       left(regexp_replace(expr, '\s+', ' ', 'g'), 400) AS expression
FROM rules
WHERE expr !~ '(_ids\(\)|auth_user_|_of_project\(|_of_account\(|can_access|can_manage|can_write|can_read|can_edit|user_has_access|belongs_to|check_[a-z_]*access|EXISTS)'
  AND expr !~* '(project_id|practice_project_id|account_id|organisation_id|organization_id)\s+(IN|=)'
ORDER BY table_name, policyname;
