-- =====================================================================================
-- v1659 — Tenant isolation: make the never-matching "admin anywhere" rules explicitly false
--         (v1362 plan, stage 4 follow-up; owner decision Q1)
-- =====================================================================================
-- These rules test "holds an admin role anywhere" but compare user_roles.user_id (a public.users id) with
-- auth.uid() (a sign-in id), so they never match anyone today — nobody gains access through them. If the id
-- comparison were ever corrected, they would grant an admin of ANY organisation access to platform content.
-- They cover platform-level content that the Admin app (service role) maintains, so each becomes an explicit
-- false (Q1). Nothing changes for users today.
--   sim.scenarios                      scenarios_insert_admin, scenarios_update_admin
--   sim.stakeholder_roles              sim_stakeholder_roles_admin_all / _insert / _update / _delete
--   pmo_industry_templates             pit_select_pmo, pit_insert_pmo, pit_update_pmo, pit_delete_pmo
--   pmo_industry_template_* (6)        *_write_pmo (the "published templates are readable" rules stay)
--   audit_trails, session_logs, workflows   *_admin_all
-- One rule per short transaction; each saved first (stage 'v1659'; undo: SELECT public.rls_policy_restore('v1659');).
-- Run it ON ITS OWN (one statement).
-- =====================================================================================

DO $$
DECLARE
  v_row RECORD;
  v_using TEXT;
  v_check TEXT;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '30s', false);

  FOR v_row IN
    SELECT n.nspname AS schemaname, c.relname AS tablename, pol.polname AS policyname, pol.polcmd
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN (VALUES
      ('sim', 'scenarios', 'scenarios_insert_admin'), ('sim', 'scenarios', 'scenarios_update_admin'),
      ('sim', 'stakeholder_roles', 'sim_stakeholder_roles_admin_all'),
      ('sim', 'stakeholder_roles', 'sim_stakeholder_roles_admin_insert_policy'),
      ('sim', 'stakeholder_roles', 'sim_stakeholder_roles_admin_update_policy'),
      ('sim', 'stakeholder_roles', 'sim_stakeholder_roles_admin_delete_policy'),
      ('public', 'pmo_industry_templates', 'pit_select_pmo'), ('public', 'pmo_industry_templates', 'pit_insert_pmo'),
      ('public', 'pmo_industry_templates', 'pit_update_pmo'), ('public', 'pmo_industry_templates', 'pit_delete_pmo'),
      ('public', 'pmo_industry_template_activities', 'pita_write_pmo'),
      ('public', 'pmo_industry_template_deliverables', 'pitd_write_pmo'),
      ('public', 'pmo_industry_template_milestones', 'pitm_write_pmo'),
      ('public', 'pmo_industry_template_phases', 'pitp_write_pmo'),
      ('public', 'pmo_industry_template_risks', 'pitr_write_pmo'),
      ('public', 'pmo_industry_template_roles', 'pitroles_write_pmo'),
      ('public', 'audit_trails', 'policy_audit_trails_admin_all'),
      ('public', 'session_logs', 'policy_session_logs_admin_all'),
      ('public', 'workflows', 'policy_workflows_admin_all')
    ) AS w(schemaname, tablename, policyname)
      ON w.schemaname = n.nspname AND w.tablename = c.relname AND w.policyname = pol.polname
    ORDER BY 1, 2, 3
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.rls_policy_backups b
                          WHERE b.stage = 'v1659' AND b.restored_at IS NULL AND b.schemaname = v_row.schemaname
                            AND b.tablename = v_row.tablename AND b.policyname = v_row.policyname);
    v_using := CASE WHEN v_row.polcmd <> 'a' THEN 'false' END;
    v_check := CASE WHEN v_row.polcmd IN ('a', 'w', '*') THEN 'false' END;
    BEGIN
      PERFORM public.rls_backup_policy('v1659', v_row.schemaname, v_row.tablename, v_row.policyname, 'alter', v_using, v_check);
      EXECUTE format('ALTER POLICY %I ON %I.%I%s%s', v_row.policyname, v_row.schemaname, v_row.tablename,
        CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
        CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'v1659: %.% · % refused: %', v_row.schemaname, v_row.tablename, v_row.policyname, SQLERRM;
    END;
    COMMIT;
  END LOOP;
END $$;
