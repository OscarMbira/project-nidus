-- =====================================================================================
-- v1631 — Diagnostic (READ-ONLY): every rule on the tables that still leak after stage 1
--         (v1362 plan, stage 1 follow-up)
-- =====================================================================================
-- After v1630 the tenant probe still shows a user of another organisation reading every row of these
-- tables, although auth_user_can_access_project() now answers "no" for those projects — so another
-- permissive rule grants the access. This lists every rule (permissive and restrictive) on them.
-- Nothing is changed.
--
-- Run it and use Export → Download CSV; save as CSV Files/leaking_tables_policies.csv
-- =====================================================================================

SELECT schemaname || '.' || tablename AS table_name,
       policyname,
       permissive,
       cmd,
       roles::text AS roles,
       regexp_replace(coalesce(qual, ''), '\s+', ' ', 'g') AS using_expression,
       regexp_replace(coalesce(with_check, ''), '\s+', ' ', 'g') AS check_expression
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('risks', 'issues', 'issue_registers', 'issue_actions', 'benefits_review_plans',
                    'project_mandates', 'mandate_deliverables', 'mandate_approvals', 'stakeholders',
                    'project_memberships', 'projects')
  AND cmd IN ('SELECT', 'ALL')
ORDER BY table_name, permissive, policyname;
