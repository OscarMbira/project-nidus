-- =====================================================================================
-- v1646 — Tenant isolation, stage 2b: the last read rules leaking on user_roles / form_templates
--         (v1362 plan, stage 2b follow-up; v1645 listing 2026-11-30)
-- =====================================================================================
-- After v1644 a user of another organisation still read 15 other-organisation rows of public.user_roles and
-- 67 of public.form_templates. v1645 showed the extra permissive rules next to the ones v1644 fixed:
--   form_templates  policy_form_templates_select_authenticated  (is_active = true) OR …   — every active
--                                                               template of every organisation
--   user_roles      policy_user_roles_select_own, user_roles_select — own-roles rules with a wider branch
-- Fix: each gets the same scope v1643 / v1644 gave the table's main rule (AND …). That scope already
-- includes the reader's own roles / own organisation's templates and system templates, so legitimate access
-- is kept. Rules that already carry the scope are skipped.
--
-- One rule per short transaction (cannot deadlock); each saved first (stage 'v1646'; undo with
-- SELECT public.rls_policy_restore('v1646');). Run it ON ITS OWN (one statement).
-- =====================================================================================

DO $$
DECLARE
  v_user_roles CONSTANT TEXT :=
    '((user_roles.user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())) OR (user_roles.project_id IN (SELECT public.auth_user_accessible_project_ids())) OR ((user_roles.project_id IS NULL) AND (user_roles.user_id IN (SELECT public.auth_user_colleague_ids()))))';
  v_templates CONSTANT TEXT :=
    '((form_templates.account_id IS NULL) OR (form_templates.account_id IN (SELECT public.auth_user_account_ids())))';
  v_row   RECORD;
  v_scope TEXT;
  v_using TEXT;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '30s', false);

  FOR v_row IN
    SELECT c.relname AS tablename, pol.polname AS policyname, pg_get_expr(pol.polqual, pol.polrelid) AS qual
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND ((c.relname = 'form_templates' AND pol.polname = 'policy_form_templates_select_authenticated')
        OR (c.relname = 'user_roles' AND pol.polname IN ('policy_user_roles_select_own', 'user_roles_select')))
    ORDER BY c.relname, pol.polname
  LOOP
    v_scope := CASE v_row.tablename WHEN 'user_roles' THEN v_user_roles ELSE v_templates END;
    CONTINUE WHEN v_row.qual LIKE '%auth_user_colleague_ids%' OR v_row.qual LIKE '%auth_user_account_ids%';
    v_using := format('(%s) AND %s', coalesce(v_row.qual, 'true'), v_scope);
    BEGIN
      PERFORM public.rls_backup_policy('v1646', 'public', v_row.tablename, v_row.policyname, 'alter', v_using, NULL);
      EXECUTE format('ALTER POLICY %I ON public.%I USING (%s)', v_row.policyname, v_row.tablename, v_using);
      RAISE NOTICE 'v1646: % · % scoped', v_row.tablename, v_row.policyname;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'v1646: % · % refused: %', v_row.tablename, v_row.policyname, SQLERRM;
    END;
    COMMIT;
  END LOOP;
END $$;
