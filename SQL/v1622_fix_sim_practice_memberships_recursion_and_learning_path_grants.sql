-- =====================================================================================
-- v1622 — Simulator: practice project memberships rule recursion; learning path grants
--         (v1360 findings F23, F24)
-- =====================================================================================
-- F23 Problem: every read of sim.practice_project_memberships, and of every table whose rule looks at
-- it (sim.milestones and others), failed with
--   42P17 infinite recursion detected in policy for relation "practice_project_memberships"
-- v389's rule finds "projects I am a member of" by reading practice_project_memberships inside its
-- own rule. The Simulator PM dashboard's milestone summary failed (HTTP 500).
-- Fix: same access as v389 — your own rows, every row of a practice project you own, every row of a
-- practice project you are an active member of — with the owner / member checks in SECURITY DEFINER
-- helpers that read without RLS (v1016 pattern). The insert / update check is unchanged.
--
-- F24 Problem: sim.learning_paths and sim.learning_path_progress (v734_02) have RLS rules but were
-- never granted to signed-in users, so the Learning Path page got HTTP 403 (42501). Fix: grant
-- SELECT on paths and SELECT / INSERT / UPDATE on progress; the v734_02 rules still apply
-- (active paths only; progress rows are the user's own).
--
-- Safe to re-run. One transaction; the memberships table is locked first so the rule change cannot
-- deadlock with app reads (see v1621). If it is busy for 15 s it stops cleanly; run it again.
-- =====================================================================================

BEGIN;

SET LOCAL lock_timeout = '15s';

LOCK TABLE sim.practice_project_memberships IN ACCESS EXCLUSIVE MODE;

-- The signed-in user owns the practice project.
CREATE OR REPLACE FUNCTION sim.auth_owns_practice_project(p_practice_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = sim, public
SET row_security = off
AS $$
  SELECT p_practice_project_id IS NOT NULL AND auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM sim.practice_projects pp
    WHERE pp.id = p_practice_project_id
      AND pp.user_id = auth.uid()
      AND COALESCE(pp.is_deleted, FALSE) = FALSE
  );
$$;

-- The signed-in user is an active member of the practice project.
CREATE OR REPLACE FUNCTION sim.auth_is_practice_project_member(p_practice_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = sim, public
SET row_security = off
AS $$
  SELECT p_practice_project_id IS NOT NULL AND auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM sim.practice_project_memberships m
    WHERE m.practice_project_id = p_practice_project_id
      AND m.user_id = auth.uid()
      AND m.is_active = TRUE
  );
$$;

REVOKE ALL ON FUNCTION sim.auth_owns_practice_project(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION sim.auth_is_practice_project_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sim.auth_owns_practice_project(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION sim.auth_is_practice_project_member(UUID) TO authenticated;

COMMENT ON FUNCTION sim.auth_owns_practice_project(UUID) IS
  'v1622: true when the signed-in user owns the practice project. Evaluated without RLS (no policy recursion).';
COMMENT ON FUNCTION sim.auth_is_practice_project_member(UUID) IS
  'v1622: true when the signed-in user is an active member of the practice project. Evaluated without RLS (no policy recursion).';

DROP POLICY IF EXISTS "practice_memberships_user_access" ON sim.practice_project_memberships;
CREATE POLICY "practice_memberships_user_access" ON sim.practice_project_memberships
  FOR ALL TO authenticated
  USING (
    user_id = auth.uid()
    OR sim.auth_owns_practice_project(practice_project_id)
    OR sim.auth_is_practice_project_member(practice_project_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    OR sim.auth_owns_practice_project(practice_project_id)
  );

COMMENT ON POLICY "practice_memberships_user_access" ON sim.practice_project_memberships IS
  'v1622 (v389 access): own rows; all rows of practice projects you own or are an active member of; the owner manages memberships. Checks via SECURITY DEFINER helpers (no recursion).';

-- F24: learning paths
GRANT SELECT ON sim.learning_paths TO authenticated;
GRANT SELECT, INSERT, UPDATE ON sim.learning_path_progress TO authenticated;

COMMIT;

-- Check (read-only): every rule on the memberships table, and the learning path grants.
SELECT 'policy' AS kind, policyname AS name,
       position('practice_project_memberships' IN coalesce(qual, '') || coalesce(with_check, '')) = 0 AS ok
FROM pg_policies
WHERE schemaname = 'sim' AND tablename = 'practice_project_memberships'
UNION ALL
SELECT 'grant', table_name || ': ' || string_agg(privilege_type, ', ' ORDER BY privilege_type), TRUE
FROM information_schema.role_table_grants
WHERE table_schema = 'sim' AND grantee = 'authenticated'
  AND table_name IN ('learning_paths', 'learning_path_progress')
GROUP BY table_name
ORDER BY kind, name;
