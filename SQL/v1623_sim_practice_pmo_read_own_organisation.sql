-- =====================================================================================
-- v1623 — Simulator: PMO admins read only their own organisation's practice projects,
--         programmes and portfolios (v1360 finding F25)
-- =====================================================================================
-- Problem: v415 let any PMO admin read every practice project, programme and portfolio in the
-- system (policy USING public.is_pmo_admin_user()). A learner who founded their own workspace (and so
-- is its PMO admin) could read another user's practice projects.
--
-- Owner decision 2026-11-30: a PMO admin sees only their own organisation's practice records.
--
-- Practice records have no organisation column; a record belongs to its owner (user_id, the sign-in
-- id, as in v389). The PMO admin role is per person (user_roles has no organisation), so the rule is:
--   the reader is a PMO admin (public.is_user_pmo_admin, v556 — pmo / org / system / super admin)
--   AND the reader and the record's owner belong to the same organisation
--       (organisation owner, or an accepted organisation invitation — same membership as v1618).
-- A PMO admin still always sees their own records through the existing own-row rules. Other rules
-- (owner, member, portfolio / programme manager — v227, v389, v592c) are unchanged.
--
-- Safe to re-run. One transaction; the three tables are locked first so the rule change cannot
-- deadlock with app reads (see v1621). If they are busy for 15 s it stops cleanly; run it again.
-- =====================================================================================

BEGIN;

SET LOCAL lock_timeout = '15s';

LOCK TABLE sim.practice_portfolios, sim.practice_programmes, sim.practice_projects IN ACCESS EXCLUSIVE MODE;

-- True when the signed-in user is a PMO admin and shares an organisation with the given person
-- (p_owner_auth_id: a sign-in id, as stored in the practice tables' user_id).
CREATE OR REPLACE FUNCTION sim.auth_is_pmo_admin_for_practice_owner(p_owner_auth_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, sim
SET row_security = off
AS $$
  WITH people AS (
    SELECT u.id, (u.auth_user_id = auth.uid()) AS is_me
    FROM public.users u
    WHERE u.auth_user_id IN (auth.uid(), p_owner_auth_id)
  ),
  memberships AS (
    -- organisation owner
    SELECT a.id AS account_id, p.is_me, p.id AS user_id
    FROM public.accounts a
    JOIN people p ON p.id = a.owner_user_id
    WHERE COALESCE(a.is_deleted, FALSE) = FALSE
    UNION
    -- accepted organisation invitation
    SELECT oi.organisation_id, p.is_me, p.id
    FROM public.organisation_invitations oi
    JOIN people p ON p.id IN (oi.accepted_by_user_id, oi.invited_user_id)
    JOIN public.accounts a ON a.id = oi.organisation_id AND COALESCE(a.is_deleted, FALSE) = FALSE
    WHERE oi.invitation_status = 'accepted'
      AND COALESCE(oi.is_deleted, FALSE) = FALSE
  )
  SELECT
    auth.uid() IS NOT NULL
    AND p_owner_auth_id IS NOT NULL
    AND public.is_user_pmo_admin(auth.uid())
    AND EXISTS (
      SELECT 1
      FROM memberships mine
      JOIN memberships theirs ON theirs.account_id = mine.account_id
      WHERE mine.is_me
        AND (NOT theirs.is_me OR p_owner_auth_id = auth.uid())
    );
$$;

REVOKE ALL ON FUNCTION sim.auth_is_pmo_admin_for_practice_owner(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sim.auth_is_pmo_admin_for_practice_owner(UUID) TO authenticated;

COMMENT ON FUNCTION sim.auth_is_pmo_admin_for_practice_owner(UUID) IS
  'v1623: true when the signed-in user is a PMO admin and shares an organisation (owner or accepted invitation) with the given practice-record owner (sign-in id). Evaluated without RLS.';

DROP POLICY IF EXISTS "practice_projects_pmo_admin_select" ON sim.practice_projects;
CREATE POLICY "practice_projects_pmo_admin_select"
  ON sim.practice_projects
  FOR SELECT
  TO authenticated
  USING (sim.auth_is_pmo_admin_for_practice_owner(user_id));

DROP POLICY IF EXISTS "practice_programmes_pmo_admin_select" ON sim.practice_programmes;
CREATE POLICY "practice_programmes_pmo_admin_select"
  ON sim.practice_programmes
  FOR SELECT
  TO authenticated
  USING (sim.auth_is_pmo_admin_for_practice_owner(user_id));

DROP POLICY IF EXISTS "practice_portfolios_pmo_admin_select" ON sim.practice_portfolios;
CREATE POLICY "practice_portfolios_pmo_admin_select"
  ON sim.practice_portfolios
  FOR SELECT
  TO authenticated
  USING (sim.auth_is_pmo_admin_for_practice_owner(user_id));

COMMENT ON POLICY "practice_projects_pmo_admin_select" ON sim.practice_projects IS
  'v1623: PMO admins read practice projects whose owner is in their own organisation (was: every organisation, v415).';
COMMENT ON POLICY "practice_programmes_pmo_admin_select" ON sim.practice_programmes IS
  'v1623: PMO admins read practice programmes whose owner is in their own organisation (was: every organisation, v415).';
COMMENT ON POLICY "practice_portfolios_pmo_admin_select" ON sim.practice_portfolios IS
  'v1623: PMO admins read practice portfolios whose owner is in their own organisation (was: every organisation, v415).';

COMMIT;

-- Check (read-only): the three rules now use the organisation-scoped helper.
SELECT tablename, policyname,
       position('auth_is_pmo_admin_for_practice_owner' IN coalesce(qual, '')) > 0 AS scoped_to_own_organisation
FROM pg_policies
WHERE schemaname = 'sim'
  AND policyname IN ('practice_projects_pmo_admin_select', 'practice_programmes_pmo_admin_select', 'practice_portfolios_pmo_admin_select')
ORDER BY tablename;
