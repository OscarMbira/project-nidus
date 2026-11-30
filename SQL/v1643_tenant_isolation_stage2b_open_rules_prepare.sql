-- =====================================================================================
-- v1643 — Tenant isolation, stage 2b preview: read rules that never ask who the reader is
--         (v1362 plan, stage 2 — open read rules; owner decisions Q1, Q3, Q4)
-- =====================================================================================
-- Changes NO access rule. Creates three set helpers and stages the proposed text for 46 SELECT rules on
-- organisation / project tables that today let anyone signed in (some: anyone at all) read every
-- organisation's rows — USING (true), (is_deleted = false), (is_active = true), (is_template = true) or
-- auth.role() = 'authenticated' (v1628 audit; rules already fixed in v1630 / v1632 are not included).
--
-- Each rule keeps its current condition and gets one more (AND …), so nothing it allows today is widened:
--   project records (history / archive copies, alignment, objective mappings, stakeholder tables, strategic
--   reports, stage gates, workstreams)        → project_id IN (projects the reader can access)          (Q4)
--   portfolio / programme project links       → project accessible OR portfolio / programme in the
--                                               reader's organisation
--   catalogues with an organisation column    → system rows (no organisation) shared; own rows private (Q1);
--                                               anonymous visitors: system rows only (Q3)
--   user_roles                                → own roles; roles on projects the reader can access;
--                                               organisation-level roles of people in the reader's organisation
--   Simulator practice tables                 → the practice project is visible to the reader
--
-- Stage 'stage2-open' in public.rls_rewrite_preview; the listing at the end is the preview.
-- Then run v1644 ON ITS OWN to apply (one rule per short transaction).
-- =====================================================================================

SET statement_timeout = '60s';

-- People who belong to an organisation the signed-in user belongs to (public.users ids).
CREATE OR REPLACE FUNCTION public.auth_user_colleague_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH accts AS (SELECT public.auth_user_account_ids() AS id)
  SELECT a.owner_user_id FROM public.accounts a WHERE a.id IN (SELECT id FROM accts) AND a.owner_user_id IS NOT NULL
  UNION
  SELECT x FROM public.organisation_invitations oi
  CROSS JOIN LATERAL (VALUES (oi.accepted_by_user_id), (oi.invited_user_id)) v(x)
  WHERE oi.organisation_id IN (SELECT id FROM accts) AND oi.invitation_status = 'accepted'
    AND COALESCE(oi.is_deleted, FALSE) = FALSE AND x IS NOT NULL
  UNION
  SELECT ur.user_id FROM public.user_roles ur JOIN public.projects p ON p.id = ur.project_id
  WHERE p.account_id IN (SELECT id FROM accts) AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
  UNION
  SELECT pm.user_id FROM public.project_memberships pm JOIN public.projects p ON p.id = pm.project_id
  WHERE p.account_id IN (SELECT id FROM accts) AND pm.is_active = TRUE;
$$;

-- Portfolios / programmes of the organisations the signed-in user belongs to.
CREATE OR REPLACE FUNCTION public.auth_user_portfolio_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT p.id FROM public.portfolios p WHERE p.account_id IN (SELECT public.auth_user_account_ids());
$$;

CREATE OR REPLACE FUNCTION public.auth_user_programme_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT p.id FROM public.programmes p WHERE p.account_id IN (SELECT public.auth_user_account_ids());
$$;

REVOKE ALL ON FUNCTION public.auth_user_colleague_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_portfolio_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_programme_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_colleague_ids() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_portfolio_ids() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_programme_ids() TO authenticated, anon;
-- Anonymous requests can reach the catalogue rules below (draft_expiry_config, project_roles, stage gates,
-- workstreams are TO public): the set helpers must be callable by anon (they return nothing for anon).
GRANT EXECUTE ON FUNCTION public.auth_user_account_ids() TO anon;
GRANT EXECUTE ON FUNCTION public.auth_user_accessible_project_ids() TO anon;

COMMENT ON FUNCTION public.auth_user_colleague_ids() IS
  'v1362: public.users ids of people in the organisations the signed-in user belongs to. Once per query.';
COMMENT ON FUNCTION public.auth_user_portfolio_ids() IS
  'v1362: portfolios of the organisations the signed-in user belongs to. Once per query.';
COMMENT ON FUNCTION public.auth_user_programme_ids() IS
  'v1362: programmes of the organisations the signed-in user belongs to. Once per query.';

-- Stage the 46 rules.
DELETE FROM public.rls_rewrite_preview WHERE stage = 'stage2-open';

WITH plan(schemaname, tablename, policyname, scope) AS (
  VALUES
  -- project records (Q4)
  ('public', 'alignment_scores', 'policy_alignment_scores_select', 'P'),
  ('public', 'change_requests_archive', 'policy_change_requests_archive_select', 'P'),
  ('public', 'change_requests_history', 'policy_change_requests_history_select', 'P'),
  ('public', 'defects_archive', 'policy_defects_archive_select', 'P'),
  ('public', 'defects_history', 'policy_defects_history_select', 'P'),
  ('public', 'issues_archive', 'policy_issues_archive_select', 'P'),
  ('public', 'issues_history', 'policy_issues_history_select', 'P'),
  ('public', 'risks_archive', 'policy_risks_archive_select', 'P'),
  ('public', 'risks_history', 'policy_risks_history_select', 'P'),
  ('public', 'tasks_archive', 'policy_tasks_archive_select', 'P'),
  ('public', 'tasks_history', 'policy_tasks_history_select', 'P'),
  ('public', 'project_objective_mappings', 'policy_project_objective_mappings_select', 'P'),
  ('public', 'stage_gate_reviews', 'stage_gates_select', 'P'),
  ('public', 'stakeholder_assessment_matrix', 'stakeholder_assessment_matrix_select', 'P'),
  ('public', 'stakeholder_engagement_actions', 'stakeholder_engagement_actions_select', 'P'),
  ('public', 'stakeholder_project_exclusions', 'stakeholder_project_exclusions_select', 'P'),
  ('public', 'stakeholder_relationships', 'stakeholder_relationships_select', 'P'),
  ('public', 'strategic_contributions', 'policy_strategic_contributions_select', 'P'),
  ('public', 'strategic_reports', 'policy_strategic_reports_select', 'P'),
  ('public', 'workstream_plans', 'workstream_select', 'P'),
  -- portfolio / programme links
  ('public', 'portfolio_projects', 'policy_portfolio_projects_select', 'PORTFOLIO'),
  ('public', 'programme_projects', 'policy_programme_projects_select', 'PROGRAMME'),
  -- catalogues (Q1 / Q3): column name in scope
  ('public', 'account_industries', 'policy_account_industries_authenticated_read', 'A:account_id'),
  ('public', 'budget_categories', 'policy_budget_categories_select', 'A:account_id'),
  ('public', 'draft_expiry_config', 'Anyone can view expiry config', 'A:organisation_id'),
  ('public', 'form_templates', 'policy_form_templates_select', 'A:account_id'),
  ('public', 'funding_sources', 'policy_funding_sources_select', 'A:account_id'),
  ('public', 'lifecycle_templates', 'policy_lifecycle_templates_select', 'A:account_id'),
  ('public', 'org_menu_bundles', 'policy_org_menu_bundles_authenticated_read', 'A:account_id'),
  ('public', 'organisation_disabled_capabilities', 'policy_org_disabled_capabilities_authenticated_read', 'A:account_id'),
  ('public', 'portfolio_categories', 'policy_portfolio_categories_select', 'A:account_id'),
  ('public', 'project_roles', 'project_roles_read', 'A:account_id'),
  ('public', 'rfp_business_areas', 'rfp_business_areas_select_policy', 'A:organisation_id'),
  ('public', 'rfp_scope_entities', 'rfp_scope_entities_select_policy', 'A:organisation_id'),
  ('public', 'skill_catalog', 'policy_skill_catalog_select', 'A:account_id'),
  ('public', 'skill_categories', 'policy_skill_categories_select', 'A:account_id'),
  ('public', 'training_certifications', 'policy_training_certifications_read', 'A:account_id'),
  ('sim', 'form_templates', 'policy_sim_form_templates_select', 'A:account_id'),
  ('sim', 'local_registers', 'policy_sim_local_registers_select', 'A:account_id'),
  ('sim', 'rfp_business_areas', 'sim_rfp_business_areas_select', 'A:organisation_id'),
  ('sim', 'rfp_documents', 'sim_rfp_documents_select', 'A:organisation_id'),
  ('sim', 'rfp_scope_entities', 'sim_rfp_scope_entities_select', 'A:organisation_id'),
  -- user roles
  ('public', 'user_roles', 'policy_user_roles_select_all', 'USER_ROLES'),
  -- Simulator practice tables
  ('sim', 'practice_engagement_actions', 'practice_engagement_actions_select', 'PRACTICE'),
  ('sim', 'practice_stakeholder_assessment_matrix', 'practice_stakeholder_assessment_matrix_select', 'PRACTICE'),
  ('sim', 'practice_stakeholder_relationships', 'practice_stakeholder_relationships_select', 'PRACTICE')
),
live AS (
  SELECT pl.*, pg_get_expr(pol.polqual, pol.polrelid) AS old_using,
         CASE pol.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' ELSE 'ALL' END AS cmd
  FROM plan pl
  JOIN pg_namespace n ON n.nspname = pl.schemaname
  JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = pl.tablename
  JOIN pg_policy pol ON pol.polrelid = c.oid AND pol.polname = pl.policyname
),
scoped AS (
  SELECT live.*,
    CASE
      WHEN scope = 'P' THEN
        format('(%I.%I.project_id IN (SELECT public.auth_user_accessible_project_ids()))', schemaname, tablename)
      WHEN scope = 'PORTFOLIO' THEN
        '((portfolio_projects.project_id IN (SELECT public.auth_user_accessible_project_ids())) OR (portfolio_projects.portfolio_id IN (SELECT public.auth_user_portfolio_ids())))'
      WHEN scope = 'PROGRAMME' THEN
        '((programme_projects.project_id IN (SELECT public.auth_user_accessible_project_ids())) OR (programme_projects.programme_id IN (SELECT public.auth_user_programme_ids())))'
      WHEN scope LIKE 'A:%' THEN
        format('((%1$I.%2$I.%3$I IS NULL) OR (%1$I.%2$I.%3$I IN (SELECT public.auth_user_account_ids())))', schemaname, tablename, substr(scope, 3))
      WHEN scope = 'USER_ROLES' THEN
        '((user_roles.user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())) OR (user_roles.project_id IN (SELECT public.auth_user_accessible_project_ids())) OR ((user_roles.project_id IS NULL) AND (user_roles.user_id IN (SELECT public.auth_user_colleague_ids()))))'
      WHEN scope = 'PRACTICE' THEN
        format('(EXISTS (SELECT 1 FROM sim.practice_projects pp WHERE pp.id = %I.%I.practice_project_id))', schemaname, tablename)
    END AS scope_sql
  FROM live
)
INSERT INTO public.rls_rewrite_preview (stage, schemaname, tablename, policyname, cmd, old_using, scoped, new_using, action)
SELECT 'stage2-open', schemaname, tablename, policyname, cmd, old_using, scope_sql,
       format('(%s) AND %s', coalesce(old_using, 'true'), scope_sql),
       'rewrite: open rule'
FROM scoped;

-- Preview: every staged rule (the planned 46, minus any that no longer exist live).
SELECT schemaname || '.' || tablename AS table_name, policyname, cmd,
       left(regexp_replace(coalesce(old_using, ''), '\s+', ' ', 'g'), 200) AS current_using,
       left(regexp_replace(coalesce(new_using, ''), '\s+', ' ', 'g'), 400) AS proposed_using
FROM public.rls_rewrite_preview
WHERE stage = 'stage2-open'
ORDER BY table_name, policyname;
