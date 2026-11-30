-- =====================================================================================
-- v1630 — Tenant isolation, stage 1: worst first (v1362 plan, stage 1; v1360 F30 / F31)
-- =====================================================================================
-- Run after v1629 (backups table, restore function, helpers).
--
-- Owner decisions 2026-11-30 (projectprd/v1362_tenant_isolation_rls_remediation_PRD.md): a PMO admin
-- sees only their own organisation's records; no anonymous read of organisation rows (Q3); every change
-- saved first so SELECT public.rls_policy_restore('v1630') puts it all back (Q6).
--
-- What it changes (one transaction; every affected table locked first, in name order, 15 s lock timeout):
--   A. Every live rule still using the unscoped PMO check on a table that records its project /
--      organisation (the "rewrite" rows of the v1627 preview, recomputed now from the live database):
--        is_pmo_admin_user() / sim.is_pmo_admin_user() / is_user_pmo_admin(auth.uid())  →
--          public table, project + organisation column: (…_of_project(t.project_id) OR …_of_account(t.<org>))
--          public table, project column:                 public.auth_user_is_pmo_admin_of_project(t.project_id)
--          sim table, practice project (+ organisation): sim.auth_is_pmo_admin_of_practice_project(t.practice_project_id)
--                                                        (OR public.auth_user_is_pmo_admin_of_account(t.<org>))
--          organisation column only:                     public.auth_user_is_pmo_admin_of_account(t.<org>)
--      Rules on tables without such a column are left for stage 4.
--   B. Anonymous read: drop public.stakeholders "stakeholders_anon_select"; public.roles rules limited to
--      system roles (no organisation) or the reader's own organisation's roles.
--   C. Simulator rules that let anyone signed in change any organisation's rows (FOR ALL … true):
--      pmo_legacy_document_templates, pmo_legacy_structured_lists, record_archive_config,
--      record_authorisers, record_lifecycle_config → only people in the row's organisation.
--   D. F31: grants on the seven v794 Simulator practice change tables (their own-row rules already exist).
--
-- If the tables are busy for 15 s it stops cleanly (nothing applied); run it again.
-- =====================================================================================

BEGIN;

SET LOCAL lock_timeout = '15s';

-- Helpers used inside rules that also apply to anonymous requests must be callable by anon
-- (they return false for anonymous users).
GRANT EXECUTE ON FUNCTION public.auth_user_is_pmo_admin_of_project(UUID) TO anon;
GRANT EXECUTE ON FUNCTION sim.auth_is_pmo_admin_for_practice_owner(UUID) TO anon;

DO $$
DECLARE
  v_plan  JSONB;
  r       JSONB;
  v_tbl   TEXT;
  v_pat   CONSTANT TEXT := '(public\.|sim\.)?is_pmo_admin_user\(\)|(public\.)?is_user_pmo_admin\(auth\.uid\(\)\)';
  v_using TEXT;
  v_check TEXT;
  v_n     INTEGER := 0;
  v_pol   RECORD;
BEGIN
  -- A. plan the rewrites (same selection as the v1627 preview)
  WITH cols AS (
    SELECT table_schema, table_name,
           bool_or(column_name = 'project_id') AS has_project,
           bool_or(column_name = 'practice_project_id') AS has_practice_project,
           max(CASE WHEN column_name IN ('account_id', 'organisation_id') THEN column_name END) AS acct_col
    FROM information_schema.columns
    WHERE table_schema IN ('public', 'sim')
    GROUP BY table_schema, table_name
  ),
  pol AS (
    SELECT p.schemaname, p.tablename, p.policyname, p.cmd, p.permissive, p.roles::text[] AS roles,
           p.qual, p.with_check, c.has_project, c.has_practice_project, c.acct_col,
           format('%I.%I', p.schemaname, p.tablename) AS t
    FROM pg_policies p
    JOIN cols c ON c.table_schema = p.schemaname AND c.table_name = p.tablename
    WHERE p.schemaname IN ('public', 'sim')
      AND (coalesce(p.qual, '') || coalesce(p.with_check, '')) ~ '(is_pmo_admin_user\(|is_user_pmo_admin\()'
  ),
  planned AS (
    SELECT pol.*,
      CASE
        WHEN schemaname = 'public' AND has_project AND acct_col IS NOT NULL THEN
          format('(public.auth_user_is_pmo_admin_of_project(%s.project_id) OR public.auth_user_is_pmo_admin_of_account(%s.%I))', t, t, acct_col)
        WHEN schemaname = 'public' AND has_project THEN
          format('public.auth_user_is_pmo_admin_of_project(%s.project_id)', t)
        WHEN schemaname = 'sim' AND has_practice_project AND acct_col IS NOT NULL THEN
          format('(sim.auth_is_pmo_admin_of_practice_project(%s.practice_project_id) OR public.auth_user_is_pmo_admin_of_account(%s.%I))', t, t, acct_col)
        WHEN schemaname = 'sim' AND has_practice_project THEN
          format('sim.auth_is_pmo_admin_of_practice_project(%s.practice_project_id)', t)
        WHEN acct_col IS NOT NULL THEN
          format('public.auth_user_is_pmo_admin_of_account(%s.%I)', t, acct_col)
      END AS scoped
    FROM pol
  ),
  rewritten AS (
    SELECT planned.*,
      CASE WHEN qual IS NULL THEN NULL ELSE regexp_replace(qual, v_pat, scoped, 'g') END AS new_using,
      CASE WHEN with_check IS NULL THEN NULL ELSE regexp_replace(with_check, v_pat, scoped, 'g') END AS new_check
    FROM planned
    WHERE scoped IS NOT NULL
  )
  SELECT coalesce(jsonb_agg(to_jsonb(rewritten.*) ORDER BY t, policyname), '[]'::jsonb) INTO v_plan
  FROM rewritten
  WHERE (coalesce(new_using, '') || coalesce(new_check, '')) !~ '(is_pmo_admin_user\(|is_user_pmo_admin\()';

  -- Lock every table this file touches, in name order (no deadlock with app reads; v1621 lesson).
  FOR v_tbl IN
    SELECT DISTINCT x FROM (
      SELECT e->>'t' AS x FROM jsonb_array_elements(v_plan) e
      UNION SELECT 'public.roles' UNION SELECT 'public.stakeholders'
      UNION SELECT 'sim.pmo_legacy_document_templates' UNION SELECT 'sim.pmo_legacy_structured_lists'
      UNION SELECT 'sim.record_archive_config' UNION SELECT 'sim.record_authorisers'
      UNION SELECT 'sim.record_lifecycle_config'
    ) s ORDER BY x
  LOOP
    EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', v_tbl);
  END LOOP;

  -- A. apply the rewrites
  FOR r IN SELECT * FROM jsonb_array_elements(v_plan) LOOP
    INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, permissive, roles,
                                           old_using, old_check, new_using, new_check)
    VALUES ('v1630', 'alter', r->>'schemaname', r->>'tablename', r->>'policyname', r->>'cmd', r->>'permissive',
            ARRAY(SELECT jsonb_array_elements_text(r->'roles')), r->>'qual', r->>'with_check',
            r->>'new_using', r->>'new_check');
    EXECUTE format('ALTER POLICY %I ON %I.%I%s%s', r->>'policyname', r->>'schemaname', r->>'tablename',
      CASE WHEN r->>'new_using' IS NOT NULL THEN format(' USING (%s)', r->>'new_using') ELSE '' END,
      CASE WHEN r->>'new_check' IS NOT NULL THEN format(' WITH CHECK (%s)', r->>'new_check') ELSE '' END);
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'v1630 A: % PMO rule(s) limited to their own organisation', v_n;

  -- B. anonymous read of stakeholders: drop
  FOR v_pol IN SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = 'stakeholders' AND policyname = 'stakeholders_anon_select' LOOP
    INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, permissive, roles, old_using, old_check)
    VALUES ('v1630', 'drop', v_pol.schemaname, v_pol.tablename, v_pol.policyname, v_pol.cmd, v_pol.permissive, v_pol.roles::text[], v_pol.qual, v_pol.with_check);
    EXECUTE 'DROP POLICY stakeholders_anon_select ON public.stakeholders';
  END LOOP;

  -- B. roles: system roles (no organisation) or the reader's own organisation's roles
  FOR v_pol IN
    SELECT * FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'roles' AND cmd = 'SELECT'
      AND policyname IN ('roles_read_all', 'policy_roles_select_public', 'policy_roles_select_authenticated')
  LOOP
    v_using := format('((%s) AND (account_id IS NULL OR public.auth_user_belongs_to_account(account_id)))', coalesce(v_pol.qual, 'true'));
    INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, permissive, roles, old_using, old_check, new_using)
    VALUES ('v1630', 'alter', v_pol.schemaname, v_pol.tablename, v_pol.policyname, v_pol.cmd, v_pol.permissive, v_pol.roles::text[], v_pol.qual, v_pol.with_check, v_using);
    EXECUTE format('ALTER POLICY %I ON public.roles USING (%s)', v_pol.policyname, v_using);
  END LOOP;

  -- C. Simulator FOR ALL … true → people in the row's organisation
  FOR v_pol IN
    SELECT * FROM pg_policies
    WHERE schemaname = 'sim'
      AND (tablename, policyname) IN (('pmo_legacy_document_templates', 'sim_pldt_select'), ('pmo_legacy_document_templates', 'sim_pldt_write'),
                                      ('pmo_legacy_structured_lists', 'sim_plsl_select'), ('pmo_legacy_structured_lists', 'sim_plsl_write'),
                                      ('record_archive_config', 'policy_sim_archive_config'),
                                      ('record_authorisers', 'policy_sim_authorisers'),
                                      ('record_lifecycle_config', 'policy_sim_lifecycle_config'))
      AND coalesce(qual, 'true') = 'true'
  LOOP
    INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, permissive, roles, old_using, old_check, new_using, new_check)
    VALUES ('v1630', 'alter', v_pol.schemaname, v_pol.tablename, v_pol.policyname, v_pol.cmd, v_pol.permissive, v_pol.roles::text[], v_pol.qual, v_pol.with_check,
            'public.auth_user_belongs_to_account(account_id)',
            CASE WHEN v_pol.cmd IN ('ALL', 'INSERT', 'UPDATE') THEN 'public.auth_user_belongs_to_account(account_id)' END);
    EXECUTE format('ALTER POLICY %I ON sim.%I%s%s', v_pol.policyname, v_pol.tablename,
      CASE WHEN v_pol.cmd <> 'INSERT' THEN ' USING (public.auth_user_belongs_to_account(account_id))' ELSE '' END,
      CASE WHEN v_pol.cmd IN ('ALL', 'INSERT', 'UPDATE') THEN ' WITH CHECK (public.auth_user_belongs_to_account(account_id))' ELSE '' END);
  END LOOP;
END $$;

-- D. F31: Simulator practice change tables (own-row rules from v794 apply)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  sim.practice_change_board, sim.practice_change_board_members, sim.practice_change_requests,
  sim.practice_change_assessments, sim.practice_change_approvals, sim.practice_change_implementations,
  sim.practice_change_log
TO authenticated;

COMMIT;

-- Check (read-only): what stage 1 changed, and anything still using an unscoped PMO check.
SELECT 'changed by v1630' AS item, action || ' ' || schemaname AS detail, count(*) AS n
FROM public.rls_policy_backups WHERE stage = 'v1630' AND restored_at IS NULL
GROUP BY action, schemaname
UNION ALL
SELECT 'still unscoped (stage 4: no project / organisation column)', schemaname, count(*)
FROM pg_policies
WHERE schemaname IN ('public', 'sim')
  AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(is_pmo_admin_user\(|is_user_pmo_admin\()'
GROUP BY schemaname
ORDER BY 1, 2;
