-- =====================================================================================
-- v1648 — Tenant isolation, stage 3: every remaining permissive rule on project_briefs
--         (v1362 plan, stage 3 follow-up)
-- =====================================================================================
-- After v1647 the strategies tables were closed, but every persona — the outsider and a Team Member with no
-- PM / PMO role included — still read all 12 project briefs: another permissive rule on public.project_briefs
-- does not ask who the reader is.
-- Fix: every PERMISSIVE rule on project_briefs (all commands) that does not yet carry the brief scope gets it
-- (AND …) — on the brief's project, or for a brief with no project yet, its creator or the creator's
-- organisation (as v1632 mandates / v1647). That covers all legitimate access, so nothing legitimate is lost.
-- The Planner wall (restrictive) is left alone.
-- (First run 2026-11-30 skipped every rule that merely mentioned project access, so a rule with an extra open
-- branch stayed; the skip now only matches this file's own scope. Safe to re-run.)
-- One rule per short transaction; each saved first (stage 'v1648'; undo with
-- SELECT public.rls_policy_restore('v1648');). Run it ON ITS OWN.
-- =====================================================================================

DO $$
DECLARE
  v_brief CONSTANT TEXT :=
    '((project_id IN (SELECT public.auth_user_accessible_project_ids())) OR (project_id IS NULL AND (created_by = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()) OR public.auth_user_shares_account_with(created_by))))';
  v_row   RECORD;
  v_using TEXT;
  v_check TEXT;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '30s', false);

  FOR v_row IN
    SELECT pol.polname AS policyname, pol.polcmd,
           pg_get_expr(pol.polqual, pol.polrelid) AS qual,
           pg_get_expr(pol.polwithcheck, pol.polrelid) AS with_check
    FROM pg_policy pol
    WHERE pol.polrelid = 'public.project_briefs'::regclass AND pol.polpermissive
    ORDER BY pol.polname
  LOOP
    -- Skip only rules that already end with THIS scope (a rule can mention project access and still have a
    -- wider OR branch — the first run skipped such a rule and the leak stayed).
    CONTINUE WHEN (coalesce(v_row.qual, '') || coalesce(v_row.with_check, '')) LIKE '%auth_user_shares_account_with(created_by)%';
    -- USING exists for SELECT / UPDATE / DELETE / ALL; WITH CHECK for INSERT / UPDATE / ALL
    v_using := CASE WHEN v_row.polcmd <> 'a' THEN format('(%s) AND %s', coalesce(v_row.qual, 'true'), v_brief) END;
    v_check := CASE WHEN v_row.polcmd IN ('a', 'w', '*') AND v_row.with_check IS NOT NULL
                    THEN format('(%s) AND %s', v_row.with_check, v_brief)
                    WHEN v_row.polcmd = 'a' THEN format('(%s) AND %s', coalesce(v_row.with_check, 'true'), v_brief) END;
    BEGIN
      PERFORM public.rls_backup_policy('v1648', 'public', 'project_briefs', v_row.policyname, 'alter', v_using, v_check);
      EXECUTE format('ALTER POLICY %I ON public.project_briefs%s%s', v_row.policyname,
        CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
        CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
      RAISE NOTICE 'v1648: % scoped', v_row.policyname;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'v1648: % refused: %', v_row.policyname, SQLERRM;
    END;
    COMMIT;
  END LOOP;
END $$;
