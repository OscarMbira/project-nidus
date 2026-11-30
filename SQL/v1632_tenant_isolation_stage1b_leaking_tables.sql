-- =====================================================================================
-- v1632 — Tenant isolation, stage 1b: the rules still leaking after v1630 (v1362 plan, stage 1)
-- =====================================================================================
-- Run after v1629 / v1630.
--
-- Problem (v1631 listing, 2026-11-30): after v1630 a user of another organisation still read every row of
-- risks, issues, issue registers, issue actions, benefits review plans, mandates (+ deliverables,
-- approvals), stakeholders and project memberships. The scoped rules were fine; older permissive rules
-- next to them still granted access, through a fourth kind of check the audits did not look for — an
-- inline "holds pmo_admin / System Admin anywhere" subquery on user_roles — or no check at all:
--   risks / issues           policy_*_auth_select        inline PMO check (v1018 scoped rule already there)
--   issue_registers          policy_issue_registers_auth_select   inline PMO check
--   issue_actions            policy_issue_actions_auth_select     inline PMO check (through the issue)
--   benefits_review_plans    benefits_review_plans_select_policy  inline PMO check; v837 role-only rules
--   project_mandates         policy_project_mandates_select (is_deleted = false); v837 role-only rules
--   mandate_approvals        policy_mandate_approvals_pmo_admin_all  inline PMO check, all actions
--   stakeholders             stakeholders_authenticated_select (is_deleted = false)
--   project_memberships      policy_project_memberships_auth_read (any active membership)
--
-- Fix (owner decisions Q1–Q6, projectprd/v1362…): same access for people on the project / in the
-- organisation, none for anyone else. Every change is saved first (stage 'v1632'); undo with
--   SELECT public.rls_policy_restore('v1632');
-- Mandates with no project get an organisation column in stage 4 (Q2); until then such a mandate belongs to
-- its creator's organisation (new helper auth_user_shares_account_with).
--
-- One transaction; the tables are locked first in name order; stops cleanly after 15 s if busy.
-- =====================================================================================

BEGIN;

SET LOCAL lock_timeout = '15s';

LOCK TABLE public.benefits_review_plans, public.issue_actions, public.issue_registers, public.issues,
           public.mandate_approvals, public.project_mandates, public.project_memberships, public.risks,
           public.stakeholders
IN ACCESS EXCLUSIVE MODE;

-- Helper: save one rule before it changes (used by this and later stages).
CREATE OR REPLACE FUNCTION public.rls_backup_policy(p_stage TEXT, p_schema TEXT, p_table TEXT, p_policy TEXT,
                                                    p_action TEXT, p_new_using TEXT DEFAULT NULL, p_new_check TEXT DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v RECORD;
BEGIN
  SELECT * INTO v FROM pg_policies WHERE schemaname = p_schema AND tablename = p_table AND policyname = p_policy;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;
  INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, permissive, roles,
                                         old_using, old_check, new_using, new_check)
  VALUES (p_stage, p_action, v.schemaname, v.tablename, v.policyname, v.cmd, v.permissive, v.roles::text[],
          v.qual, v.with_check, p_new_using, p_new_check);
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.rls_backup_policy(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rls_backup_policy(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- Helper: the signed-in user and the given person (public.users.id) belong to a common organisation.
CREATE OR REPLACE FUNCTION public.auth_user_shares_account_with(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH people AS (
    SELECT u.id, (u.auth_user_id = auth.uid()) AS is_me
    FROM public.users u
    WHERE u.auth_user_id = auth.uid() OR u.id = p_user_id
  ),
  memberships AS (
    SELECT a.id AS account_id, p.is_me, p.id AS user_id
    FROM public.accounts a JOIN people p ON p.id = a.owner_user_id
    WHERE COALESCE(a.is_deleted, FALSE) = FALSE
    UNION
    SELECT oi.organisation_id, p.is_me, p.id
    FROM public.organisation_invitations oi
    JOIN people p ON p.id IN (oi.accepted_by_user_id, oi.invited_user_id)
    WHERE oi.invitation_status = 'accepted' AND COALESCE(oi.is_deleted, FALSE) = FALSE
    UNION
    SELECT pr.account_id, p.is_me, p.id
    FROM public.project_memberships pm
    JOIN public.projects pr ON pr.id = pm.project_id AND COALESCE(pr.is_deleted, FALSE) = FALSE
    JOIN people p ON p.id = pm.user_id
    WHERE pm.is_active = TRUE
  )
  SELECT auth.uid() IS NOT NULL AND p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM memberships mine
    JOIN memberships theirs ON theirs.account_id = mine.account_id
    WHERE mine.is_me AND (theirs.user_id = p_user_id)
  );
$$;

REVOKE ALL ON FUNCTION public.auth_user_shares_account_with(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_shares_account_with(UUID) TO authenticated, anon;

COMMENT ON FUNCTION public.auth_user_shares_account_with(UUID) IS
  'v1362: true when the signed-in user and the given person (public.users.id) belong to a common organisation (owner, accepted invitation, project membership). Evaluated without RLS. Interim scope for project-less mandates until stage 4 adds account_id.';

-- risks / issues: the v1018 scoped rule stays; the older inline-PMO rule goes.
SELECT public.rls_backup_policy('v1632', 'public', 'risks', 'policy_risks_auth_select', 'drop');
DROP POLICY IF EXISTS policy_risks_auth_select ON public.risks;
SELECT public.rls_backup_policy('v1632', 'public', 'issues', 'policy_issues_auth_select', 'drop');
DROP POLICY IF EXISTS policy_issues_auth_select ON public.issues;

-- issue registers / issue actions / benefits review plans: anyone who can access the project.
SELECT public.rls_backup_policy('v1632', 'public', 'issue_registers', 'policy_issue_registers_auth_select', 'alter',
  '((is_deleted = false) AND public.auth_user_can_access_project(project_id))');
ALTER POLICY policy_issue_registers_auth_select ON public.issue_registers
  USING ((is_deleted = false) AND public.auth_user_can_access_project(project_id));

SELECT public.rls_backup_policy('v1632', 'public', 'issue_actions', 'policy_issue_actions_auth_select', 'alter',
  'EXISTS (SELECT 1 FROM public.issues i WHERE i.id = issue_actions.issue_id AND i.is_deleted = false AND public.auth_user_can_access_project(i.project_id))');
ALTER POLICY policy_issue_actions_auth_select ON public.issue_actions
  USING (EXISTS (SELECT 1 FROM public.issues i
                 WHERE i.id = issue_actions.issue_id AND i.is_deleted = false
                   AND public.auth_user_can_access_project(i.project_id)));

SELECT public.rls_backup_policy('v1632', 'public', 'benefits_review_plans', 'benefits_review_plans_select_policy', 'alter',
  '((is_deleted = false) AND public.auth_user_can_access_project(project_id))');
ALTER POLICY benefits_review_plans_select_policy ON public.benefits_review_plans
  USING ((is_deleted = false) AND public.auth_user_can_access_project(project_id));

-- benefits review plans, v837 role-only rules: keep the PM / PMO flags, add "on this project".
DO $$
DECLARE
  v RECORD;
  v_scope CONSTANT TEXT := 'public.auth_user_can_access_project(project_id)';
  v_using TEXT;
  v_check TEXT;
BEGIN
  FOR v IN
    SELECT * FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'benefits_review_plans'
      AND policyname IN ('benefits_pm_read', 'benefits_pm_write', 'benefits_pmo_read_all', 'benefits_pmo_write')
  LOOP
    v_using := CASE WHEN v.qual IS NOT NULL THEN format('(%s) AND %s', v.qual, v_scope) END;
    v_check := CASE WHEN v.with_check IS NOT NULL THEN format('(%s) AND %s', v.with_check, v_scope) END;
    PERFORM public.rls_backup_policy('v1632', 'public', 'benefits_review_plans', v.policyname, 'alter', v_using, v_check);
    EXECUTE format('ALTER POLICY %I ON public.benefits_review_plans%s%s', v.policyname,
      CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
      CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
  END LOOP;
END $$;

-- mandates: on the project, or (no project yet) in the creator's organisation.
DO $$
DECLARE
  v RECORD;
  v_scope CONSTANT TEXT :=
    '((project_id IS NOT NULL AND public.auth_user_can_access_project(project_id)) OR (project_id IS NULL AND (created_by = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()) OR public.auth_user_shares_account_with(created_by))))';
  v_using TEXT;
  v_check TEXT;
BEGIN
  FOR v IN
    SELECT * FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'project_mandates'
      AND policyname IN ('policy_project_mandates_select', 'mandates_pm_read', 'mandates_pm_write',
                         'mandates_pmo_read_all', 'mandates_pmo_write')
  LOOP
    v_using := CASE WHEN v.qual IS NOT NULL THEN format('(%s) AND %s', v.qual, v_scope) END;
    v_check := CASE WHEN v.with_check IS NOT NULL THEN format('(%s) AND %s', v.with_check, v_scope) END;
    PERFORM public.rls_backup_policy('v1632', 'public', 'project_mandates', v.policyname, 'alter', v_using, v_check);
    EXECUTE format('ALTER POLICY %I ON public.project_mandates%s%s', v.policyname,
      CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
      CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
  END LOOP;
END $$;

-- mandate approvals: the role rule keeps its role test, limited to mandates the reader can see
-- (the subquery runs with the reader's rights, so the mandate rules above apply).
DO $$
DECLARE
  v RECORD;
  v_scope CONSTANT TEXT := 'EXISTS (SELECT 1 FROM public.project_mandates m WHERE m.id = mandate_approvals.mandate_id)';
  v_using TEXT;
  v_check TEXT;
BEGIN
  FOR v IN SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mandate_approvals'
                                       AND policyname = 'policy_mandate_approvals_pmo_admin_all' LOOP
    v_using := CASE WHEN v.qual IS NOT NULL THEN format('(%s) AND %s', v.qual, v_scope) END;
    v_check := CASE WHEN v.with_check IS NOT NULL THEN format('(%s) AND %s', v.with_check, v_scope) END;
    PERFORM public.rls_backup_policy('v1632', 'public', 'mandate_approvals', v.policyname, 'alter', v_using, v_check);
    EXECUTE format('ALTER POLICY %I ON public.mandate_approvals%s%s', v.policyname,
      CASE WHEN v_using IS NOT NULL THEN format(' USING (%s)', v_using) ELSE '' END,
      CASE WHEN v_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_check) ELSE '' END);
  END LOOP;
END $$;

-- stakeholders: project stakeholders → project access; organisation stakeholders → the organisation.
SELECT public.rls_backup_policy('v1632', 'public', 'stakeholders', 'stakeholders_authenticated_select', 'alter',
  '((is_deleted = false) AND ((project_id IS NOT NULL AND public.auth_user_can_access_project(project_id)) OR (account_id IS NOT NULL AND public.auth_user_belongs_to_account(account_id))))');
ALTER POLICY stakeholders_authenticated_select ON public.stakeholders
  USING ((is_deleted = false)
         AND ((project_id IS NOT NULL AND public.auth_user_can_access_project(project_id))
              OR (account_id IS NOT NULL AND public.auth_user_belongs_to_account(account_id))));

-- project memberships: readable by people who can access the project (own rows stay readable through
-- policy_project_memberships_user_read).
SELECT public.rls_backup_policy('v1632', 'public', 'project_memberships', 'policy_project_memberships_auth_read', 'alter',
  '((is_active = true) AND public.auth_user_can_access_project(project_id))');
ALTER POLICY policy_project_memberships_auth_read ON public.project_memberships
  USING ((is_active = true) AND public.auth_user_can_access_project(project_id));

COMMIT;

-- Check (read-only): what v1632 changed, then every other live rule with the inline "holds pmo_admin /
-- System Admin / org_admin anywhere" check (a role test on user_roles + roles with no project or
-- organisation helper in the same rule) — for the next stage. Export → Download CSV if the list is long:
-- CSV Files/inline_role_check_rules.csv
SELECT 'changed by v1632' AS item, tablename || ' · ' || policyname || ' (' || action || ')' AS detail, NULL::text AS cmd, NULL::text AS using_expression
FROM public.rls_policy_backups WHERE stage = 'v1632' AND restored_at IS NULL
UNION ALL
SELECT 'inline role check (to fix)', schemaname || '.' || tablename || ' · ' || policyname, cmd,
       left(regexp_replace(coalesce(qual, '') || coalesce(' /CHECK/ ' || with_check, ''), '\s+', ' ', 'g'), 500)
FROM pg_policies
WHERE schemaname IN ('public', 'sim')
  AND (coalesce(qual, '') || coalesce(with_check, '')) ~ 'user_roles'
  AND (coalesce(qual, '') || coalesce(with_check, '')) ~* 'role_name.*(pmo_admin|system admin|org_admin|super_admin)'
  AND (coalesce(qual, '') || coalesce(with_check, '')) !~ '(_of_project\(|_of_account\(|auth_user_can_access_project\(|belongs_to_account\(|shares_account_with\(|accounts a)'
ORDER BY 1, 2;
