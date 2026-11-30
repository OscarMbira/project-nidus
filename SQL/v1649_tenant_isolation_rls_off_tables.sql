-- =====================================================================================
-- v1649 — Tenant isolation: tables with row-level security switched OFF (v1362 plan, stage 3 follow-up)
-- =====================================================================================
-- Finding (2026-11-30): public.project_briefs has row-level security switched off (relrowsecurity = false),
-- so Postgres ignores all its rules — anyone who can reach the table reads (and writes) every organisation's
-- briefs; v1647 / v1648 changed its rules but they cannot apply. Run v1648 (again) BEFORE this file so every
-- permissive rule on project_briefs carries the brief scope.
--
-- 1. Switch row-level security ON for public.project_briefs (its rules: on the brief's project, or a brief
--    with no project → creator / creator's organisation — v1647 / v1648).
-- 2. Read-only list of every OTHER public / sim table that signed-in or anonymous users can reach but that
--    has row-level security OFF — for the next fix.
-- If the table is busy for 10 s it stops cleanly; run it again.
-- =====================================================================================

SET lock_timeout = '10s';
SET statement_timeout = '30s';

ALTER TABLE public.project_briefs ENABLE ROW LEVEL SECURITY;

-- Check 1: project_briefs now on.
-- Check 2: other client-reachable tables with row-level security off (export as CSV Files/rls_off_tables.csv
-- if the list is long).
SELECT n.nspname || '.' || c.relname AS table_name,
       c.relrowsecurity AS rls_on,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS signed_in_can_read,
       has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE') AS signed_in_can_write,
       has_table_privilege('anon', c.oid, 'SELECT') AS anonymous_can_read,
       (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS rules
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'sim')
  AND c.relkind IN ('r', 'p')
  AND (c.oid = 'public.project_briefs'::regclass
       OR (NOT c.relrowsecurity
           AND (has_table_privilege('authenticated', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'SELECT')
                OR has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE'))))
ORDER BY (c.oid = 'public.project_briefs'::regclass) DESC, table_name;
