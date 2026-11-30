-- =====================================================================================
-- v1621 — Simulator: fix infinite recursion in the collaborative session rules
--         (v1360 finding F21)
-- =====================================================================================
-- Problem: every read of sim.simulation_runs failed with
--   42P17 infinite recursion detected in policy for relation "collaborative_session_participants"
-- so the Simulator dashboard could not load anyone's runs (HTTP 500).
-- v743's participants SELECT rule reads collaborative_session_participants inside itself, and the
-- collaborative_sessions SELECT rule reads participants, whose rule reads sessions again. Every rule
-- that looks at participants (simulation_runs, simulation_turns, turn_events, session scores, and
-- the participants INSERT / UPDATE rules) hit the loop.
-- Two comparisons in v743 were also wrong:
--   - participants: "other.session_id = session_id" compared the inner row with itself (always true);
--   - sessions: "csp.session_id = id" compared against the participant row's own id.
--
-- Fix: same access as v743 intended, with the membership checks in SECURITY DEFINER helpers that
-- read without RLS (v1016 pattern), so no rule calls back into another:
--   - sessions: the creator, or anyone on the session's roster;
--   - participants (roster): yourself, the session creator, or a fellow participant;
--   - participants insert / update: the session creator (unchanged; the join RPCs are SECURITY DEFINER);
--   - runs, turns, turn events: also visible to fellow participants who have joined (additive, as v743);
--   - session scores: the creator or a participant (as v746).
-- Own-row rules from v67 / v734_00 are untouched.
--
-- Safe to re-run. Runs as one transaction: the six tables are locked up front in a fixed order, so the
-- policy changes cannot deadlock with app reads part-way through (first attempt hit 40P01 while the
-- Simulator was reading simulation_runs). If the tables are busy for 15 s it stops cleanly; run it again.
-- =====================================================================================

BEGIN;

SET LOCAL lock_timeout = '15s';

LOCK TABLE
  sim.collaborative_sessions,
  sim.collaborative_session_participants,
  sim.simulation_runs,
  sim.simulation_turns,
  sim.turn_events,
  sim.collaborative_session_scores
IN ACCESS EXCLUSIVE MODE;

-- The signed-in user created the session.
CREATE OR REPLACE FUNCTION sim.auth_is_collab_session_creator(p_session_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = sim, public
SET row_security = off
AS $$
  SELECT p_session_id IS NOT NULL AND auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM sim.collaborative_sessions cs
    WHERE cs.id = p_session_id AND cs.created_by = auth.uid()
  );
$$;

-- The signed-in user is on the session's roster (any status), or has joined it (p_joined_only).
CREATE OR REPLACE FUNCTION sim.auth_is_collab_session_participant(p_session_id UUID, p_joined_only BOOLEAN DEFAULT FALSE)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = sim, public
SET row_security = off
AS $$
  SELECT p_session_id IS NOT NULL AND auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM sim.collaborative_session_participants csp
    WHERE csp.session_id = p_session_id
      AND csp.user_id = auth.uid()
      AND (NOT p_joined_only OR csp.status = 'joined')
  );
$$;

REVOKE ALL ON FUNCTION sim.auth_is_collab_session_creator(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION sim.auth_is_collab_session_participant(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sim.auth_is_collab_session_creator(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION sim.auth_is_collab_session_participant(UUID, BOOLEAN) TO authenticated;

COMMENT ON FUNCTION sim.auth_is_collab_session_creator(UUID) IS
  'v1621: true when the signed-in user created the collaborative session. Evaluated without RLS (no policy recursion).';
COMMENT ON FUNCTION sim.auth_is_collab_session_participant(UUID, BOOLEAN) IS
  'v1621: true when the signed-in user is on the collaborative session roster (joined only when p_joined_only). Evaluated without RLS (no policy recursion).';

-- Sessions
DROP POLICY IF EXISTS "collab_sessions_select_creator_or_participant" ON sim.collaborative_sessions;
CREATE POLICY "collab_sessions_select_creator_or_participant"
ON sim.collaborative_sessions FOR SELECT
USING (
    auth.uid() = created_by
    OR sim.auth_is_collab_session_participant(id)
);

-- Participants (roster)
DROP POLICY IF EXISTS "collab_participants_select_session_member" ON sim.collaborative_session_participants;
CREATE POLICY "collab_participants_select_session_member"
ON sim.collaborative_session_participants FOR SELECT
USING (
    auth.uid() = user_id
    OR sim.auth_is_collab_session_creator(session_id)
    OR sim.auth_is_collab_session_participant(session_id)
);

DROP POLICY IF EXISTS "collab_participants_insert_creator" ON sim.collaborative_session_participants;
CREATE POLICY "collab_participants_insert_creator"
ON sim.collaborative_session_participants FOR INSERT
WITH CHECK (sim.auth_is_collab_session_creator(session_id));

DROP POLICY IF EXISTS "collab_participants_update_creator" ON sim.collaborative_session_participants;
CREATE POLICY "collab_participants_update_creator"
ON sim.collaborative_session_participants FOR UPDATE
USING (sim.auth_is_collab_session_creator(session_id));

-- Runs, turns, turn events: fellow joined participants may read (additive SELECT, as v743).
DROP POLICY IF EXISTS "runs_select_collaborative_session_member" ON sim.simulation_runs;
CREATE POLICY "runs_select_collaborative_session_member"
ON sim.simulation_runs FOR SELECT
USING (
    collaborative_session_id IS NOT NULL
    AND sim.auth_is_collab_session_participant(collaborative_session_id, TRUE)
);

DROP POLICY IF EXISTS "simulation_turns_select_collaborative_session_member" ON sim.simulation_turns;
CREATE POLICY "simulation_turns_select_collaborative_session_member"
ON sim.simulation_turns FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM sim.simulation_runs r
        WHERE r.id = simulation_turns.run_id
          AND r.collaborative_session_id IS NOT NULL
          AND sim.auth_is_collab_session_participant(r.collaborative_session_id, TRUE)
    )
);

DROP POLICY IF EXISTS "turn_events_select_collaborative_session_member" ON sim.turn_events;
CREATE POLICY "turn_events_select_collaborative_session_member"
ON sim.turn_events FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM sim.simulation_runs r
        WHERE r.id = turn_events.run_id
          AND r.collaborative_session_id IS NOT NULL
          AND sim.auth_is_collab_session_participant(r.collaborative_session_id, TRUE)
    )
);

-- Session scores (v746)
DROP POLICY IF EXISTS "collab_session_scores_select_session_member" ON sim.collaborative_session_scores;
CREATE POLICY "collab_session_scores_select_session_member"
ON sim.collaborative_session_scores FOR SELECT
USING (
    sim.auth_is_collab_session_creator(session_id)
    OR sim.auth_is_collab_session_participant(session_id)
);

COMMIT;

-- Check (read-only): the rewritten policies no longer read the participants table directly.
SELECT tablename, policyname,
       position('collaborative_session_participants' IN coalesce(qual, '') || coalesce(with_check, '')) = 0 AS no_direct_participants_read
FROM pg_policies
WHERE schemaname = 'sim'
  AND policyname IN (
    'collab_sessions_select_creator_or_participant', 'collab_participants_select_session_member',
    'collab_participants_insert_creator', 'collab_participants_update_creator',
    'runs_select_collaborative_session_member', 'simulation_turns_select_collaborative_session_member',
    'turn_events_select_collaborative_session_member', 'collab_session_scores_select_session_member'
  )
ORDER BY tablename, policyname;
