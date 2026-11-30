-- =====================================================================================
-- v1645 — Diagnostic (READ-ONLY): every read rule on the tables still leaking after v1644
--         (v1362 plan, stage 2b follow-up)
-- =====================================================================================
-- After v1644 a user of another organisation still reads 15 other-organisation rows of public.user_roles and
-- 67 of public.form_templates (their staged rules were applied), so another permissive rule grants it.
-- Lists every SELECT / ALL rule on those tables (and on portfolio_projects / programme_projects, whose v1644
-- change hit a lock timeout and is re-run separately). Reads the catalogue directly (only these tables'
-- rules are turned into text), so it is quick. Nothing is changed.
-- =====================================================================================

SET statement_timeout = '30s';

SELECT c.relname AS table_name,
       pol.polname AS policyname,
       CASE WHEN pol.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END AS kind,
       CASE pol.polcmd WHEN 'r' THEN 'SELECT' WHEN '*' THEN 'ALL' ELSE pol.polcmd::text END AS cmd,
       left(regexp_replace(coalesce(pg_get_expr(pol.polqual, pol.polrelid), ''), '\s+', ' ', 'g'), 700) AS using_expression
FROM pg_policy pol
JOIN pg_class c ON c.oid = pol.polrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('user_roles', 'form_templates', 'portfolio_projects', 'programme_projects')
  AND pol.polcmd IN ('r', '*')
ORDER BY c.relname, kind, pol.polname;
