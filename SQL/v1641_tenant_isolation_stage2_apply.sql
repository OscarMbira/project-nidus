-- =====================================================================================
-- v1641 — Tenant isolation, stage 2: apply the reviewed inline admin-check rewrites
--         (v1362 plan, stage 2 — projectplan/v1362_tenant_isolation_rls_remediation_plan.md)
-- =====================================================================================
-- Run after v1639 / v1640 (preview reviewed 2026-11-30, CSV Files/stage2_preview_final.csv).
--
-- Applies exactly the staged proposal in public.rls_rewrite_preview (stage 'stage2-inline') whose action
-- starts with 'rewrite' (≈356 rules): the inline "holds an admin role anywhere" checks become
--   rewrite / rewrite (partly)  → admin of the row's own project / organisation
--   via parent / grandparent    → admin of the parent's project / organisation
--   via person                  → admin of an organisation the person belongs to (personal tables)
--   Admin app only              → false (only the Admin app changes system rows — owner decision Q1)
-- 'manual' rows are left for the next steps (stage 4 lists, mixed-role checks).
--
-- ONE RULE PER SHORT TRANSACTION. The first version locked every table up front in one transaction and
-- deadlocked (40P01) with an app request that read two of those tables in another order. Now each rule is
-- changed and committed on its own, so this never holds more than one table's lock and cannot deadlock.
--   * Each rule is saved first (stage 'v1641'; undo with SELECT public.rls_policy_restore('v1641');).
--   * Each waits at most 5 s for its table; if refused (lock timeout, invalid text) the rule stays unchanged
--     and its staging row says 'failed: <reason>'.
--   * Applied rules are marked 'applied: …' — running this file again only picks up what is left.
-- This file must be run ON ITS OWN (one statement): Postgres allows the commits inside it only then.
-- Results: SQL/v1642_tenant_isolation_stage2_apply_check.sql (read-only).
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
    WHERE stage = 'stage2-inline' AND (action LIKE 'rewrite%' OR action LIKE 'failed:%')
    ORDER BY schemaname, tablename, policyname
  LOOP
    BEGIN
      PERFORM public.rls_backup_policy('v1641', v_row.schemaname, v_row.tablename, v_row.policyname, 'alter',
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

  RAISE NOTICE 'v1641: % applied, % refused (run v1642 for the list)', v_ok, v_fail;
END $$;
