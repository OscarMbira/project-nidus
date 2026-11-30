-- =====================================================================================
-- v1647 — Tenant isolation, stage 3: "holds a PM / PMO role anywhere" rules (v837)
--         (v1362 plan, stage 3; owner decision Q4)
-- =====================================================================================
-- Problem (probe 2026-11-30): user_has_pm_role(auth.uid()) / user_has_pmo_role(auth.uid()) are true for a
-- Project Manager / PMO of ANY organisation, so every such person read every organisation's project briefs
-- (12) and risk / quality / communication / configuration management strategies (54 / 55 / 54 / 3) — the
-- outsider (PMO admin of another organisation) included. v1632 already fixed mandates and benefits review plans.
--
-- Fix (Q4: same access as the live record): every rule on these five tables that uses those role checks keeps
-- its PM / PMO permission flags and gets "on this project" (AND …):
--   strategies:      project_id IN (projects the reader can access)
--   project briefs:  as above; a brief with no project yet → its creator or the creator's organisation
--                    (as mandates in v1632, until stage 4 adds an organisation column)
-- Rules that already carry the scope are skipped. One rule per short transaction (cannot deadlock); each
-- saved first (stage 'v1647'; undo with SELECT public.rls_policy_restore('v1647');). Run it ON ITS OWN.
-- =====================================================================================

DO $$
DECLARE
  v_project CONSTANT TEXT := '(project_id IN (SELECT public.auth_user_accessible_project_ids()))';
  v_brief   CONSTANT TEXT :=
    '((project_id IN (SELECT public.auth_user_accessible_project_ids())) OR (project_id IS NULL AND (created_by = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()) OR public.auth_user_shares_account_with(created_by))))';
  v_row   RECORD;
  v_scope TEXT;
  v_using TEXT;
  v_check TEXT;
  v_ok    INTEGER := 0;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '30s', false);

  FOR v_row IN
    SELECT c.relname AS tablename, pol.polname AS policyname,
           pg_get_expr(pol.polqual, pol.polrelid) AS qual,
           pg_get_expr(pol.polwithcheck, pol.polrelid) AS with_check
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('project_briefs', 'risk_management_strategies', 'quality_management_strategies',
                        'communication_management_strategies', 'configuration_management_strategies')
    ORDER BY c.relname, pol.polname
  LOOP
    CONTINUE WHEN (coalesce(v_row.qual, '') || coalesce(v_row.with_check, '')) !~ '(user_has_pm_role|user_has_pmo_role)\(';
    CONTINUE WHEN (coalesce(v_row.qual, '') || coalesce(v_row.with_check, '')) LIKE '%auth_user_accessible_project_ids%';
    v_scope := CASE WHEN v_row.tablename = 'project_briefs' THEN v_brief ELSE v_project END;
    v_using := CASE WHEN v_row.qual IS NOT NULL THEN format('(%s) AND %s', v_row.qual, v_scope) END;
    v_check := CASE WHEN v_row.with_check IS NOT NULL THEN format('(%s) AND %s', v_row.with_check, v_scope) END;
    BEGIN
      PERFORM public.rls_backup_policy('v1647', 'public', v_row.tablename, v_row.policyname, 'alter', v_using, v_check);
      EXECUTE format('ALTER POLICY %I ON public.%I%s%s', v_row.policyname, v_row.tablename,
        CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
        CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
      v_ok := v_ok + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'v1647: % · % refused: %', v_row.tablename, v_row.policyname, SQLERRM;
    END;
    COMMIT;
  END LOOP;
  RAISE NOTICE 'v1647: % rule(s) limited to their project', v_ok;
END $$;
