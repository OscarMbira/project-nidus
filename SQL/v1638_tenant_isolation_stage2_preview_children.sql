-- =====================================================================================
-- v1638 — Tenant isolation, stage 2 preview, part 3: tables without a project / organisation column
--         (v1362 plan, stage 2)
-- =====================================================================================
-- Run after v1635 / v1636. Changes NO access rule. It updates the staging rows (public.rls_rewrite_preview,
-- stage 'stage2-inline') that v1636 marked 'manual: no project / organisation column' and shows the full
-- stage 2 proposal again.
--
-- For those rules the organisation is found through a foreign key:
--   A. child records → the parent row: the inline admin check becomes "an admin of the parent's project /
--      organisation", e.g. EXISTS (SELECT 1 FROM public.issues p WHERE p.id = issue_actions.issue_id
--                                  AND p.project_id IN (SELECT public.auth_user_pmo_admin_project_ids()))
--      (a key straight to projects / practice_projects / accounts uses the id sets directly);
--   B/C. personal records and logs → the person (public.users or auth.users): "an admin of an organisation
--      that person belongs to" — new set helpers auth_user_pmo_admin_colleague_ids() /
--      auth_user_pmo_admin_colleague_auth_ids();
--   D1. system tables no app page writes (owner decision Q1: only the Admin app changes system rows):
--      the customer-side admin check becomes false;
--   anything else stays manual (PMO configuration lists without an organisation column — project statuses /
--   types, assignment roles, expense categories, timesheet lists, team functional roles — go to stage 4,
--   owner decision Q2: add an organisation column).
--
-- Export → Download CSV; save as CSV Files/stage2_preview_full.csv
-- =====================================================================================

SET statement_timeout = '60s';

-- People who belong to an organisation where the signed-in user is a PMO / org admin.
CREATE OR REPLACE FUNCTION public.auth_user_pmo_admin_colleague_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH accts AS (SELECT public.auth_user_pmo_admin_account_ids() AS id)
  SELECT a.owner_user_id FROM public.accounts a WHERE a.id IN (SELECT id FROM accts) AND a.owner_user_id IS NOT NULL
  UNION
  SELECT x FROM public.organisation_invitations oi
  CROSS JOIN LATERAL (VALUES (oi.accepted_by_user_id), (oi.invited_user_id)) v(x)
  WHERE oi.organisation_id IN (SELECT id FROM accts) AND oi.invitation_status = 'accepted'
    AND COALESCE(oi.is_deleted, FALSE) = FALSE AND x IS NOT NULL
  UNION
  SELECT ur.user_id FROM public.user_roles ur JOIN public.projects p ON p.id = ur.project_id
  WHERE p.account_id IN (SELECT id FROM accts) AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
  UNION
  SELECT pm.user_id FROM public.project_memberships pm JOIN public.projects p ON p.id = pm.project_id
  WHERE p.account_id IN (SELECT id FROM accts) AND pm.is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION public.auth_user_pmo_admin_colleague_auth_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT u.auth_user_id FROM public.users u
  WHERE u.id IN (SELECT public.auth_user_pmo_admin_colleague_ids()) AND u.auth_user_id IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.auth_user_pmo_admin_colleague_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_pmo_admin_colleague_auth_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_pmo_admin_colleague_ids() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_pmo_admin_colleague_auth_ids() TO authenticated, anon;

COMMENT ON FUNCTION public.auth_user_pmo_admin_colleague_ids() IS
  'v1362: public.users ids of people in the organisations where the signed-in user is a PMO / org admin (owner, accepted invitation, project role / membership). Once per query.';
COMMENT ON FUNCTION public.auth_user_pmo_admin_colleague_auth_ids() IS
  'v1362: the same people as auth_user_pmo_admin_colleague_ids(), as sign-in (auth.users) ids. Once per query.';

-- Scope through a foreign key, for staged rules whose table has no project / organisation column.
WITH manual AS (
  SELECT r.id, r.schemaname, r.tablename, format('%I.%I', r.schemaname, r.tablename)::regclass AS rel
  FROM public.rls_rewrite_preview r
  WHERE r.stage = 'stage2-inline' AND r.scoped IS NULL
),
fk AS (
  -- single-column foreign keys of those tables, with what the parent table offers
  SELECT m.id AS row_id, m.schemaname, m.tablename,
         ca.attname AS col, pn.nspname AS p_schema, pc.relname AS p_table, pa.attname AS p_col,
         EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = con.confrelid AND x.attname = 'project_id' AND NOT x.attisdropped) AS p_has_project,
         EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = con.confrelid AND x.attname = 'practice_project_id' AND NOT x.attisdropped) AS p_has_practice,
         (SELECT x.attname::text FROM pg_attribute x WHERE x.attrelid = con.confrelid AND x.attname IN ('account_id', 'organisation_id') AND NOT x.attisdropped LIMIT 1) AS p_acct
  FROM manual m
  JOIN pg_constraint con ON con.conrelid = m.rel AND con.contype = 'f' AND array_length(con.conkey, 1) = 1
  JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = con.conkey[1]
  JOIN pg_class pc ON pc.oid = con.confrelid
  JOIN pg_namespace pn ON pn.oid = pc.relnamespace
  JOIN pg_attribute pa ON pa.attrelid = con.confrelid AND pa.attnum = con.confkey[1]
),
scored AS (
  SELECT fk.*,
    CASE
      WHEN p_schema = 'public' AND p_table = 'projects' THEN 1
      WHEN p_schema = 'sim' AND p_table = 'practice_projects' THEN 1
      WHEN p_schema = 'public' AND p_table = 'accounts' THEN 2
      WHEN (p_has_project AND p_schema = 'public') OR p_has_practice THEN 3
      WHEN p_acct IS NOT NULL THEN 4
      WHEN p_schema = 'public' AND p_table = 'users' THEN 5
      WHEN p_schema = 'auth' AND p_table = 'users' THEN 6
    END AS rank
  FROM fk
),
best AS (
  SELECT DISTINCT ON (row_id) * FROM scored WHERE rank IS NOT NULL ORDER BY row_id, rank, col
)
UPDATE public.rls_rewrite_preview r
SET scoped = CASE
    WHEN b.p_table = 'projects' AND b.p_schema = 'public' THEN
      format('(%I.%I.%I IN (SELECT public.auth_user_pmo_admin_project_ids()))', b.schemaname, b.tablename, b.col)
    WHEN b.p_table = 'practice_projects' AND b.p_schema = 'sim' THEN
      format('(%I.%I.%I IN (SELECT sim.auth_pmo_admin_practice_project_ids()))', b.schemaname, b.tablename, b.col)
    WHEN b.p_table = 'accounts' AND b.p_schema = 'public' THEN
      format('(%I.%I.%I IN (SELECT public.auth_user_pmo_admin_account_ids()))', b.schemaname, b.tablename, b.col)
    WHEN b.rank = 3 OR b.rank = 4 THEN
      format('EXISTS (SELECT 1 FROM %I.%I p WHERE p.%I = %I.%I.%I AND (%s))',
        b.p_schema, b.p_table, b.p_col, b.schemaname, b.tablename, b.col,
        concat_ws(' OR ',
          CASE WHEN b.p_has_project AND b.p_schema = 'public' THEN 'p.project_id IN (SELECT public.auth_user_pmo_admin_project_ids())' END,
          CASE WHEN b.p_has_practice THEN 'p.practice_project_id IN (SELECT sim.auth_pmo_admin_practice_project_ids())' END,
          CASE WHEN b.p_acct IS NOT NULL THEN format('p.%I IN (SELECT public.auth_user_pmo_admin_account_ids())', b.p_acct) END))
    WHEN b.rank = 5 THEN
      format('(%I.%I.%I IN (SELECT public.auth_user_pmo_admin_colleague_ids()))', b.schemaname, b.tablename, b.col)
    WHEN b.rank = 6 THEN
      format('(%I.%I.%I IN (SELECT public.auth_user_pmo_admin_colleague_auth_ids()))', b.schemaname, b.tablename, b.col)
  END
FROM best b
WHERE r.id = b.row_id;

-- D1: system tables no app page writes — only the Admin app changes them (Q1).
UPDATE public.rls_rewrite_preview
SET scoped = 'false'
WHERE stage = 'stage2-inline' AND scoped IS NULL
  AND schemaname = 'public'
  AND tablename IN ('countries', 'currencies', 'languages', 'methodologies', 'permissions', 'role_permissions',
                    'help_articles', 'help_categories', 'guided_tours', 'database_tables', 'email_templates',
                    'encryption_keys', 'encryption_audit_logs', 'encrypted_fields', 'security_alerts',
                    'security_incidents', 'security_vulnerabilities', 'threat_intelligence',
                    'penetration_test_reports', 'admin_activity_log', 'admin_system_settings', 'audit_settings',
                    'audit_trail_retention', 'mfa_policies');

-- Recompute the proposed text and the action for every staged rule.
UPDATE public.rls_rewrite_preview
SET new_using = public.rls_scope_inline_admin_checks(old_using, scoped),
    new_check = public.rls_scope_inline_admin_checks(old_check, scoped)
WHERE stage = 'stage2-inline';

UPDATE public.rls_rewrite_preview
SET action = CASE
    WHEN scoped IS NULL THEN 'manual: no project / organisation link'
    WHEN new_using IS NOT DISTINCT FROM old_using AND new_check IS NOT DISTINCT FROM old_check THEN 'manual: check not safe to rewrite'
    WHEN (coalesce(new_using, '') || coalesce(new_check, '')) ~* 'role_name.*(pmo_admin|pmo admin|system admin|system_admin|org_admin|super_admin)' THEN 'rewrite (partly)'
    WHEN scoped = 'false' THEN 'rewrite: Admin app only'
    WHEN scoped LIKE 'EXISTS (SELECT 1 FROM %' THEN 'rewrite: via parent'
    WHEN scoped LIKE '%colleague%' THEN 'rewrite: via person'
    ELSE 'rewrite'
  END
WHERE stage = 'stage2-inline';

SELECT action,
       schemaname || '.' || tablename AS table_name,
       policyname,
       cmd,
       scoped,
       left(regexp_replace(coalesce(old_using, ''), '\s+', ' ', 'g'), 500) AS current_using,
       left(regexp_replace(coalesce(new_using, ''), '\s+', ' ', 'g'), 500) AS proposed_using,
       left(regexp_replace(coalesce(old_check, ''), '\s+', ' ', 'g'), 300) AS current_check,
       left(regexp_replace(coalesce(new_check, ''), '\s+', ' ', 'g'), 300) AS proposed_check
FROM public.rls_rewrite_preview
WHERE stage = 'stage2-inline'
ORDER BY action, table_name, policyname;
