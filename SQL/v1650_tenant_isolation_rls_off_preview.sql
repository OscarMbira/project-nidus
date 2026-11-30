-- =====================================================================================
-- v1650 — Tenant isolation: tables with row-level security OFF — PREVIEW (v1362 plan)
-- =====================================================================================
-- v1649 found 156 public / sim tables (130 / 26) with row-level security switched OFF and no rules, that every
-- signed-in user can read, change and delete (CSV Files/rls_off_tables.csv) — task assignments / dependencies,
-- resources, sprints, boards, stage approvals, end-project reports, quality, KPIs, organisation invitations,
-- integrations, Simulator API keys / SSO configurations, backups…
--
-- Switching security on with no rule would refuse everyone, so each table first gets a rule
-- ("tenant_scope_v1362", FOR ALL TO authenticated), then security goes on (v1651). This file changes NO
-- access: it creates one set helper and stages the proposal (stage 'rls-off' in public.rls_rewrite_preview).
--
-- Rule per table (owner decisions Q1–Q4; member access, not only admins):
--   own project column            project_id IN (projects the reader can access)
--   own practice project column   practice_project_id IN (practice projects the reader can see)
--   own organisation column       read: no organisation (system row) OR the reader's organisation;
--                                 change: the reader's organisation only                         (Q1)
--   no such column                through the parent / grandparent row's project / organisation
--                                 (required foreign keys preferred)
--   only a person column          that person (user_id = the reader)
--   organisation_invitations      the organisation's people, or the invited person themselves
--   backups / migration log       no client access (grants removed) — Admin / service only
--   anything else                 manual (security stays off until decided)
--
-- Export → Download CSV; save as CSV Files/rls_off_preview.csv
-- =====================================================================================

SET statement_timeout = '60s';

-- Practice projects the signed-in user can see: own, active member, or PMO admin of the owner's organisation.
CREATE OR REPLACE FUNCTION sim.auth_user_visible_practice_project_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = sim, public
SET row_security = off
AS $$
  SELECT pp.id FROM sim.practice_projects pp WHERE pp.user_id = auth.uid()
  UNION
  SELECT m.practice_project_id FROM sim.practice_project_memberships m
  WHERE m.user_id = auth.uid() AND m.is_active = TRUE
  UNION
  SELECT sim.auth_pmo_admin_practice_project_ids();
$$;

REVOKE ALL ON FUNCTION sim.auth_user_visible_practice_project_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sim.auth_user_visible_practice_project_ids() TO authenticated, anon;
COMMENT ON FUNCTION sim.auth_user_visible_practice_project_ids() IS
  'v1362: practice projects the signed-in user can see (own, active member, PMO admin of the owner''s organisation). Once per query.';

DELETE FROM public.rls_rewrite_preview WHERE stage = 'rls-off';

WITH targets AS MATERIALIZED (
  SELECT c.oid AS rel, n.nspname AS schemaname, c.relname AS tablename
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'sim') AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
    AND (has_table_privilege('authenticated', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'SELECT')
         OR has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE'))
),
cols AS (
  SELECT t.rel,
         bool_or(a.attname = 'project_id') AS has_project,
         bool_or(a.attname = 'practice_project_id') AS has_practice,
         max(CASE WHEN a.attname IN ('account_id', 'organisation_id') THEN a.attname::text END) AS acct
  FROM targets t JOIN pg_attribute a ON a.attrelid = t.rel AND a.attnum > 0 AND NOT a.attisdropped
  GROUP BY t.rel
),
fks AS (
  SELECT con.conrelid AS rel, ca.attname AS col, ca.attnotnull AS required,
         con.confrelid AS prel, pn.nspname AS p_schema, pc.relname AS p_table, pa.attname AS p_col
  FROM pg_constraint con
  JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = con.conkey[1]
  JOIN pg_class pc ON pc.oid = con.confrelid
  JOIN pg_namespace pn ON pn.oid = pc.relnamespace
  JOIN pg_attribute pa ON pa.attrelid = con.confrelid AND pa.attnum = con.confkey[1]
  WHERE con.contype = 'f' AND array_length(con.conkey, 1) = 1
    AND (con.conrelid IN (SELECT rel FROM targets)
         OR con.conrelid IN (SELECT c2.confrelid FROM pg_constraint c2 WHERE c2.contype = 'f' AND c2.conrelid IN (SELECT rel FROM targets)))
),
scope_of AS (
  -- access offered by a (parent) table, as SQL over alias "x" — member access, not admin-only
  SELECT c.oid AS rel,
    nullif(concat_ws(' OR ',
      CASE WHEN n.nspname = 'public' AND c.relname = 'projects' THEN 'x.id IN (SELECT public.auth_user_accessible_project_ids())' END,
      CASE WHEN n.nspname = 'sim' AND c.relname = 'practice_projects' THEN 'x.id IN (SELECT sim.auth_user_visible_practice_project_ids())' END,
      CASE WHEN n.nspname = 'public' AND c.relname = 'accounts' THEN 'x.id IN (SELECT public.auth_user_account_ids())' END,
      CASE WHEN n.nspname = 'public' AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'project_id' AND NOT a.attisdropped)
           THEN 'x.project_id IN (SELECT public.auth_user_accessible_project_ids())' END,
      CASE WHEN EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'practice_project_id' AND NOT a.attisdropped)
           THEN 'x.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids())' END,
      (SELECT format('x.%I IN (SELECT public.auth_user_account_ids())', a.attname) FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attname IN ('account_id', 'organisation_id') AND NOT a.attisdropped LIMIT 1)
    ), '') AS expr
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.oid IN (SELECT prel FROM fks)
),
parent AS (
  SELECT DISTINCT ON (rel) rel, scoped FROM (
    SELECT t.rel, 1 AS lvl, (NOT f.required)::int AS opt,
           format('EXISTS (SELECT 1 FROM %I.%I x WHERE x.%I = %I.%I.%I AND (%s))',
                  f.p_schema, f.p_table, f.p_col, t.schemaname, t.tablename, f.col, s.expr) AS scoped
    FROM targets t JOIN fks f ON f.rel = t.rel JOIN scope_of s ON s.rel = f.prel AND s.expr IS NOT NULL
    WHERE NOT (f.p_schema = 'public' AND f.p_table = 'users')
    UNION ALL
    SELECT t.rel, 2, (NOT f1.required)::int + (NOT f2.required)::int,
           format('EXISTS (SELECT 1 FROM %I.%I y JOIN %I.%I x ON x.%I = y.%I WHERE y.%I = %I.%I.%I AND (%s))',
                  f1.p_schema, f1.p_table, f2.p_schema, f2.p_table, f2.p_col, f2.col,
                  f1.p_col, t.schemaname, t.tablename, f1.col, s.expr)
    FROM targets t
    JOIN fks f1 ON f1.rel = t.rel
    LEFT JOIN scope_of s1 ON s1.rel = f1.prel
    JOIN fks f2 ON f2.rel = f1.prel
    JOIN scope_of s ON s.rel = f2.prel AND s.expr IS NOT NULL
    WHERE coalesce(s1.expr, '') = '' AND f1.p_schema IN ('public', 'sim') AND NOT (f1.p_schema = 'public' AND f1.p_table = 'users')
  ) c
  ORDER BY rel, lvl, opt, scoped
),
person AS (
  SELECT DISTINCT ON (t.rel) t.rel,
         CASE WHEN pn.nspname = 'auth' THEN format('(%I.%I.%I = auth.uid())', t.schemaname, t.tablename, ca.attname)
              ELSE format('(%I.%I.%I = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()))', t.schemaname, t.tablename, ca.attname)
         END AS scoped
  FROM targets t
  JOIN pg_constraint con ON con.conrelid = t.rel AND con.contype = 'f' AND array_length(con.conkey, 1) = 1
  JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = con.conkey[1]
  JOIN pg_class pc ON pc.oid = con.confrelid AND pc.relname = 'users'
  JOIN pg_namespace pn ON pn.oid = pc.relnamespace AND pn.nspname IN ('public', 'auth')
  WHERE ca.attname IN ('user_id', 'owner_user_id')
  ORDER BY t.rel, (ca.attname = 'user_id') DESC
)
INSERT INTO public.rls_rewrite_preview (stage, schemaname, tablename, policyname, cmd, scoped, new_using, new_check, action)
SELECT 'rls-off', t.schemaname, t.tablename, 'tenant_scope_v1362', 'ALL', s.scoped, s.read_scope, s.scoped, s.action
FROM targets t
JOIN cols k ON k.rel = t.rel
LEFT JOIN parent p ON p.rel = t.rel
LEFT JOIN person pe ON pe.rel = t.rel
CROSS JOIN LATERAL (
  SELECT
    CASE
      WHEN t.schemaname = 'public' AND t.tablename IN ('roles_backup', 'user_roles_backup', 'migration_log') THEN 'no client access'
      WHEN t.schemaname = 'public' AND t.tablename = 'organisation_invitations' THEN 'rule: organisation or invited person'
      WHEN t.schemaname = 'public' AND k.has_project THEN 'rule: own project'
      WHEN k.has_practice THEN 'rule: own practice project'
      WHEN k.acct IS NOT NULL THEN 'rule: own organisation'
      WHEN p.scoped IS NOT NULL THEN CASE WHEN p.scoped LIKE '% y JOIN %' THEN 'rule: via grandparent' ELSE 'rule: via parent' END
      WHEN pe.scoped IS NOT NULL THEN 'rule: own person'
      ELSE 'manual'
    END AS action,
    -- write / change scope
    CASE
      WHEN t.schemaname = 'public' AND t.tablename IN ('roles_backup', 'user_roles_backup', 'migration_log') THEN NULL
      WHEN t.schemaname = 'public' AND t.tablename = 'organisation_invitations' THEN
        '((organisation_invitations.organisation_id IN (SELECT public.auth_user_account_ids())) OR (organisation_invitations.invited_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())) OR (organisation_invitations.accepted_by_user_id = (SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid())) OR (lower(organisation_invitations.invited_email::text) = lower(auth.jwt() ->> ''email'')))'
      WHEN t.schemaname = 'public' AND k.has_project AND k.acct IS NOT NULL THEN
        format('((%1$I.%2$I.project_id IN (SELECT public.auth_user_accessible_project_ids())) OR (%1$I.%2$I.%3$I IN (SELECT public.auth_user_account_ids())))', t.schemaname, t.tablename, k.acct)
      WHEN t.schemaname = 'public' AND k.has_project THEN
        format('(%I.%I.project_id IN (SELECT public.auth_user_accessible_project_ids()))', t.schemaname, t.tablename)
      WHEN k.has_practice THEN
        format('(%I.%I.practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()))', t.schemaname, t.tablename)
      WHEN k.acct IS NOT NULL THEN
        format('(%I.%I.%I IN (SELECT public.auth_user_account_ids()))', t.schemaname, t.tablename, k.acct)
      WHEN p.scoped IS NOT NULL THEN p.scoped
      WHEN pe.scoped IS NOT NULL THEN pe.scoped
    END AS scoped,
    -- read scope: like the write scope, plus system rows (no organisation) for organisation-only tables (Q1)
    CASE
      WHEN t.schemaname = 'public' AND k.has_project THEN NULL  -- set below to the write scope
      WHEN NOT k.has_practice AND k.acct IS NOT NULL AND NOT (t.schemaname = 'public' AND t.tablename = 'organisation_invitations') THEN
        format('((%1$I.%2$I.%3$I IS NULL) OR (%1$I.%2$I.%3$I IN (SELECT public.auth_user_account_ids())))', t.schemaname, t.tablename, k.acct)
    END AS read_scope
) s;

-- Read scope defaults to the write scope where no separate one was set.
UPDATE public.rls_rewrite_preview SET new_using = scoped
WHERE stage = 'rls-off' AND new_using IS NULL AND scoped IS NOT NULL;

SELECT action, schemaname || '.' || tablename AS table_name,
       left(coalesce(new_using, ''), 400) AS read_rule,
       left(coalesce(new_check, ''), 400) AS change_rule
FROM public.rls_rewrite_preview
WHERE stage = 'rls-off'
ORDER BY action, table_name;
