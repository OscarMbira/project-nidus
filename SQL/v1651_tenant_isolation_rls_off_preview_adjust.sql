-- =====================================================================================
-- v1651 — Tenant isolation: RLS-off tables — adjust the v1650 proposal (v1362 plan)
-- =====================================================================================
-- Run after v1650. Changes NO access. Review of v1650 (CSV Files/rls_off_preview.csv, 2026-11-30):
--   * several tables use the American spelling organization_id, which v1650 did not recognise
--     (resources, quality_criteria_templates, sim lms / sso / white-label) — resources were routed through
--     their team and would have hidden every resource without a team;
--   * kpi_definitions / report_definitions / quality criteria templates were "owner only" — shared within the
--     organisation instead;
--   * Simulator mandates went through a run's practice project — a learner's own run may have none;
--   * 22 tables had no rule. Of those, the app uses only integrations (+ sync log, item mappings) and the
--     analytics dashboards (+ widgets): integrations hold connection_config (Jira / GitHub / MS Project
--     credentials) that every signed-in user could read. Until stage 4 adds an organisation column, an
--     integration / dashboard belongs to its creator's organisation.
--   * Tables no app page uses get no client access at all (the Admin app and server functions use the
--     service role).
-- Each staged row gets: new_using = read rule, new_check = change rule (both applied by v1652).
-- =====================================================================================

SET statement_timeout = '60s';

-- "Creator's organisation" rules work whether created_by holds a public.users id or a sign-in id.
UPDATE public.rls_rewrite_preview p
SET action = r.action, new_using = r.read_rule, new_check = r.change_rule, scoped = r.change_rule
FROM (VALUES
  -- organisation column spelled organization_id
  ('public', 'resources', 'rule: own organisation / team project / own resource',
     '((resources.organization_id IN (SELECT public.auth_user_account_ids())) OR (EXISTS (SELECT 1 FROM public.teams x WHERE x.id = resources.team_id AND x.project_id IN (SELECT public.auth_user_accessible_project_ids()))) OR (resources.user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))',
     '((resources.organization_id IN (SELECT public.auth_user_account_ids())) OR (EXISTS (SELECT 1 FROM public.teams x WHERE x.id = resources.team_id AND x.project_id IN (SELECT public.auth_user_accessible_project_ids()))))'),
  ('public', 'resource_assignments', 'rule: via resource', 'EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_assignments.resource_id)', 'EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_assignments.resource_id)'),
  ('public', 'resource_calendar', 'rule: via resource', 'EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_calendar.resource_id)', 'EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_calendar.resource_id)'),
  ('public', 'resource_capacity', 'rule: via resource', 'EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_capacity.resource_id)', 'EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_capacity.resource_id)'),
  ('public', 'resource_skills', 'rule: via resource', 'EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_skills.resource_id)', 'EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_skills.resource_id)'),
  ('public', 'quality_criteria_templates', 'rule: own organisation (system rows shared) / owner',
     '((quality_criteria_templates.organization_id IS NULL) OR (quality_criteria_templates.organization_id IN (SELECT public.auth_user_account_ids())) OR (quality_criteria_templates.owner_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))',
     '((quality_criteria_templates.organization_id IN (SELECT public.auth_user_account_ids())) OR (quality_criteria_templates.owner_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))'),
  ('sim', 'lms_integrations', 'no client access', NULL, NULL),
  ('sim', 'sso_configurations', 'no client access', NULL, NULL),
  ('sim', 'white_label_configs', 'no client access', NULL, NULL),
  -- KPIs
  ('public', 'kpi_definitions', 'rule: system KPIs shared / owner''s organisation',
     '((kpi_definitions.is_system_kpi IS TRUE) OR (kpi_definitions.owner_user_id IN (SELECT public.auth_user_colleague_ids())) OR (kpi_definitions.owner_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))',
     '(kpi_definitions.owner_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()))'),
  ('public', 'kpi_values', 'rule: project / via KPI definition',
     '((kpi_values.context_project_id IN (SELECT public.auth_user_accessible_project_ids())) OR ((kpi_values.context_project_id IS NULL) AND (EXISTS (SELECT 1 FROM public.kpi_definitions d WHERE d.id = kpi_values.kpi_id))))',
     '((kpi_values.context_project_id IN (SELECT public.auth_user_accessible_project_ids())) OR ((kpi_values.context_project_id IS NULL) AND (EXISTS (SELECT 1 FROM public.kpi_definitions d WHERE d.id = kpi_values.kpi_id))))'),
  -- integrations (credentials) and analytics dashboards: creator's organisation
  ('public', 'integrations', 'rule: creator''s organisation',
     '((integrations.created_by IN (SELECT public.auth_user_colleague_ids())) OR (integrations.created_by IN (SELECT u.auth_user_id FROM public.users u WHERE u.id IN (SELECT public.auth_user_colleague_ids()))) OR (integrations.created_by = auth.uid()) OR (integrations.created_by = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))',
     '((integrations.created_by IN (SELECT public.auth_user_colleague_ids())) OR (integrations.created_by IN (SELECT u.auth_user_id FROM public.users u WHERE u.id IN (SELECT public.auth_user_colleague_ids()))) OR (integrations.created_by = auth.uid()) OR (integrations.created_by = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))'),
  ('public', 'integration_webhooks', 'rule: via integration', 'EXISTS (SELECT 1 FROM public.integrations i WHERE i.id = integration_webhooks.integration_id)', 'EXISTS (SELECT 1 FROM public.integrations i WHERE i.id = integration_webhooks.integration_id)'),
  ('public', 'integration_sync_log', 'rule: via integration', 'EXISTS (SELECT 1 FROM public.integrations i WHERE i.id = integration_sync_log.integration_id)', 'EXISTS (SELECT 1 FROM public.integrations i WHERE i.id = integration_sync_log.integration_id)'),
  ('public', 'external_item_mappings', 'rule: via integration', 'EXISTS (SELECT 1 FROM public.integrations i WHERE i.id = external_item_mappings.integration_id)', 'EXISTS (SELECT 1 FROM public.integrations i WHERE i.id = external_item_mappings.integration_id)'),
  ('public', 'analytics_dashboards', 'rule: creator''s organisation',
     '((analytics_dashboards.created_by IN (SELECT public.auth_user_colleague_ids())) OR (analytics_dashboards.created_by IN (SELECT u.auth_user_id FROM public.users u WHERE u.id IN (SELECT public.auth_user_colleague_ids()))) OR (analytics_dashboards.created_by = auth.uid()) OR (analytics_dashboards.created_by = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))',
     '((analytics_dashboards.created_by IN (SELECT public.auth_user_colleague_ids())) OR (analytics_dashboards.created_by IN (SELECT u.auth_user_id FROM public.users u WHERE u.id IN (SELECT public.auth_user_colleague_ids()))) OR (analytics_dashboards.created_by = auth.uid()) OR (analytics_dashboards.created_by = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())))'),
  ('public', 'analytics_widgets', 'rule: via dashboard', 'EXISTS (SELECT 1 FROM public.analytics_dashboards d WHERE d.id = analytics_widgets.dashboard_id)', 'EXISTS (SELECT 1 FROM public.analytics_dashboards d WHERE d.id = analytics_widgets.dashboard_id)'),
  -- not used by any app page → no client access
  ('public', 'audit_log', 'no client access', NULL, NULL),
  ('public', 'permission_categories', 'no client access', NULL, NULL),
  ('public', 'role_permission_sets', 'no client access', NULL, NULL),
  ('public', 'report_categories', 'no client access', NULL, NULL),
  ('public', 'report_definitions', 'no client access', NULL, NULL),
  ('public', 'report_executions', 'no client access', NULL, NULL),
  ('public', 'report_favorites', 'no client access', NULL, NULL),
  ('public', 'report_schedules', 'no client access', NULL, NULL),
  ('public', 'report_shares', 'no client access', NULL, NULL),
  ('public', 'scheduled_reports', 'no client access', NULL, NULL),
  ('sim', 'api_keys', 'no client access', NULL, NULL),
  ('sim', 'api_usage_logs', 'no client access', NULL, NULL),
  ('sim', 'beta_surveys', 'no client access', NULL, NULL),
  ('sim', 'bulk_invitations', 'no client access', NULL, NULL),
  ('sim', 'corporate_analytics', 'no client access', NULL, NULL),
  ('sim', 'corporate_licenses', 'no client access', NULL, NULL),
  ('sim', 'practice_rms_templates', 'no client access', NULL, NULL),
  -- Simulator mandates: the learner's own run, or the run's practice project
  ('sim', 'project_mandates', 'rule: via own simulation run',
     'EXISTS (SELECT 1 FROM sim.simulation_runs r WHERE r.id = project_mandates.simulation_run_id AND (r.user_id = auth.uid() OR r.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())))',
     'EXISTS (SELECT 1 FROM sim.simulation_runs r WHERE r.id = project_mandates.simulation_run_id AND (r.user_id = auth.uid() OR r.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())))'),
  ('sim', 'mandate_deliverables', 'rule: via mandate', 'EXISTS (SELECT 1 FROM sim.project_mandates m WHERE m.id = mandate_deliverables.mandate_id)', 'EXISTS (SELECT 1 FROM sim.project_mandates m WHERE m.id = mandate_deliverables.mandate_id)'),
  ('sim', 'mandate_stakeholders', 'rule: via mandate', 'EXISTS (SELECT 1 FROM sim.project_mandates m WHERE m.id = mandate_stakeholders.mandate_id)', 'EXISTS (SELECT 1 FROM sim.project_mandates m WHERE m.id = mandate_stakeholders.mandate_id)')
) AS r(schemaname, tablename, action, read_rule, change_rule)
WHERE p.stage = 'rls-off' AND p.schemaname = r.schemaname AND p.tablename = r.tablename;

-- Summary: what v1652 will do per kind, and anything still without a rule (security stays off for those).
SELECT action, count(*) AS tables, string_agg(schemaname || '.' || tablename, ', ' ORDER BY tablename) AS which
FROM public.rls_rewrite_preview
WHERE stage = 'rls-off'
GROUP BY action
ORDER BY action;
