-- =====================================================================================
-- v1627 — PREVIEW (READ-ONLY): limit every PMO admin rule to the row's own organisation
--         (v1360 finding F30, security — follow-up of F25 / F27)
-- =====================================================================================
-- Problem: public.is_pmo_admin_user() / public.is_user_pmo_admin(auth.uid()) are true for a PMO /
-- org / system admin of ANY organisation, and every person who signs up and creates a workspace is
-- its PMO admin. Probe 2026-11-30: a learner who belongs to no Platform organisation read 1,319 risks,
-- 658 issues, 57 issue registers, 56 benefits review plans and 11 mandates of other organisations.
-- v1625 found 484 policies / functions with the unscoped check.
--
-- Owner decision 2026-11-30: a PMO admin sees only their own organisation's records.
--
-- This file changes NOTHING. It shows, for every live policy containing the unscoped check, the
-- current expression and the proposed one, so the change can be reviewed before v1628 applies it.
-- Proposed rewrite (same selection logic as v1628):
--   is_pmo_admin_user()  /  is_user_pmo_admin(auth.uid())   becomes
--     public table with project_id and account_id / organisation_id:
--         (auth_user_is_pmo_admin_of_project(<t>.project_id) OR auth_user_is_pmo_admin_of_account(<t>.<acct>))
--     public table with project_id only:         auth_user_is_pmo_admin_of_project(<t>.project_id)
--     public table with account_id only:         auth_user_is_pmo_admin_of_account(<t>.<acct>)
--     sim table with practice_project_id:        sim.auth_is_pmo_admin_of_practice_project(<t>.practice_project_id)
--                                                (OR …_of_account(<t>.<acct>) when it also has one)
--     sim table with account_id only:            auth_user_is_pmo_admin_of_account(<t>.<acct>)
--   Anything else (no project / organisation column, other call forms) → action = 'manual review'.
-- The helpers *_of_account and sim.*_of_practice_project are created by v1628.
--
-- Run it and use Export → CSV; save as CSV Files/pmo_admin_scope_rewrite_preview.csv
-- =====================================================================================

WITH cols AS (
  SELECT table_schema, table_name,
         bool_or(column_name = 'project_id') AS has_project,
         bool_or(column_name = 'practice_project_id') AS has_practice_project,
         max(CASE WHEN column_name IN ('account_id', 'organisation_id') THEN column_name END) AS acct_col
  FROM information_schema.columns
  WHERE table_schema IN ('public', 'sim')
  GROUP BY table_schema, table_name
),
pol AS (
  SELECT p.schemaname, p.tablename, p.policyname, p.cmd, p.qual, p.with_check,
         c.has_project, c.has_practice_project, c.acct_col,
         format('%I.%I', p.schemaname, p.tablename) AS t
  FROM pg_policies p
  LEFT JOIN cols c ON c.table_schema = p.schemaname AND c.table_name = p.tablename
  WHERE p.schemaname IN ('public', 'sim')
    AND (coalesce(p.qual, '') || coalesce(p.with_check, '')) ~ '(is_pmo_admin_user\(|is_user_pmo_admin\()'
),
planned AS (
  SELECT pol.*,
    CASE
      WHEN schemaname = 'public' AND has_project AND acct_col IS NOT NULL THEN
        format('(public.auth_user_is_pmo_admin_of_project(%s.project_id) OR public.auth_user_is_pmo_admin_of_account(%s.%I))', t, t, acct_col)
      WHEN schemaname = 'public' AND has_project THEN
        format('public.auth_user_is_pmo_admin_of_project(%s.project_id)', t)
      WHEN schemaname = 'sim' AND has_practice_project AND acct_col IS NOT NULL THEN
        format('(sim.auth_is_pmo_admin_of_practice_project(%s.practice_project_id) OR public.auth_user_is_pmo_admin_of_account(%s.%I))', t, t, acct_col)
      WHEN schemaname = 'sim' AND has_practice_project THEN
        format('sim.auth_is_pmo_admin_of_practice_project(%s.practice_project_id)', t)
      WHEN acct_col IS NOT NULL THEN
        format('public.auth_user_is_pmo_admin_of_account(%s.%I)', t, acct_col)
    END AS scoped_check
  FROM pol
),
rewritten AS (
  SELECT planned.*,
    regexp_replace(coalesce(qual, ''), '(public\.)?is_pmo_admin_user\(\)|(public\.)?is_user_pmo_admin\(auth\.uid\(\)\)', coalesce(scoped_check, '\&'), 'g') AS new_qual,
    regexp_replace(coalesce(with_check, ''), '(public\.)?is_pmo_admin_user\(\)|(public\.)?is_user_pmo_admin\(auth\.uid\(\)\)', coalesce(scoped_check, '\&'), 'g') AS new_check
  FROM planned
)
SELECT
  CASE
    WHEN scoped_check IS NULL THEN 'manual review: no project / organisation column'
    WHEN (new_qual || new_check) ~ '(is_pmo_admin_user\(|is_user_pmo_admin\()' THEN 'manual review: other call form left'
    ELSE 'rewrite'
  END AS action,
  schemaname || '.' || tablename AS table_name,
  policyname,
  cmd,
  left(regexp_replace(coalesce(qual, ''), '\s+', ' ', 'g'), 400) AS current_using,
  left(regexp_replace(new_qual, '\s+', ' ', 'g'), 400) AS proposed_using,
  left(regexp_replace(coalesce(with_check, ''), '\s+', ' ', 'g'), 300) AS current_check,
  left(regexp_replace(new_check, '\s+', ' ', 'g'), 300) AS proposed_check
FROM rewritten
ORDER BY action DESC, table_name, policyname;
