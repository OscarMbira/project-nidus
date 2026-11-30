-- =====================================================================================
-- v1664 — Tenant isolation, stage 5 preview: insert / update / delete rules that do not limit the row to the
--         reader's organisation or project (v1362 plan, stage 5; audit CSV Files/open_write_rules_audit.csv)
-- =====================================================================================
-- Changes NO access rule. Stages the proposed text in public.rls_rewrite_preview (stage 'stage5-write'); the
-- listing at the end is the preview — export it as CSV Files/stage5_write_preview.csv. Then run v1665 ON ITS OWN.
--
-- Each rule keeps its current condition and gets one more (AND …), so nothing it allows today inside the
-- reader's own organisation is removed:
--   P      project_id IN (projects the reader can access); rows with no project (only where the column allows
--          NULL) keep working inside the reader's organisation (account / organisation column) or as before
--   PR     Simulator practice_project_id IN (practice projects visible to the reader)
--   PORT / PROG  link rows only for portfolios / programmes of the reader's organisation
--   NOTIF  a notification only to oneself or to people in one's organisations
--   ACCT   account_id IN (the reader's organisations)
--   LR     local registers: the register's organisation is the reader's, or its project is accessible
--   ROLE   "admin / PM role held anywhere" replaced by the same role in the row's project / organisation
-- Not included (already scoped or own-row update / delete only): billing, risk catalogue, delays, work
-- authorisations, portfolio roles, timesheet flags / reminders, own-row updates and deletes, user_roles (v1663),
-- sim.local_registers (learner registers have no organisation — checked separately).
-- =====================================================================================

SET statement_timeout = '60s';

DELETE FROM public.rls_rewrite_preview WHERE stage = 'stage5-write';

WITH plan(schemaname, tablename, policyname, scope) AS (
  VALUES
  -- open project records
  ('public', 'alignment_scores', 'policy_alignment_scores_delete', 'P'),
  ('public', 'alignment_scores', 'policy_alignment_scores_insert', 'P'),
  ('public', 'alignment_scores', 'policy_alignment_scores_update', 'P'),
  ('public', 'business_cases', 'business_cases_insert', 'P'),
  ('public', 'cross_project_resource_allocations', 'cross_project_resource_allocations_delete', 'P'),
  ('public', 'cross_project_resource_allocations', 'cross_project_resource_allocations_insert', 'P'),
  ('public', 'cross_project_resource_allocations', 'cross_project_resource_allocations_update', 'P'),
  ('public', 'project_activity_log', 'System can insert activity logs', 'P'),
  ('public', 'project_invitations', 'policy_project_invitations_sender_can_insert', 'P'),
  ('public', 'project_milestones', 'project_milestones_insert_policy', 'P'),
  ('public', 'project_milestones', 'project_milestones_update_policy', 'P'),
  ('public', 'project_objective_mappings', 'policy_project_objective_mappings_delete', 'P'),
  ('public', 'project_objective_mappings', 'policy_project_objective_mappings_insert', 'P'),
  ('public', 'project_objective_mappings', 'policy_project_objective_mappings_update', 'P'),
  ('public', 'resource_skills_matching', 'resource_skills_matching_delete', 'P'),
  ('public', 'resource_skills_matching', 'resource_skills_matching_insert', 'P'),
  ('public', 'resource_skills_matching', 'resource_skills_matching_update', 'P'),
  ('public', 'stage_gate_reviews', 'stage_gates_insert', 'P'),
  ('public', 'stage_gate_reviews', 'stage_gates_update', 'P'),
  ('public', 'stakeholder_assessment_matrix', 'stakeholder_assessment_matrix_delete', 'P'),
  ('public', 'stakeholder_assessment_matrix', 'stakeholder_assessment_matrix_insert', 'P'),
  ('public', 'stakeholder_assessment_matrix', 'stakeholder_assessment_matrix_update', 'P'),
  ('public', 'stakeholder_engagement_actions', 'stakeholder_engagement_actions_delete', 'P'),
  ('public', 'stakeholder_engagement_actions', 'stakeholder_engagement_actions_insert', 'P'),
  ('public', 'stakeholder_engagement_actions', 'stakeholder_engagement_actions_update', 'P'),
  ('public', 'stakeholder_relationships', 'stakeholder_relationships_delete', 'P'),
  ('public', 'stakeholder_relationships', 'stakeholder_relationships_insert', 'P'),
  ('public', 'stakeholder_relationships', 'stakeholder_relationships_update', 'P'),
  ('public', 'stakeholders', 'stakeholders_authenticated_delete', 'P'),
  ('public', 'stakeholders', 'stakeholders_authenticated_insert', 'P'),
  ('public', 'stakeholders', 'stakeholders_authenticated_update', 'P'),
  ('public', 'strategic_contributions', 'policy_strategic_contributions_delete', 'P'),
  ('public', 'strategic_contributions', 'policy_strategic_contributions_insert', 'P'),
  ('public', 'strategic_contributions', 'policy_strategic_contributions_update', 'P'),
  ('public', 'strategic_reports', 'policy_strategic_reports_delete', 'P'),
  ('public', 'strategic_reports', 'policy_strategic_reports_insert', 'P'),
  ('public', 'strategic_reports', 'policy_strategic_reports_update', 'P'),
  ('public', 'workstream_plans', 'workstream_insert', 'P'),
  ('public', 'workstream_plans', 'workstream_update', 'P'),
  -- permission held anywhere / own-row inserts that can point at another organisation's project
  ('public', 'tc_test_runs', 'tc_runs_d', 'P'),
  ('public', 'tc_test_runs', 'tc_runs_i', 'P'),
  ('public', 'tc_test_runs', 'tc_runs_u', 'P'),
  ('public', 'project_opa_customisations', 'project_opa_customisations_insert', 'P'),
  ('public', 'change_log', 'policy_change_log_insert', 'P'),
  ('public', 'draft_queue', 'Users can create own drafts', 'P'),
  ('public', 'gantt_settings', 'gantt_settings_insert_policy', 'P'),
  ('public', 'jira_connections', 'jira_connections_own_insert', 'P'),
  ('public', 'ms_project_exports', 'ms_project_exports_own_insert', 'P'),
  ('public', 'ms_project_field_mappings', 'ms_project_field_mappings_own_insert', 'P'),
  ('public', 'ms_project_imports', 'ms_project_imports_own_insert', 'P'),
  -- role held anywhere
  ('public', 'benefits_review_plans', 'benefits_pmo_approve', 'ROLE'),
  ('public', 'project_mandates', 'mandates_only_pmo_baseline', 'ROLE'),
  ('public', 'project_mandates', 'mandates_pm_no_baseline_modify', 'ROLE'),
  -- links, notifications, subscriptions, registers
  ('public', 'portfolio_projects', 'policy_portfolio_projects_insert', 'PORT'),
  ('public', 'portfolio_projects', 'policy_portfolio_projects_update', 'PORT'),
  ('public', 'programme_projects', 'policy_programme_projects_insert', 'PROG'),
  ('public', 'programme_projects', 'policy_programme_projects_update', 'PROG'),
  ('public', 'notifications', 'policy_notifications_insert', 'NOTIF'),
  ('public', 'platform_subscriptions', 'policy_platform_subscriptions_insert_system', 'ACCT'),
  ('public', 'local_registers', 'policy_local_registers_insert', 'LR'),
  ('public', 'local_registers', 'policy_local_registers_update', 'LR'),
  -- Simulator
  ('sim', 'practice_engagement_actions', 'practice_engagement_actions_delete', 'PR'),
  ('sim', 'practice_engagement_actions', 'practice_engagement_actions_insert', 'PR'),
  ('sim', 'practice_engagement_actions', 'practice_engagement_actions_update', 'PR'),
  ('sim', 'practice_stakeholder_assessment_matrix', 'practice_stakeholder_assessment_matrix_delete', 'PR'),
  ('sim', 'practice_stakeholder_assessment_matrix', 'practice_stakeholder_assessment_matrix_insert', 'PR'),
  ('sim', 'practice_stakeholder_assessment_matrix', 'practice_stakeholder_assessment_matrix_update', 'PR'),
  ('sim', 'practice_stakeholder_relationships', 'practice_stakeholder_relationships_delete', 'PR'),
  ('sim', 'practice_stakeholder_relationships', 'practice_stakeholder_relationships_insert', 'PR'),
  ('sim', 'practice_stakeholder_relationships', 'practice_stakeholder_relationships_update', 'PR'),
  ('sim', 'practice_industry_plan', 'spip_insert_own', 'PR'),
  ('sim', 'simulation_runs', 'runs_insert_own', 'PR'),
  ('sim', 'tc_test_cases', 'stc_test_cases_d', 'PR'),
  ('sim', 'tc_test_cases', 'stc_test_cases_i', 'PR'),
  ('sim', 'tc_test_cases', 'stc_test_cases_u', 'PR'),
  ('sim', 'tc_test_suites', 'stc_suites_d', 'PR'),
  ('sim', 'tc_test_suites', 'stc_suites_i', 'PR'),
  ('sim', 'tc_test_suites', 'stc_suites_u', 'PR')
),
live AS (
  SELECT pl.*, c.oid AS rel,
         pg_get_expr(pol.polqual, pol.polrelid) AS old_using,
         pg_get_expr(pol.polwithcheck, pol.polrelid) AS old_check,
         CASE pol.polcmd WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' WHEN '*' THEN 'ALL' ELSE 'SELECT' END AS cmd
  FROM plan pl
  JOIN pg_namespace n ON n.nspname = pl.schemaname
  JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = pl.tablename
  JOIN pg_policy pol ON pol.polrelid = c.oid AND pol.polname = pl.policyname
),
cols AS (
  SELECT live.*,
    (SELECT a.attnotnull FROM pg_attribute a WHERE a.attrelid = live.rel AND a.attname = 'project_id' AND NOT a.attisdropped) AS project_notnull,
    (SELECT a.attnotnull FROM pg_attribute a WHERE a.attrelid = live.rel AND a.attname = 'practice_project_id' AND NOT a.attisdropped) AS practice_notnull,
    (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = live.rel AND a.attname IN ('account_id', 'organisation_id') AND NOT a.attisdropped ORDER BY a.attname LIMIT 1) AS org_col
  FROM live
),
scoped AS (
  SELECT cols.*,
    CASE
      WHEN scope = 'P' AND project_notnull THEN
        format('(%I.%I.project_id IN (SELECT public.auth_user_accessible_project_ids()))', schemaname, tablename)
      WHEN scope = 'P' THEN
        format('((%1$I.%2$I.project_id IN (SELECT public.auth_user_accessible_project_ids())) OR ((%1$I.%2$I.project_id IS NULL) AND %3$s))',
               schemaname, tablename,
               CASE WHEN org_col IS NULL THEN 'true'
                    ELSE format('((%1$I.%2$I.%3$I IS NULL) OR (%1$I.%2$I.%3$I IN (SELECT public.auth_user_account_ids())))', schemaname, tablename, org_col) END)
      WHEN scope = 'PR' AND practice_notnull THEN
        format('(%I.%I.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()))', schemaname, tablename)
      WHEN scope = 'PR' THEN
        format('((%1$I.%2$I.practice_project_id IS NULL) OR (%1$I.%2$I.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())))', schemaname, tablename)
      WHEN scope = 'PORT' THEN '(portfolio_projects.portfolio_id IN (SELECT public.auth_user_portfolio_ids()))'
      WHEN scope = 'PROG' THEN '(programme_projects.programme_id IN (SELECT public.auth_user_programme_ids()))'
      WHEN scope = 'NOTIF' THEN '((notifications.user_id = (SELECT public.auth_internal_user_id())) OR (notifications.user_id IN (SELECT public.auth_user_colleague_ids())))'
      WHEN scope = 'ACCT' THEN '(platform_subscriptions.account_id IN (SELECT public.auth_user_account_ids()))'
      WHEN scope = 'LR' THEN '((local_registers.account_id IN (SELECT public.auth_user_account_ids())) OR (local_registers.scope_project_id IN (SELECT public.auth_user_accessible_project_ids())))'
    END AS scope_sql
  FROM cols
),
role_sub AS (
  -- ROLE: replace the "held anywhere" checks inside the existing text
  SELECT s.*,
    '((' || s.tablename || '.project_id IN (SELECT public.auth_user_pmo_admin_project_ids())) OR ((' || s.tablename
      || '.project_id IS NULL) AND (EXISTS (SELECT 1 FROM public.auth_user_pmo_admin_account_ids() x))))' AS pmo_repl,
    '((' || s.tablename || '.project_id IN (SELECT public.auth_user_accessible_project_ids())) OR ((' || s.tablename
      || '.project_id IS NULL) AND (EXISTS (SELECT 1 FROM public.auth_user_account_ids() x))))' AS pm_repl
  FROM scoped s
)
INSERT INTO public.rls_rewrite_preview (stage, schemaname, tablename, policyname, cmd, old_using, old_check, scoped, new_using, new_check, action)
SELECT 'stage5-write', schemaname, tablename, policyname, cmd, old_using, old_check,
  CASE WHEN scope = 'ROLE' THEN 'replace role held anywhere' ELSE scope_sql END,
  CASE
    WHEN cmd = 'INSERT' THEN NULL
    WHEN scope = 'ROLE' THEN replace(replace(old_using, 'user_has_pmo_role(auth.uid())', pmo_repl), 'user_has_pm_role(auth.uid())', pm_repl)
    ELSE format('(%s) AND %s', coalesce(old_using, 'true'), scope_sql)
  END,
  CASE
    WHEN cmd = 'DELETE' THEN NULL
    WHEN scope = 'ROLE' THEN replace(replace(old_check, 'user_has_pmo_role(auth.uid())', pmo_repl), 'user_has_pm_role(auth.uid())', pm_repl)
    WHEN cmd = 'INSERT' THEN format('(%s) AND %s', coalesce(old_check, 'true'), scope_sql)
    WHEN old_check IS NULL THEN NULL   -- update with no check: the new USING is also the check
    ELSE format('(%s) AND %s', old_check, scope_sql)
  END,
  'rewrite: ' || scope
FROM role_sub;

-- A ROLE rule whose text did not contain the expected call is left for review.
UPDATE public.rls_rewrite_preview
SET action = 'manual: role call not found'
WHERE stage = 'stage5-write' AND action = 'rewrite: ROLE'
  AND coalesce(new_using, '') || coalesce(new_check, '') ~ 'user_has_pmo?_role\(';

-- Preview
SELECT schemaname || '.' || tablename AS table_name, policyname, cmd, action,
       left(regexp_replace(coalesce(old_using, '') || ' /CHECK/ ' || coalesce(old_check, ''), '\s+', ' ', 'g'), 200) AS current_rule,
       left(regexp_replace(coalesce(new_using, '') || ' /CHECK/ ' || coalesce(new_check, ''), '\s+', ' ', 'g'), 400) AS proposed_rule
FROM public.rls_rewrite_preview
WHERE stage = 'stage5-write'
ORDER BY table_name, policyname;
