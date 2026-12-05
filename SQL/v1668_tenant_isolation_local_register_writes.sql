-- =====================================================================================
-- v1668 — Tenant isolation: local register write rules ('pmo' level = PMO admin of THAT organisation;
--         Simulator registers written only into one's own organisation) (v1362 plan, stage 5 follow-up)
-- =====================================================================================
-- Insert / update rules on public.local_registers and sim.local_registers call has_local_register_scope_access(),
-- whose 'pmo' level is public.is_pmo_admin_tier(…) — an admin role held ANYWHERE. So a PMO admin of one
-- organisation could create or change PMO-level registers of another organisation.
--   public (already limited in v1665 to the reader's organisations / accessible projects) → a 'pmo' register
--     also needs account_id IN (organisations the reader is PMO admin of)
--   sim (not changed in v1665; account_id is NOT NULL) → account_id IN (the reader's organisations), and a 'pmo'
--     register account_id IN (organisations the reader is PMO admin of). Project / portfolio / programme levels
--     stay limited to the learner's own practice records, as before.
-- Each rule keeps its current text and gets one more AND. Saved first (stage 'v1668'; undo:
-- SELECT public.rls_policy_restore('v1668');).
-- =====================================================================================

SET lock_timeout = '10s';
SET statement_timeout = '60s';

DO $$
DECLARE
  v_row   RECORD;
  v_add   TEXT;
  v_using TEXT;
  v_check TEXT;
BEGIN
  FOR v_row IN
    SELECT n.nspname AS schemaname, c.relname AS tablename, pol.polname AS policyname, pol.polcmd,
           pg_get_expr(pol.polqual, pol.polrelid) AS old_using,
           pg_get_expr(pol.polwithcheck, pol.polrelid) AS old_check
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relname = 'local_registers' AND n.nspname IN ('public', 'sim')
      AND pol.polname IN ('policy_local_registers_insert', 'policy_local_registers_update',
                          'policy_sim_local_registers_insert', 'policy_sim_local_registers_update')
      AND coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '')
          NOT LIKE '%auth_user_pmo_admin_account_ids%'   -- already changed: skip (safe to re-run)
  LOOP
    v_add := format('((%1$I.local_registers.scope_level IS DISTINCT FROM ''pmo'') OR (%1$I.local_registers.account_id IN (SELECT public.auth_user_pmo_admin_account_ids())))', v_row.schemaname);
    IF v_row.schemaname = 'sim' THEN
      v_add := format('(sim.local_registers.account_id IN (SELECT public.auth_user_account_ids())) AND %s', v_add);
    END IF;
    v_using := CASE WHEN v_row.old_using IS NULL THEN NULL ELSE format('(%s) AND %s', v_row.old_using, v_add) END;
    v_check := CASE WHEN v_row.old_check IS NULL THEN NULL ELSE format('(%s) AND %s', v_row.old_check, v_add) END;

    PERFORM public.rls_backup_policy('v1668', v_row.schemaname, v_row.tablename, v_row.policyname, 'alter', v_using, v_check);
    EXECUTE format('ALTER POLICY %I ON %I.%I%s%s', v_row.policyname, v_row.schemaname, v_row.tablename,
      CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
      CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
    RAISE NOTICE 'v1668: % . % changed', v_row.schemaname, v_row.policyname;
  END LOOP;
END $$;

-- Check (read-only): the four rules now mention the PMO-admin organisation scope.
SELECT n.nspname || '.' || pol.polname AS rule,
       (coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '')) LIKE '%auth_user_pmo_admin_account_ids%' AS pmo_level_scoped
FROM pg_policy pol
JOIN pg_class c ON c.oid = pol.polrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relname = 'local_registers' AND n.nspname IN ('public', 'sim') AND pol.polcmd IN ('a', 'w')
ORDER BY 1;
