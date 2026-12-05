-- =====================================================================================
-- v1674 — Keep public.user_projects in step with real project access (v1360 gate finding F39)
-- =====================================================================================
-- Problem (found by the v1360 PS-02 scenario, 2026-12-04):
--   About 60 tables (defects, test cases / suites / runs / environments, lessons, daily logs, issue
--   reports, plans, quality strategies, work packages, …) still let people in only through the old
--   public.user_projects table (or as a PMO admin of the organisation). No app screen writes
--   user_projects: people get project access through the named Project Manager, an accepted
--   project membership, or a project role in user_roles. So in a new organisation a Project Manager
--   or team member is refused (HTTP 403) when they log a defect, add a test case, etc.
--   v826 back-filled user_projects for demo users only (and across every organisation's projects —
--   since removed by v1362); v1619 fixed one table.
--
-- Fix: user_projects is kept in step with the three real sources of project access, so every rule
--   that still reads it works without rewriting ~60 tables' rules one by one:
--     * the project's named Project Manager           -> access_level 'admin'
--     * an active project role in user_roles          -> by role (v826 mapping: owner / admin / member)
--     * an active, accepted project membership        -> 'member'
--   The highest level wins. Rows this sync creates are marked project_role = 'Project access (synced)'.
--   Only marked rows are changed or removed by the sync; rows created by hand are never touched.
--   When a person loses every source of access, their synced row is soft-deleted (access removed).
--   Rows stay within the project's own organisation (each source is per project), so nothing is
--   shared across organisations (rule 81).
--
-- Run: once, on its own. Idempotent (safe to re-run). Result: the counts at the end.
-- Undo: DROP the three triggers, the two functions and policy_user_projects_project_team_read; synced rows can be removed with
--   UPDATE public.user_projects SET is_deleted = TRUE, is_active = FALSE WHERE project_role = 'Project access (synced)';
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.user_projects_sync(p_user_id UUID, p_project_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_marker CONSTANT TEXT := 'Project access (synced)';
  v_rank INT := 0;   -- 0 none, 1 member, 2 admin, 3 owner
  v_level TEXT;
  v_row public.user_projects%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_project_id IS NULL THEN
    RETURN;
  END IF;

  -- Named Project Manager of a live project
  IF EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id = p_project_id AND p.project_manager_user_id = p_user_id AND COALESCE(p.is_deleted, FALSE) = FALSE
  ) THEN
    v_rank := 2;
  END IF;

  -- Active project role (v826 mapping)
  SELECT GREATEST(v_rank, COALESCE(MAX(
    CASE
      WHEN r.role_name IN ('system_admin', 'account_owner') THEN 3
      WHEN r.role_name IN ('pmo_admin', 'project_board_member', 'project_sponsor', 'programme_manager',
                           'project_manager', 'pm_team_manager', 'pm_project_assurance', 'pm_quality_assurance',
                           'pm_change_authority', 'executive', 'portfolio_manager') THEN 2
      ELSE 1
    END), 0))
  INTO v_rank
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = p_user_id AND ur.project_id = p_project_id
    AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE;

  -- Accepted, active project membership
  IF v_rank < 1 AND EXISTS (
    SELECT 1 FROM public.project_memberships pm
    WHERE pm.user_id = p_user_id AND pm.project_id = p_project_id
      AND COALESCE(pm.is_active, TRUE) = TRUE AND pm.invitation_status = 'accepted'
  ) THEN
    v_rank := 1;
  END IF;

  -- The project itself must be live
  IF v_rank > 0 AND NOT EXISTS (
    SELECT 1 FROM public.projects p WHERE p.id = p_project_id AND COALESCE(p.is_deleted, FALSE) = FALSE
  ) THEN
    v_rank := 0;
  END IF;

  v_level := CASE v_rank WHEN 3 THEN 'owner' WHEN 2 THEN 'admin' WHEN 1 THEN 'member' END;

  SELECT * INTO v_row FROM public.user_projects up WHERE up.user_id = p_user_id AND up.project_id = p_project_id;

  IF v_level IS NOT NULL THEN
    IF v_row.id IS NULL THEN
      INSERT INTO public.user_projects (user_id, project_id, project_role, access_level, is_active, is_deleted, created_by)
      VALUES (p_user_id, p_project_id, v_marker, v_level, TRUE, FALSE, p_user_id)
      ON CONFLICT (user_id, project_id) DO NOTHING;
    ELSIF v_row.project_role = v_marker
      AND (v_row.access_level IS DISTINCT FROM v_level OR v_row.is_active IS NOT TRUE OR v_row.is_deleted IS TRUE) THEN
      UPDATE public.user_projects
      SET access_level = v_level, is_active = TRUE, is_deleted = FALSE, deleted_at = NULL, deleted_by = NULL, updated_at = NOW()
      WHERE id = v_row.id;
    ELSIF v_row.project_role IS DISTINCT FROM v_marker AND v_row.is_deleted IS TRUE THEN
      -- A hand-made row that was removed earlier: give access back through a synced row.
      UPDATE public.user_projects
      SET project_role = v_marker, access_level = v_level, is_active = TRUE, is_deleted = FALSE,
          deleted_at = NULL, deleted_by = NULL, updated_at = NOW()
      WHERE id = v_row.id;
    END IF;
  ELSIF v_row.id IS NOT NULL AND v_row.project_role = v_marker AND COALESCE(v_row.is_deleted, FALSE) = FALSE THEN
    UPDATE public.user_projects
    SET is_active = FALSE, is_deleted = TRUE, deleted_at = NOW(), updated_at = NOW()
    WHERE id = v_row.id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.user_projects_sync(UUID, UUID) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.user_projects_sync(UUID, UUID) IS
  'v1674: keeps the synced user_projects row of one person on one project in step with the named Project Manager, project roles (user_roles) and accepted memberships. Hand-made rows are left alone.';

CREATE OR REPLACE FUNCTION public.trg_user_projects_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
BEGIN
  IF TG_TABLE_NAME = 'projects' THEN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      PERFORM public.user_projects_sync(OLD.project_manager_user_id, OLD.id);
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      PERFORM public.user_projects_sync(NEW.project_manager_user_id, NEW.id);
    END IF;
  ELSE
    -- project_memberships / user_roles (user_roles rows without a project are ignored)
    IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.project_id IS NOT NULL THEN
      PERFORM public.user_projects_sync(OLD.user_id, OLD.project_id);
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.project_id IS NOT NULL THEN
      PERFORM public.user_projects_sync(NEW.user_id, NEW.project_id);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_user_projects_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_user_projects_sync_memberships ON public.project_memberships;
CREATE TRIGGER trg_user_projects_sync_memberships
  AFTER INSERT OR DELETE OR UPDATE OF user_id, project_id, is_active, invitation_status
  ON public.project_memberships
  FOR EACH ROW EXECUTE FUNCTION public.trg_user_projects_sync();

DROP TRIGGER IF EXISTS trg_user_projects_sync_user_roles ON public.user_roles;
CREATE TRIGGER trg_user_projects_sync_user_roles
  AFTER INSERT OR DELETE OR UPDATE OF user_id, project_id, role_id, is_active, is_deleted
  ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.trg_user_projects_sync();

DROP TRIGGER IF EXISTS trg_user_projects_sync_projects ON public.projects;
CREATE TRIGGER trg_user_projects_sync_projects
  AFTER INSERT OR DELETE OR UPDATE OF project_manager_user_id, is_deleted
  ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.trg_user_projects_sync();

-- People on a project see who else is on it (risk / issue owner and author lists read user_projects; before this
-- only one's own row was readable, so those lists showed one person). The set helper runs without row security,
-- so this cannot recurse (the v92 / v180 problem). Organisation-scoped (rule 81).
DROP POLICY IF EXISTS policy_user_projects_project_team_read ON public.user_projects;
CREATE POLICY policy_user_projects_project_team_read ON public.user_projects
  FOR SELECT TO authenticated
  USING (project_id IN (SELECT public.auth_user_accessible_project_ids()));

-- Back-fill: every person who has project access today.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.project_manager_user_id AS user_id, p.id AS project_id
    FROM public.projects p
    WHERE p.project_manager_user_id IS NOT NULL AND COALESCE(p.is_deleted, FALSE) = FALSE
    UNION
    SELECT pm.user_id, pm.project_id FROM public.project_memberships pm
    WHERE pm.user_id IS NOT NULL AND COALESCE(pm.is_active, TRUE) = TRUE AND pm.invitation_status = 'accepted'
    UNION
    SELECT ur.user_id, ur.project_id FROM public.user_roles ur
    WHERE ur.project_id IS NOT NULL AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE
  LOOP
    PERFORM public.user_projects_sync(r.user_id, r.project_id);
  END LOOP;
END;
$$;

-- Result
SELECT
  COUNT(*) FILTER (WHERE project_role = 'Project access (synced)' AND COALESCE(is_deleted, FALSE) = FALSE) AS synced_rows_active,
  COUNT(*) FILTER (WHERE project_role IS DISTINCT FROM 'Project access (synced)' AND COALESCE(is_deleted, FALSE) = FALSE) AS hand_made_rows_active
FROM public.user_projects;
