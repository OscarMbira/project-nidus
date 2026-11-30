-- =====================================================================================
-- v1658 — Tenant isolation, stage 4c: the last "admin role anywhere" rules that grant access
--         (v1362 plan, stage 4; owner decisions Q1, Q4)
-- =====================================================================================
-- From the stage 2 "manual" list (tables without a project / organisation column), these rules join users
-- correctly and so DO grant access to an admin of ANY organisation:
--   accounts                        accounts_methodology_update_admin_only — pmo_admin / account_owner / system_admin /
--                                   super_admin anywhere could UPDATE ANY organisation's accounts row (the rule limits
--                                   rows, not columns)                    → only organisations the reader is a PMO admin of
--   gdpr_export_registry (+ sim)    platform-wide list of tables holding personal data; any PMO admin could change it
--                                                                          → Admin app only (Q1)
--   plan_approvals / plan_distribution  pmo_admin / System Admin anywhere could update approvals / add distributions on
--                                   any organisation's plans               → plan on a project the reader can access
--                                                                            (own approval / own distribution stays visible)
--   quality_activity_actions / quality_activity_records  'PMO Admin' anywhere could read them
--                                                                          → the review's / inspection's project is
--                                                                            accessible, or assigned to / created by the reader
-- Each rule keeps its condition and gets the scope (AND …); the GDPR registries' admin rules become false.
-- Not changed (do not leak): rules comparing user_roles.user_id with auth.uid() — user_roles.user_id is the
-- public.users id, so they never match (Simulator scenarios / stakeholder roles, PMO industry templates, audit
-- trails, session logs, workflows); they are broken, not open — follow-up.
-- One rule per short transaction; each saved first (stage 'v1658'; undo: SELECT public.rls_policy_restore('v1658');).
-- Run it ON ITS OWN (one statement).
-- =====================================================================================

DO $$
DECLARE
  v_me CONSTANT TEXT := '(SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())';
  v_acc CONSTANT TEXT := '(SELECT public.auth_user_accessible_project_ids())';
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
    WHERE pol.polpermissive
      AND ((n.nspname = 'public' AND c.relname = 'accounts' AND pol.polname = 'accounts_methodology_update_admin_only')
        OR (n.nspname = 'public' AND c.relname = 'gdpr_export_registry' AND pol.polname = 'policy_gdpr_export_registry_admin_write')
        OR (n.nspname = 'sim' AND c.relname = 'practice_gdpr_export_registry' AND pol.polname = 'policy_sim_gdpr_export_registry_admin_write')
        OR (n.nspname = 'public' AND c.relname IN ('plan_approvals', 'plan_distribution', 'quality_activity_actions', 'quality_activity_records')))
    ORDER BY n.nspname, c.relname, pol.polname
  LOOP
    v_false := v_row.tablename IN ('gdpr_export_registry', 'practice_gdpr_export_registry');
    v_scope := CASE v_row.tablename
      WHEN 'accounts' THEN '(accounts.id IN (SELECT public.auth_user_pmo_admin_account_ids()))'
      WHEN 'plan_approvals' THEN format(
        '((plan_approvals.approver_id = %1$s) OR ((plan_approvals.plan_type)::text = ''project_plan'' AND EXISTS (SELECT 1 FROM public.project_plans pp WHERE pp.id = plan_approvals.plan_id AND pp.project_id IN %2$s)) OR ((plan_approvals.plan_type)::text = ''stage_plan'' AND EXISTS (SELECT 1 FROM public.stage_plans sp WHERE sp.id = plan_approvals.plan_id AND sp.project_id IN %2$s)))', v_me, v_acc)
      WHEN 'plan_distribution' THEN format(
        '((plan_distribution.recipient_id = %1$s) OR ((plan_distribution.plan_type)::text = ''project_plan'' AND EXISTS (SELECT 1 FROM public.project_plans pp WHERE pp.id = plan_distribution.plan_id AND pp.project_id IN %2$s)) OR ((plan_distribution.plan_type)::text = ''stage_plan'' AND EXISTS (SELECT 1 FROM public.stage_plans sp WHERE sp.id = plan_distribution.plan_id AND sp.project_id IN %2$s)))', v_me, v_acc)
      WHEN 'quality_activity_actions' THEN format(
        '((quality_activity_actions.assigned_to_id = auth.uid()) OR (quality_activity_actions.created_by = auth.uid()) OR (quality_activity_actions.created_by = %1$s) OR ((quality_activity_actions.activity_type)::text = ''review'' AND EXISTS (SELECT 1 FROM public.quality_reviews qr WHERE qr.id = quality_activity_actions.activity_id AND qr.project_id IN %2$s)) OR ((quality_activity_actions.activity_type)::text = ''inspection'' AND EXISTS (SELECT 1 FROM public.quality_inspections qi WHERE qi.id = quality_activity_actions.activity_id AND qi.project_id IN %2$s)))', v_me, v_acc)
      WHEN 'quality_activity_records' THEN format(
        '((quality_activity_records.created_by = auth.uid()) OR (quality_activity_records.created_by = %1$s) OR ((quality_activity_records.activity_type)::text = ''review'' AND EXISTS (SELECT 1 FROM public.quality_reviews qr WHERE qr.id = quality_activity_records.activity_id AND qr.project_id IN %2$s)) OR ((quality_activity_records.activity_type)::text = ''inspection'' AND EXISTS (SELECT 1 FROM public.quality_inspections qi WHERE qi.id = quality_activity_records.activity_id AND qi.project_id IN %2$s)))', v_me, v_acc)
    END;
    -- already changed by this file (re-run): it saved a backup of the rule
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.rls_policy_backups b
                          WHERE b.stage = 'v1658' AND b.restored_at IS NULL AND b.schemaname = v_row.schemaname
                            AND b.tablename = v_row.tablename AND b.policyname = v_row.policyname);

    IF v_false THEN
      v_using := CASE WHEN v_row.polcmd <> 'a' THEN 'false' END;
      v_check := CASE WHEN v_row.polcmd IN ('a', 'w', '*') THEN 'false' END;
    ELSE
      v_using := CASE WHEN v_row.polcmd <> 'a' THEN format('(%s) AND %s', coalesce(v_row.qual, 'true'), v_scope) END;
      v_check := CASE WHEN v_row.polcmd IN ('a', 'w', '*') AND (v_row.with_check IS NOT NULL OR v_row.polcmd = 'a')
                      THEN format('(%s) AND %s', coalesce(v_row.with_check, 'true'), v_scope) END;
    END IF;

    BEGIN
      PERFORM public.rls_backup_policy('v1658', v_row.schemaname, v_row.tablename, v_row.policyname, 'alter', v_using, v_check);
      EXECUTE format('ALTER POLICY %I ON %I.%I%s%s', v_row.policyname, v_row.schemaname, v_row.tablename,
        CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
        CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'v1658: %.% · % refused: %', v_row.schemaname, v_row.tablename, v_row.policyname, SQLERRM;
    END;
    COMMIT;
  END LOOP;
END $$;
