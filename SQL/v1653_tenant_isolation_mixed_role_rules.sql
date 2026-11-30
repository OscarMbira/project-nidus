-- =====================================================================================
-- v1653 — Tenant isolation: the 37 mixed-role rules (v1362 plan; stage 2 "manual: check not safe")
-- =====================================================================================
-- These rules test a role held ANYWHERE together with other roles (project_manager, pmo_manager,
-- platform_admin, account_owner, Subscription Manager, Superuser…), so stage 2 could not rewrite them
-- mechanically. Each is handled by table (owner decisions Q1, Q4); every change keeps the rule's current
-- condition and adds a scope (AND …), except the system tables:
--   system tables (countries, currencies, languages, email templates, platform subscriptions):
--       the customer-side admin rule becomes false — only the Admin app changes them (Q1)
--   email_logs (the app logs every email it sends): rows sent by the reader or people in their organisation
--   project planning tables (activity list / dependencies, milestones, schedule / scope plans, scope
--   statements, project calendars / exceptions, requirements, WBS, decisions, stage plans, product
--   descriptions, project industry plan): only projects the reader can access (Q4)
--   legacy PMO template tables: system rows (no organisation) readable, own organisation's rows
--   support tickets: the reader's own tickets (support staff work in the Admin app); comments /
--   attachments follow their ticket
-- Not changed: sim.project_template_copies / sim.project_opa_customisations inserts — already limited by
-- organisation access and run ownership.
-- One rule per short transaction; each saved first (stage 'v1653'; undo with
-- SELECT public.rls_policy_restore('v1653');). Run it ON ITS OWN (one statement).
-- =====================================================================================

DO $$
DECLARE
  v_me CONSTANT TEXT := '(SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())';
  v_row   RECORD;
  v_scope TEXT;
  v_false BOOLEAN;
  v_using TEXT;
  v_check TEXT;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '30s', false);

  FOR v_row IN
    SELECT n.nspname AS schemaname, c.relname AS tablename, pol.polname AS policyname, pol.polcmd,
           pg_get_expr(pol.polqual, pol.polrelid) AS qual, pg_get_expr(pol.polwithcheck, pol.polrelid) AS with_check
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN (VALUES
      ('public', 'countries', 'policy_countries_admin_all'), ('public', 'currencies', 'policy_currencies_admin_all'),
      ('public', 'languages', 'policy_languages_admin_all'), ('sim', 'languages', 'policy_sim_languages_admin_all'),
      ('public', 'email_templates', 'email_templates_admin_modify'),
      ('public', 'platform_subscriptions', 'policy_platform_subscriptions_admin_all'),
      ('public', 'email_logs', 'email_logs_admin_all'),
      ('public', 'activity_list', 'activity_list_select'), ('public', 'activity_dependencies', 'activity_dependencies_select'),
      ('public', 'milestones', 'milestones_select'), ('public', 'schedule_management_plans', 'schedule_management_plans_select'),
      ('public', 'scope_management_plans', 'scope_management_plans_select'), ('public', 'scope_statements', 'scope_statements_select'),
      ('public', 'project_calendars', 'project_calendars_select'), ('public', 'project_calendar_exceptions', 'project_calendar_exceptions_select'),
      ('public', 'requirements_register', 'requirements_register_select'), ('public', 'wbs_nodes', 'wbs_nodes_select'),
      ('public', 'project_decisions', 'project_decisions_select'), ('public', 'stage_plans', 'policy_stage_plans_auth_update'),
      ('public', 'product_descriptions', 'policy_product_descriptions_update'), ('public', 'project_industry_plan', 'pip_select_pmo'),
      ('public', 'pmo_legacy_document_templates', 'pldt_select_published'), ('public', 'pmo_legacy_document_templates', 'pldt_insert_pmo'),
      ('public', 'pmo_legacy_document_templates', 'pldt_update_pmo'), ('public', 'pmo_legacy_document_templates', 'pldt_delete_pmo'),
      ('public', 'pmo_legacy_structured_lists', 'plsl_select_published'), ('public', 'pmo_legacy_structured_lists', 'plsl_insert_pmo'),
      ('public', 'pmo_legacy_structured_lists', 'plsl_update_pmo'), ('public', 'pmo_legacy_structured_lists', 'plsl_delete_pmo'),
      ('public', 'support_tickets', 'Users can view their tickets'), ('public', 'support_tickets', 'Users can update their tickets'),
      ('public', 'support_ticket_attachments', 'Users can view ticket attachments'), ('public', 'support_ticket_attachments', 'Users can attach files to tickets'),
      ('public', 'support_ticket_comments', 'Users can view ticket comments'), ('public', 'support_ticket_comments', 'Users can comment on tickets')
    ) AS w(schemaname, tablename, policyname)
      ON w.schemaname = n.nspname AND w.tablename = c.relname AND w.policyname = pol.polname
    ORDER BY n.nspname, c.relname, pol.polname
  LOOP
    v_false := v_row.tablename IN ('countries', 'currencies', 'languages', 'email_templates', 'platform_subscriptions');
    v_scope := CASE
      WHEN v_row.tablename = 'email_logs' THEN
        '((email_logs.created_by = auth.uid()) OR (email_logs.created_by IN (SELECT public.auth_user_pmo_admin_colleague_auth_ids())) OR (email_logs.created_by IN (SELECT u.auth_user_id FROM public.users u WHERE u.id IN (SELECT public.auth_user_colleague_ids()))))'
      WHEN v_row.tablename IN ('pmo_legacy_document_templates', 'pmo_legacy_structured_lists') AND v_row.polcmd = 'r' THEN
        format('((%1$I.account_id IS NULL) OR (%1$I.account_id IN (SELECT public.auth_user_account_ids())))', v_row.tablename)
      WHEN v_row.tablename IN ('pmo_legacy_document_templates', 'pmo_legacy_structured_lists') THEN
        format('(%I.account_id IN (SELECT public.auth_user_account_ids()))', v_row.tablename)
      WHEN v_row.tablename = 'support_tickets' THEN
        format('((support_tickets.user_id = auth.uid()) OR (support_tickets.user_id = %1$s) OR (support_tickets.created_by = auth.uid()) OR (support_tickets.created_by = %1$s))', v_me)
      WHEN v_row.tablename IN ('support_ticket_attachments', 'support_ticket_comments') THEN
        format('(EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = %I.ticket_id))', v_row.tablename)
      ELSE
        format('(%I.%I.project_id IN (SELECT public.auth_user_accessible_project_ids()))', v_row.schemaname, v_row.tablename)
    END;
    CONTINUE WHEN NOT v_false AND (coalesce(v_row.qual, '') || coalesce(v_row.with_check, '')) LIKE '%' || left(v_scope, 60) || '%';

    IF v_false THEN
      v_using := CASE WHEN v_row.polcmd <> 'a' THEN 'false' END;
      v_check := CASE WHEN v_row.polcmd IN ('a', 'w', '*') THEN 'false' END;
    ELSE
      v_using := CASE WHEN v_row.polcmd <> 'a' THEN format('(%s) AND %s', coalesce(v_row.qual, 'true'), v_scope) END;
      v_check := CASE WHEN v_row.polcmd IN ('a', 'w', '*') AND (v_row.with_check IS NOT NULL OR v_row.polcmd = 'a')
                      THEN format('(%s) AND %s', coalesce(v_row.with_check, 'true'), v_scope) END;
    END IF;

    BEGIN
      PERFORM public.rls_backup_policy('v1653', v_row.schemaname, v_row.tablename, v_row.policyname, 'alter', v_using, v_check);
      EXECUTE format('ALTER POLICY %I ON %I.%I%s%s', v_row.policyname, v_row.schemaname, v_row.tablename,
        CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
        CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
      RAISE NOTICE 'v1653: %.% · % done', v_row.schemaname, v_row.tablename, v_row.policyname;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'v1653: %.% · % refused: %', v_row.schemaname, v_row.tablename, v_row.policyname, SQLERRM;
    END;
    COMMIT;
  END LOOP;
END $$;
