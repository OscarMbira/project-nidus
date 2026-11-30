-- =====================================================================================
-- v1635 — Tenant isolation, stage 2 preview, part 1 of 2: prepare (v1362 plan, stage 2)
-- =====================================================================================
-- Replaces v1634 (deleted, never applied: it timed out in the SQL editor because the pg_policies view
-- turns EVERY rule in the database back into text before filtering).
--
-- This file changes NO access rule. It:
--   1. creates the pure text function public.rls_scope_inline_admin_checks(expr, scoped) — finds each inline
--      "holds an admin role anywhere" EXISTS check (user_roles + roles, admin role names only, not tied to a
--      project) by matching brackets and replaces it with `scoped`;
--   2. creates the staging table public.rls_rewrite_preview (system table: RLS on, no client access);
--   3. fills it with the rules that reference user_roles — found on the catalogue's stored form of each
--      rule, so only those ≈400 rules are turned into text — and the proposed organisation scope per table:
--        public table with project_id (+ organisation): project_id IN (…pmo_admin_project_ids) OR <org> IN (…account_ids)
--        sim table with practice_project_id (+ org):    practice_project_id IN (…practice_project_ids) OR <org> IN (…)
--        organisation column only:                      <org> IN (…pmo_admin_account_ids)
--        none:                                          manual review
-- Then run v1636 (part 2), which computes the proposed text and shows the result.
-- After this file: re-run SQL/v1251_planner_table_wall.sql (new public table, CLAUDE.md rule 6).
-- =====================================================================================

-- Safety: stop this file after 60 s rather than let it run on in the background if the database is busy.
SET statement_timeout = '60s';

-- 1. Rewrite function --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rls_scope_inline_admin_checks(p_expr TEXT, p_scoped TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_out   TEXT := '';
  v_rest  TEXT := p_expr;
  v_pos   INTEGER;
  v_depth INTEGER;
  v_i     INTEGER;
  v_ch    TEXT;
  v_block TEXT;
  v_role  TEXT;
  v_safe  BOOLEAN;
BEGIN
  -- Nothing to do unless the expression has a role check at all (most nested blocks do not).
  IF p_expr IS NULL OR p_scoped IS NULL OR p_expr !~ 'user_roles' THEN
    RETURN p_expr;
  END IF;
  LOOP
    v_pos := position('EXISTS (' IN v_rest);
    EXIT WHEN v_pos = 0;
    -- find the bracket that closes "EXISTS (", jumping from bracket to bracket
    v_depth := 0;
    v_i := v_pos + 7;
    v_ch := '(';
    LOOP
      IF v_ch = '(' THEN v_depth := v_depth + 1;
      ELSE v_depth := v_depth - 1;
      END IF;
      EXIT WHEN v_depth = 0;
      v_i := regexp_instr(v_rest, '[()]', v_i + 1);
      EXIT WHEN v_i = 0;
      v_ch := substr(v_rest, v_i, 1);
    END LOOP;
    EXIT WHEN v_i = 0;  -- unbalanced: leave the rest unchanged
    v_block := substr(v_rest, v_pos, v_i - v_pos + 1);

    v_safe := v_block ~ 'user_roles' AND v_block ~ 'role_name' AND v_block !~ 'project_id'
              AND substr(v_block, 9) !~ 'EXISTS \(';  -- the role check itself holds no further EXISTS
    IF v_safe THEN
      FOR v_role IN SELECT (regexp_matches(v_block, '''([^'']*)''', 'g'))[1] LOOP
        IF lower(regexp_replace(v_role, '[\s-]+', '_', 'g')) NOT IN ('pmo_admin', 'system_admin', 'org_admin', 'super_admin') THEN
          v_safe := FALSE;
        END IF;
      END LOOP;
      v_safe := v_safe AND v_block ~* '(pmo_admin|pmo admin|system admin|system_admin|org_admin|super_admin)';
    END IF;

    IF v_safe THEN
      v_out := v_out || substr(v_rest, 1, v_pos - 1) || p_scoped;
    ELSE
      -- not a role check itself: keep it, but look for role checks nested inside it
      v_out := v_out || substr(v_rest, 1, v_pos - 1) || 'EXISTS ('
               || public.rls_scope_inline_admin_checks(substr(v_rest, v_pos + 8, v_i - v_pos - 8), p_scoped) || ')';
    END IF;
    v_rest := substr(v_rest, v_i + 1);
  END LOOP;
  RETURN v_out || v_rest;
END;
$$;

COMMENT ON FUNCTION public.rls_scope_inline_admin_checks(TEXT, TEXT) IS
  'v1362 stage 2: replaces each inline "holds an admin role anywhere" EXISTS check in an RLS expression with p_scoped, when the check only tests admin roles and is not tied to a project. Pure text function.';

-- 2. Staging table --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rls_rewrite_preview (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stage       TEXT NOT NULL,
  schemaname  TEXT NOT NULL,
  tablename   TEXT NOT NULL,
  policyname  TEXT NOT NULL,
  cmd         TEXT,
  old_using   TEXT,
  old_check   TEXT,
  scoped      TEXT,
  new_using   TEXT,
  new_check   TEXT,
  action      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (stage, schemaname, tablename, policyname)
);

ALTER TABLE public.rls_rewrite_preview ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rls_rewrite_preview FROM anon, authenticated;
GRANT ALL ON public.rls_rewrite_preview TO service_role;

COMMENT ON TABLE public.rls_rewrite_preview IS
  'v1362: staging for tenant-isolation rule rewrites (current text, proposed text, action) so a preview and its apply use the same rows. No client access.';

INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES ('rls_rewrite_preview', 'v1362: staging for tenant-isolation RLS rule rewrites (preview / apply)', true, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

-- 3. Candidates: rules whose stored form references public.user_roles (no text conversion needed to find them).
DELETE FROM public.rls_rewrite_preview WHERE stage = 'stage2-inline';

WITH cand AS MATERIALIZED (
  SELECT n.nspname AS schemaname, c.relname AS tablename, pol.polname AS policyname, pol.polcmd,
         pol.polrelid, pol.polqual, pol.polwithcheck
  FROM pg_policy pol
  JOIN pg_class c ON c.oid = pol.polrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'sim')
    AND (position(':relid ' || 'public.user_roles'::regclass::oid::text || ' ' IN coalesce(pol.polqual::text, '')) > 0
      OR position(':relid ' || 'public.user_roles'::regclass::oid::text || ' ' IN coalesce(pol.polwithcheck::text, '')) > 0)
),
txt AS MATERIALIZED (
  SELECT schemaname, tablename, policyname, polrelid,
         CASE polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' ELSE 'ALL' END AS cmd,
         pg_get_expr(polqual, polrelid) AS old_using,
         pg_get_expr(polwithcheck, polrelid) AS old_check
  FROM cand
),
cols AS (
  SELECT a.attrelid,
         bool_or(a.attname = 'project_id') AS has_project,
         bool_or(a.attname = 'practice_project_id') AS has_practice_project,
         max(CASE WHEN a.attname IN ('account_id', 'organisation_id') THEN a.attname::text END) AS acct_col
  FROM pg_attribute a
  WHERE a.attrelid IN (SELECT polrelid FROM cand) AND a.attnum > 0 AND NOT a.attisdropped
  GROUP BY a.attrelid
)
INSERT INTO public.rls_rewrite_preview (stage, schemaname, tablename, policyname, cmd, old_using, old_check, scoped)
SELECT 'stage2-inline', t.schemaname, t.tablename, t.policyname, t.cmd, t.old_using, t.old_check,
  CASE
    WHEN t.schemaname = 'public' AND k.has_project AND k.acct_col IS NOT NULL THEN
      format('((%1$I.%2$I.project_id IN (SELECT public.auth_user_pmo_admin_project_ids())) OR (%1$I.%2$I.%3$I IN (SELECT public.auth_user_pmo_admin_account_ids())))', t.schemaname, t.tablename, k.acct_col)
    WHEN t.schemaname = 'public' AND k.has_project THEN
      format('(%1$I.%2$I.project_id IN (SELECT public.auth_user_pmo_admin_project_ids()))', t.schemaname, t.tablename)
    WHEN t.schemaname = 'sim' AND k.has_practice_project AND k.acct_col IS NOT NULL THEN
      format('((%1$I.%2$I.practice_project_id IN (SELECT sim.auth_pmo_admin_practice_project_ids())) OR (%1$I.%2$I.%3$I IN (SELECT public.auth_user_pmo_admin_account_ids())))', t.schemaname, t.tablename, k.acct_col)
    WHEN t.schemaname = 'sim' AND k.has_practice_project THEN
      format('(%1$I.%2$I.practice_project_id IN (SELECT sim.auth_pmo_admin_practice_project_ids()))', t.schemaname, t.tablename)
    WHEN k.acct_col IS NOT NULL THEN
      format('(%1$I.%2$I.%3$I IN (SELECT public.auth_user_pmo_admin_account_ids()))', t.schemaname, t.tablename, k.acct_col)
  END
FROM txt t
JOIN cols k ON k.attrelid = t.polrelid
WHERE (coalesce(t.old_using, '') || coalesce(t.old_check, '')) ~* 'role_name.*(pmo_admin|pmo admin|system admin|system_admin|org_admin|super_admin)';

-- Check (read-only): how many rules were staged.
SELECT count(*) AS staged_rules,
       count(*) FILTER (WHERE scoped IS NULL) AS no_project_or_organisation_column,
       count(DISTINCT schemaname || '.' || tablename) AS tables
FROM public.rls_rewrite_preview WHERE stage = 'stage2-inline';
