-- v1758 — Simulator: learners can create (and change) their own practice projects again.
-- Found by the v1374 AE-01 gate: "New practice project" always failed.
--
-- sim.practice_projects.user_id references auth.users(id), and sim.auth_owns_practice_project (v1622)
-- checks user_id = auth.uid(). The v242 rule "practice_projects_user_access" instead compared user_id with
-- sim.get_current_user_id(), which returns the public.users id — a different value. No id satisfies both,
-- so every insert from the Simulator page was refused (only seeded projects exist).
-- This replaces that one rule with the same owner check on the sign-in id. Still only the learner's own rows
-- (rule 81); the organisation-scoped PMO read rule (v1623) and membership rules are unchanged.
-- Safe to run more than once.

DROP POLICY IF EXISTS "practice_projects_user_access" ON sim.practice_projects;
CREATE POLICY "practice_projects_user_access" ON sim.practice_projects
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- Check: one row, the new expression.
SELECT policyname, cmd, qual, with_check
  FROM pg_policies
 WHERE schemaname = 'sim' AND tablename = 'practice_projects' AND policyname = 'practice_projects_user_access';
