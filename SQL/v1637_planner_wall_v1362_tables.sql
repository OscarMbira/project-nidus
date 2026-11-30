-- =====================================================================================
-- v1637 — Planner wall for the two v1362 system tables only (replaces a full v1251 re-run)
-- =====================================================================================
-- CLAUDE.md rule 6: every new public table must be walled for Planner-edition sessions. v1629 created
-- public.rls_policy_backups and v1635 created public.rls_rewrite_preview. Re-running the whole of
-- SQL/v1251_planner_table_wall.sql re-creates the wall on every public table (hundreds of locks) and timed out
-- in the SQL editor on 2026-11-30, so this applies v1251's rule for a non-allow-listed table to just these two:
--   planner_wall  AS RESTRICTIVE FOR ALL TO authenticated
--                 USING / WITH CHECK (NOT (SELECT public.planner_session_is_planner()))
-- (Both tables already have RLS on and no client grants; the wall keeps rule 6 true and the v1251 report
-- consistent.) Safe to re-run.
-- =====================================================================================

SET statement_timeout = '60s';
SET lock_timeout = '15s';

DROP POLICY IF EXISTS planner_wall ON public.rls_policy_backups;
CREATE POLICY planner_wall ON public.rls_policy_backups AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.planner_session_is_planner()))
  WITH CHECK (NOT (SELECT public.planner_session_is_planner()));

DROP POLICY IF EXISTS planner_wall ON public.rls_rewrite_preview;
CREATE POLICY planner_wall ON public.rls_rewrite_preview AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.planner_session_is_planner()))
  WITH CHECK (NOT (SELECT public.planner_session_is_planner()));

-- Check (read-only)
SELECT tablename, policyname, permissive, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('rls_policy_backups', 'rls_rewrite_preview') AND policyname = 'planner_wall'
ORDER BY tablename;
