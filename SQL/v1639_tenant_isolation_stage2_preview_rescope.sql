-- =====================================================================================
-- v1639 — Tenant isolation, stage 2 preview, part 4: better scopes for tables without a project /
--         organisation column (v1362 plan, stage 2)
-- =====================================================================================
-- Run after v1638. Changes NO access rule. Review of v1638's proposal (CSV Files/stage2_preview_full.csv):
--   * "via person" used whatever column pointed at a person (deleted_by, assigned_to, approver_id,
--     created_by) — wrong for child records and for system tables;
--   * the system-table rule ran after the foreign-key pass, so help / permissions / security / MFA policy
--     tables were scoped "via person" instead of Admin-app-only;
--   * PMO configuration lists (project statuses / types, expense categories) were scoped "via person";
--   * two parents were picked through an optional link (stage plan milestones / products → work_packages).
-- This recomputes the scope of every staged rule whose table has no project / organisation column:
--   1. Admin app only (owner decision Q1) — FIRST, overrides foreign keys: system tables, help and tours,
--      permissions / methodologies, security / encryption / MFA policy / admin settings tables, and the
--      platform-wide feedback tables (surveys, feature requests, improvement backlog, support tickets,
--      user feedback). The customer-side admin check becomes false; the rules' other branches (own rows,
--      published rows) stay.
--   2. Stage 4 (owner decision Q2, add an organisation column): PMO configuration lists that customers
--      edit — project statuses / types, assignment roles, expense categories, timesheet lists, constraint
--      categories, PMO industry templates, system settings, record pending changes — left manual.
--   3. Parent row (required foreign keys preferred), up to TWO levels: the admin check becomes "an admin
--      of the parent's (or grandparent's) project / organisation".
--   4. Person, only on personal tables and only through a user_id-type column: "an admin of an organisation
--      that person belongs to".
--   5. Anything else: manual.
--
-- Part 1 of 2 (split so each part stays well inside the SQL editor's time limit); then run v1640.
-- =====================================================================================

SET statement_timeout = '60s';

-- Start again from v1636's state for rows without a project / organisation column on their own table
-- (their v1636 scope was NULL; v1638 filled it in).
WITH own_cols AS (
  SELECT r.id,
         EXISTS (SELECT 1 FROM pg_attribute a
                 WHERE a.attrelid = format('%I.%I', r.schemaname, r.tablename)::regclass
                   AND a.attname IN ('project_id', 'practice_project_id', 'account_id', 'organisation_id')
                   AND NOT a.attisdropped) AS has_own
  FROM public.rls_rewrite_preview r
  WHERE r.stage = 'stage2-inline'
)
UPDATE public.rls_rewrite_preview r
SET scoped = NULL
FROM own_cols o
WHERE r.id = o.id
  AND (NOT o.has_own
       OR (r.schemaname = 'public' AND r.tablename = 'accounts'));  -- accounts: its own id is the organisation

-- 1. Admin app only
UPDATE public.rls_rewrite_preview
SET scoped = 'false'
WHERE stage = 'stage2-inline' AND scoped IS NULL
  AND schemaname = 'public'
  AND tablename IN ('countries', 'currencies', 'languages', 'methodologies', 'permissions', 'role_permissions',
                    'help_articles', 'help_categories', 'help_feedback', 'guided_tours', 'database_tables',
                    'email_templates', 'encryption_keys', 'encryption_audit_logs', 'encrypted_fields',
                    'security_alerts', 'security_events', 'security_incidents', 'security_vulnerabilities',
                    'threat_intelligence', 'penetration_test_reports', 'admin_activity_log', 'admin_system_settings',
                    'audit_settings', 'audit_trail_retention', 'mfa_policies', 'error_logs',
                    'surveys', 'survey_questions', 'feature_requests', 'improvement_backlog', 'support_tickets',
                    'support_ticket_attachments', 'support_ticket_comments', 'user_feedback', 'platform_subscriptions');
UPDATE public.rls_rewrite_preview
SET scoped = 'false'
WHERE stage = 'stage2-inline' AND scoped IS NULL AND schemaname = 'sim' AND tablename IN ('languages');

-- 3. Parent / grandparent (2. Stage 4 tables are excluded here and stay manual)
WITH targets AS MATERIALIZED (
  SELECT r.id, r.schemaname, r.tablename, format('%I.%I', r.schemaname, r.tablename)::regclass AS rel
  FROM public.rls_rewrite_preview r
  WHERE r.stage = 'stage2-inline' AND r.scoped IS NULL
    AND NOT (r.schemaname = 'public' AND r.tablename IN (
      'accounts', 'project_statuses', 'project_types', 'assignment_roles', 'expense_categories',
      'timesheet_work_categories', 'timesheet_overtime_types', 'timesheet_entry_approve_reasons',
      'timesheet_entry_reject_reasons', 'constraint_categories', 'system_settings', 'record_pending_changes',
      'pmo_industry_templates', 'pmo_industry_template_activities', 'pmo_industry_template_deliverables',
      'pmo_industry_template_milestones', 'pmo_industry_template_phases', 'pmo_industry_template_risks',
      'pmo_industry_template_roles', 'team_functional_roles'))
    AND NOT (r.schemaname = 'sim' AND r.tablename IN ('constraint_categories', 'expense_categories'))
),
fks AS (
  -- single-column foreign keys: table → referenced table / column, required or not
  SELECT con.conrelid AS rel, ca.attname AS col, ca.attnotnull AS required,
         con.confrelid AS prel, pn.nspname AS p_schema, pc.relname AS p_table, pa.attname AS p_col
  FROM pg_constraint con
  JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = con.conkey[1]
  JOIN pg_class pc ON pc.oid = con.confrelid
  JOIN pg_namespace pn ON pn.oid = pc.relnamespace
  JOIN pg_attribute pa ON pa.attrelid = con.confrelid AND pa.attnum = con.confkey[1]
  WHERE con.contype = 'f' AND array_length(con.conkey, 1) = 1
    -- only keys of the staged tables and of their parents (not the whole database)
    AND (con.conrelid IN (SELECT rel FROM targets)
         OR con.conrelid IN (SELECT c2.confrelid FROM pg_constraint c2 WHERE c2.contype = 'f' AND c2.conrelid IN (SELECT rel FROM targets)))
),
scope_of AS (
  -- what a table offers as a scope, as SQL over alias "x"
  SELECT c.oid AS rel,
    nullif(concat_ws(' OR ',
      CASE WHEN n.nspname = 'public' AND c.relname = 'projects' THEN 'x.id IN (SELECT public.auth_user_pmo_admin_project_ids())' END,
      CASE WHEN n.nspname = 'sim' AND c.relname = 'practice_projects' THEN 'x.id IN (SELECT sim.auth_pmo_admin_practice_project_ids())' END,
      CASE WHEN n.nspname = 'public' AND c.relname = 'accounts' THEN 'x.id IN (SELECT public.auth_user_pmo_admin_account_ids())' END,
      CASE WHEN n.nspname = 'public' AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'project_id' AND NOT a.attisdropped)
           THEN 'x.project_id IN (SELECT public.auth_user_pmo_admin_project_ids())' END,
      CASE WHEN EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'practice_project_id' AND NOT a.attisdropped)
           THEN 'x.practice_project_id IN (SELECT sim.auth_pmo_admin_practice_project_ids())' END,
      (SELECT format('x.%I IN (SELECT public.auth_user_pmo_admin_account_ids())', a.attname) FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attname IN ('account_id', 'organisation_id') AND NOT a.attisdropped LIMIT 1)
    ), '') AS expr
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'sim') AND c.relkind IN ('r', 'p')
    AND c.oid IN (SELECT prel FROM fks)
),
one_level AS (
  SELECT t.id, 1 AS lvl, (NOT f.required)::int AS opt,
         format('EXISTS (SELECT 1 FROM %I.%I x WHERE x.%I = %I.%I.%I AND (%s))',
                f.p_schema, f.p_table, f.p_col, t.schemaname, t.tablename, f.col, s.expr) AS scoped
  FROM targets t
  JOIN fks f ON f.rel = t.rel
  JOIN scope_of s ON s.rel = f.prel AND s.expr IS NOT NULL
  WHERE NOT (f.p_schema = 'public' AND f.p_table = 'users')  -- people only through step 4
),
two_level AS (
  SELECT t.id, 2 AS lvl, (NOT f1.required)::int + (NOT f2.required)::int AS opt,
         format('EXISTS (SELECT 1 FROM %I.%I y JOIN %I.%I x ON x.%I = y.%I WHERE y.%I = %I.%I.%I AND (%s))',
                f1.p_schema, f1.p_table, f2.p_schema, f2.p_table, f2.p_col, f2.col,
                f1.p_col, t.schemaname, t.tablename, f1.col, s.expr) AS scoped
  FROM targets t
  JOIN fks f1 ON f1.rel = t.rel
  JOIN scope_of s1 ON s1.rel = f1.prel AND s1.expr IS NULL
  JOIN fks f2 ON f2.rel = f1.prel
  JOIN scope_of s ON s.rel = f2.prel AND s.expr IS NOT NULL
  WHERE f1.p_schema IN ('public', 'sim') AND NOT (f1.p_schema = 'public' AND f1.p_table = 'users')
),
best AS (
  SELECT DISTINCT ON (id) id, scoped
  FROM (SELECT * FROM one_level UNION ALL SELECT * FROM two_level) c
  ORDER BY id, lvl, opt, scoped
)
UPDATE public.rls_rewrite_preview r
SET scoped = b.scoped
FROM best b
WHERE r.id = b.id;

-- Part 2 (personal tables, proposed text, listing): SQL/v1640_tenant_isolation_stage2_preview_rescope_show.sql
SELECT action IS NULL AS not_computed_yet, count(*) FROM public.rls_rewrite_preview WHERE stage = 'stage2-inline' AND scoped IS NOT NULL GROUP BY 1;
