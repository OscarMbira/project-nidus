-- =====================================================================================
-- v1675 — Platform schedule baselines can be saved (v1360 gate finding F47)
-- =====================================================================================
-- Problem (v1360 PS-01 step 09, 2026-12-04): public.project_baselines has only a read rule (v139). Saving a
--   schedule baseline (Plan & Schedule › Baselines › New Schedule Baseline — packages/planning scheduleData.js
--   inserts the row directly) is refused with HTTP 403 for everyone, Project Managers included.
--   The Simulator twin (sim.project_baselines) has had a full rule since v1242.
-- Fix: people on the project (or a PMO admin of its organisation) may add and edit the project's baselines.
--   Approval and activation stay in the approve_schedule_baseline / activate_schedule_baseline functions.
--   Organisation-scoped set helper, computed once per query (rule 81).
-- Run: once, on its own. Idempotent.
-- =====================================================================================

ALTER TABLE public.project_baselines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_project_baselines_insert ON public.project_baselines;
CREATE POLICY policy_project_baselines_insert ON public.project_baselines
  FOR INSERT TO authenticated
  WITH CHECK (project_id IN (SELECT public.auth_user_accessible_project_ids()));

DROP POLICY IF EXISTS policy_project_baselines_update ON public.project_baselines;
CREATE POLICY policy_project_baselines_update ON public.project_baselines
  FOR UPDATE TO authenticated
  USING (project_id IN (SELECT public.auth_user_accessible_project_ids()))
  WITH CHECK (project_id IN (SELECT public.auth_user_accessible_project_ids()));

-- Result: the rules on the table
SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'project_baselines' ORDER BY cmd, policyname;
