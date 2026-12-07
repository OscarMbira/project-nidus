-- =============================================================================
-- v1683 — The PM dashboard's figures in one call (v1360 F77, F45 part 7)
-- =============================================================================
-- The Platform PM dashboard sent 13 separate requests for its figures at sign-in:
--   * Health summary widget (9): project budget, open risks, open issues, latest
--     EVM snapshot, open change requests, change requests pending approval, open
--     quality items, open defects, project team;
--   * Stat cards widget (4): active work packages, quality activities, pending
--     checkpoint reports, lessons logged.
-- On the current database size every request queues behind the others. This
-- function returns the same figures, with the same filters, in one request.
--
-- Security: SECURITY INVOKER (the default). Every table read goes through the
-- caller's own row-level rules, exactly like the separate reads it replaces
-- (rule 81). A project the caller cannot see gives zero counts, as before.
--
-- Safe to run more than once. The app falls back to the separate reads until
-- this runs.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.pm_dashboard_counts(p_project_id UUID)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'project_id', p_project_id,
    'budget_amount', (SELECT p.budget_amount FROM public.projects p WHERE p.id = p_project_id),

    -- Open risks by level (same statuses as projectHealthSummaryService.js).
    'risks', (
      SELECT jsonb_build_object(
               'total', count(*),
               'critical', count(*) FILTER (WHERE r.risk_level = 'critical'),
               'high', count(*) FILTER (WHERE r.risk_level = 'high'))
        FROM public.risks r
       WHERE r.project_id = p_project_id
         AND r.is_deleted = FALSE
         AND r.status IN ('identified', 'assessed', 'mitigated', 'monitored')),

    -- Open issues by severity.
    'issues', (
      SELECT jsonb_build_object(
               'total', count(*),
               'critical', count(*) FILTER (WHERE i.severity = 'critical'),
               'high', count(*) FILTER (WHERE i.severity = 'high'))
        FROM public.issues i
       WHERE i.project_id = p_project_id
         AND i.is_deleted = FALSE
         AND i.status IN ('new', 'assigned', 'in_progress', 'resolved', 'reopened')),

    -- Open defects by severity.
    'defects', (
      SELECT jsonb_build_object(
               'total', count(*),
               'critical', count(*) FILTER (WHERE d.severity = 'critical'),
               'high', count(*) FILTER (WHERE d.severity = 'high'))
        FROM public.defects d
       WHERE d.project_id = p_project_id
         AND d.is_deleted = FALSE
         AND d.status NOT IN ('closed', 'resolved', 'cancelled')),

    -- Latest EVM snapshot (the whole row, as the client read it).
    'evm_snapshot', (
      SELECT to_jsonb(s)
        FROM public.project_evm_snapshots s
       WHERE s.project_id = p_project_id
       ORDER BY s.period_date DESC
       LIMIT 1),

    'changes_open', (
      SELECT count(*) FROM public.change_requests c
       WHERE c.project_id = p_project_id
         AND c.status NOT IN ('implemented', 'rejected', 'cancelled', 'closed', 'withdrawn')),
    'changes_pending_approval', (
      SELECT count(*) FROM public.change_requests c
       WHERE c.project_id = p_project_id AND c.status = 'pending_approval'),

    'quality_open', (
      SELECT count(*) FROM public.quality_register q
       WHERE q.project_id = p_project_id
         AND q.quality_status NOT IN ('closed', 'resolved', 'cancelled')),

    -- Distinct people holding an active role on the project.
    'team_size', (
      SELECT count(DISTINCT ur.user_id) FROM public.user_roles ur
       WHERE ur.project_id = p_project_id AND ur.is_active = TRUE AND ur.user_id IS NOT NULL),

    -- Stat cards (same filters as PmStatsCardsWidget.jsx).
    'work_packages_active', (
      SELECT count(*) FROM public.work_packages w
       WHERE w.project_id = p_project_id
         AND w.is_deleted = FALSE
         AND w.status IN ('authorized', 'accepted', 'in_progress')),
    'quality_activities', (
      SELECT count(*) FROM public.quality_activities_view qa
       WHERE qa.project_id = p_project_id),
    'pending_reports', (
      SELECT count(*) FROM public.checkpoint_reports cr
       WHERE cr.project_id = p_project_id AND cr.status IN ('draft', 'submitted')),
    'lessons_logged', (
      SELECT count(*) FROM public.lessons_learned ll
       WHERE ll.project_id = p_project_id AND ll.is_deleted = FALSE)
  );
$$;

REVOKE ALL ON FUNCTION public.pm_dashboard_counts(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pm_dashboard_counts(UUID) TO authenticated;

COMMENT ON FUNCTION public.pm_dashboard_counts(UUID) IS
  'v1360 F77: the Platform PM dashboard''s health summary and stat card figures for one project in one call. SECURITY INVOKER: the caller''s row-level rules apply, as for the separate reads it replaces.';

SELECT 'v1683 pm_dashboard_counts installed' AS status
 WHERE EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'pm_dashboard_counts');
