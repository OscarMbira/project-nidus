-- =====================================================================================
-- v1644 — Tenant isolation, stage 2b: apply the open-rule fixes staged by v1643
--         (v1362 plan, stage 2 — projectplan/v1362_tenant_isolation_rls_remediation_plan.md)
-- =====================================================================================
-- Run after v1643. Applies the staged rules in public.rls_rewrite_preview (stage 'stage2-open', 46 SELECT rules
-- that let anyone signed in — some anyone at all — read every organisation's rows): each keeps its condition
-- and gets the organisation / project scope shown in v1643's preview.
--
-- One rule per short transaction (never more than one table lock; cannot deadlock — v1641 lesson):
--   * each rule saved first (stage 'v1644'; undo with SELECT public.rls_policy_restore('v1644');)
--   * each waits at most 5 s for its table; a refused rule stays unchanged, its staging row says 'failed: …'
--   * applied rules are marked 'applied: …' — running this again only picks up what is left.
-- Run it ON ITS OWN (one statement). Result:
--   SELECT action, count(*) FROM public.rls_rewrite_preview WHERE stage = 'stage2-open' GROUP BY 1;
-- =====================================================================================

DO $$
DECLARE
  v_row  RECORD;
  v_ok   INTEGER := 0;
  v_fail INTEGER := 0;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '30s', false);

  FOR v_row IN
    SELECT id, schemaname, tablename, policyname, new_using, new_check, action
    FROM public.rls_rewrite_preview
    WHERE stage = 'stage2-open' AND (action LIKE 'rewrite%' OR action LIKE 'failed:%')
    ORDER BY schemaname, tablename, policyname
  LOOP
    BEGIN
      PERFORM public.rls_backup_policy('v1644', v_row.schemaname, v_row.tablename, v_row.policyname, 'alter',
                                       v_row.new_using, v_row.new_check);
      EXECUTE format('ALTER POLICY %I ON %I.%I%s%s', v_row.policyname, v_row.schemaname, v_row.tablename,
        CASE WHEN v_row.new_using IS NOT NULL THEN format(' USING (%s)', v_row.new_using) ELSE '' END,
        CASE WHEN v_row.new_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_row.new_check) ELSE '' END);
      UPDATE public.rls_rewrite_preview
      SET action = 'applied: ' || regexp_replace(v_row.action, '^failed:.*$', 'rewrite (retry)')
      WHERE id = v_row.id;
      v_ok := v_ok + 1;
    EXCEPTION WHEN OTHERS THEN
      -- this rule's backup row and change are rolled back; record why and go on
      UPDATE public.rls_rewrite_preview SET action = 'failed: ' || left(SQLERRM, 200) WHERE id = v_row.id;
      v_fail := v_fail + 1;
    END;
    COMMIT;  -- release this table's lock before the next rule
  END LOOP;

  RAISE NOTICE 'v1644: % applied, % refused (see the check in the v1644 header)', v_ok, v_fail;
END $$;
