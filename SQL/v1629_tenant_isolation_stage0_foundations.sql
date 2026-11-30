-- =====================================================================================
-- v1629 — Tenant isolation, stage 0: rule backups, restore, organisation helpers
--         (v1362 plan, stage 0 — projectplan/v1362_tenant_isolation_rls_remediation_plan.md)
-- =====================================================================================
-- Run before v1630 (stage 1). Changes no access rule by itself.
--
--  1. public.rls_policy_backups — before a v1362 stage changes, drops or creates a rule it saves the rule
--     here (owner decision Q6). System table: RLS on, no client rules, no client grants.
--  2. public.rls_policy_restore(stage) — puts every rule a stage changed back as it was (ALTER back,
--     re-create dropped rules, drop created ones). For the owner in the SQL editor / service role only.
--  3. Helpers (SECURITY DEFINER, STABLE, row_security off — v1016 pattern, no recursion):
--       public.auth_user_belongs_to_account(account_id)        — owner, accepted invitation, or a
--                                                               project role / membership in one of its
--                                                               projects (the v1618 definition)
--       public.auth_user_is_pmo_admin_of_account(account_id)   — PMO / org / system admin (v556
--                                                               is_user_pmo_admin) who belongs to it
--       sim.auth_is_pmo_admin_of_practice_project(id)          — PMO admin sharing an organisation with
--                                                               the practice project's owner (v1623 rule)
--
-- Safe to re-run.
-- =====================================================================================

-- 1. Backups -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rls_policy_backups (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stage       TEXT NOT NULL,
  action      TEXT NOT NULL CHECK (action IN ('alter', 'drop', 'create')),
  schemaname  TEXT NOT NULL,
  tablename   TEXT NOT NULL,
  policyname  TEXT NOT NULL,
  cmd         TEXT,
  permissive  TEXT,
  roles       TEXT[],
  old_using   TEXT,
  old_check   TEXT,
  new_using   TEXT,
  new_check   TEXT,
  restored_at TIMESTAMPTZ,
  saved_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rls_policy_backups_stage ON public.rls_policy_backups (stage, saved_at);

ALTER TABLE public.rls_policy_backups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rls_policy_backups FROM anon, authenticated;
GRANT ALL ON public.rls_policy_backups TO service_role;

COMMENT ON TABLE public.rls_policy_backups IS
  'v1362: copy of every RLS rule a tenant-isolation stage changed, dropped or created, so public.rls_policy_restore(stage) can put it back. No client access.';

-- 2. Restore ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rls_policy_restore(p_stage TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  b RECORD;
  n INTEGER := 0;
  roles_sql TEXT;
BEGIN
  -- Newest first, so a rule changed twice in one stage ends at its oldest saved text.
  FOR b IN
    SELECT * FROM public.rls_policy_backups
    WHERE stage = p_stage AND restored_at IS NULL
    ORDER BY saved_at DESC, id DESC
  LOOP
    IF b.action = 'alter' THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I%s%s', b.policyname, b.schemaname, b.tablename,
        CASE WHEN b.old_using IS NOT NULL THEN format(' USING (%s)', b.old_using) ELSE '' END,
        CASE WHEN b.old_check IS NOT NULL THEN format(' WITH CHECK (%s)', b.old_check) ELSE '' END);
    ELSIF b.action = 'drop' THEN
      SELECT string_agg(CASE WHEN r = 'public' THEN 'public' ELSE quote_ident(r) END, ', ') INTO roles_sql
      FROM unnest(b.roles) AS r;
      EXECUTE format('CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s%s%s', b.policyname, b.schemaname, b.tablename,
        coalesce(b.permissive, 'PERMISSIVE'), coalesce(b.cmd, 'ALL'), coalesce(roles_sql, 'public'),
        CASE WHEN b.old_using IS NOT NULL THEN format(' USING (%s)', b.old_using) ELSE '' END,
        CASE WHEN b.old_check IS NOT NULL THEN format(' WITH CHECK (%s)', b.old_check) ELSE '' END);
    ELSIF b.action = 'create' THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', b.policyname, b.schemaname, b.tablename);
    END IF;
    UPDATE public.rls_policy_backups SET restored_at = now() WHERE id = b.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.rls_policy_restore(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rls_policy_restore(TEXT) TO service_role;

COMMENT ON FUNCTION public.rls_policy_restore(TEXT) IS
  'v1362: puts back every RLS rule a tenant-isolation stage changed (e.g. SELECT public.rls_policy_restore(''v1630'')). Owner / service role only.';

-- 3. Helpers ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_user_belongs_to_account(p_account_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  WITH me AS (
    SELECT u.id FROM public.users u WHERE u.auth_user_id = auth.uid()
  )
  SELECT
    p_account_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND (
      -- organisation owner
      EXISTS (
        SELECT 1 FROM public.accounts a JOIN me ON me.id = a.owner_user_id
        WHERE a.id = p_account_id AND COALESCE(a.is_deleted, FALSE) = FALSE
      )
      -- accepted organisation invitation
      OR EXISTS (
        SELECT 1 FROM public.organisation_invitations oi JOIN me ON TRUE
        WHERE oi.organisation_id = p_account_id
          AND oi.invitation_status = 'accepted'
          AND COALESCE(oi.is_deleted, FALSE) = FALSE
          AND (oi.accepted_by_user_id = me.id OR oi.invited_user_id = me.id)
      )
      -- an active project role in one of its projects
      OR EXISTS (
        SELECT 1 FROM public.user_roles ur
        JOIN public.projects p ON p.id = ur.project_id
        JOIN me ON me.id = ur.user_id
        WHERE p.account_id = p_account_id
          AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
          AND COALESCE(p.is_deleted, FALSE) = FALSE
      )
      -- an active project membership in one of its projects
      OR EXISTS (
        SELECT 1 FROM public.project_memberships pm
        JOIN public.projects p ON p.id = pm.project_id
        JOIN me ON me.id = pm.user_id
        WHERE p.account_id = p_account_id
          AND pm.is_active = TRUE AND COALESCE(p.is_deleted, FALSE) = FALSE
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.auth_user_is_pmo_admin_of_account(p_account_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
SET row_security = off
AS $$
  SELECT p_account_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND public.is_user_pmo_admin(auth.uid())
    AND public.auth_user_belongs_to_account(p_account_id);
$$;

CREATE OR REPLACE FUNCTION sim.auth_is_pmo_admin_of_practice_project(p_practice_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = sim, public
SET row_security = off
AS $$
  SELECT p_practice_project_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM sim.practice_projects pp
    WHERE pp.id = p_practice_project_id
      AND sim.auth_is_pmo_admin_for_practice_owner(pp.user_id)
  );
$$;

REVOKE ALL ON FUNCTION public.auth_user_belongs_to_account(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_is_pmo_admin_of_account(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION sim.auth_is_pmo_admin_of_practice_project(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_belongs_to_account(UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_is_pmo_admin_of_account(UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION sim.auth_is_pmo_admin_of_practice_project(UUID) TO authenticated, anon;

COMMENT ON FUNCTION public.auth_user_belongs_to_account(UUID) IS
  'v1362: true when the signed-in user belongs to the organisation (owner, accepted invitation, or a project role / membership in one of its projects). Evaluated without RLS. False for anonymous users.';
COMMENT ON FUNCTION public.auth_user_is_pmo_admin_of_account(UUID) IS
  'v1362: true when the signed-in user is a PMO / org / system admin (is_user_pmo_admin) AND belongs to the organisation. Evaluated without RLS.';
COMMENT ON FUNCTION sim.auth_is_pmo_admin_of_practice_project(UUID) IS
  'v1362: true when the signed-in user is a PMO admin sharing an organisation with the practice project''s owner (v1623 rule). Evaluated without RLS.';

-- Registry (system table)
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES ('rls_policy_backups', 'v1362: saved copies of RLS rules changed by tenant-isolation stages (restore support)', true, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

-- Check (read-only): table, restore function and three helpers present.
SELECT 'rls_policy_backups' AS item, to_regclass('public.rls_policy_backups') IS NOT NULL AS present
UNION ALL SELECT 'rls_policy_restore', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'rls_policy_restore')
UNION ALL SELECT 'auth_user_belongs_to_account', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'auth_user_belongs_to_account')
UNION ALL SELECT 'auth_user_is_pmo_admin_of_account', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'auth_user_is_pmo_admin_of_account')
UNION ALL SELECT 'sim.auth_is_pmo_admin_of_practice_project', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'auth_is_pmo_admin_of_practice_project');
