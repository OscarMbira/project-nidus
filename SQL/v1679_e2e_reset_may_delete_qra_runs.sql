-- v1679: E2E reset may delete immutable QRA saved analyses
-- Why: public.e2e_reset_test_organisation stalled on qra_runs / qra_run_task_stats /
-- projects because trg_qra_*_immutable refuse DELETE. Flagged test organisations must
-- be wipeable so the production-readiness gate can re-provision.
-- Scope: public + sim QRA immutability triggers only; normal users still cannot delete.

CREATE OR REPLACE FUNCTION public.qra_runs_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'A saved analysis cannot be deleted';
  END IF;
  IF COALESCE(btrim(OLD.display_id), '') = ''
     AND NEW.display_id IS DISTINCT FROM OLD.display_id
     AND NEW.summary IS NOT DISTINCT FROM OLD.summary
     AND NEW.inputs_snapshot IS NOT DISTINCT FROM OLD.inputs_snapshot
     AND NEW.iterations = OLD.iterations AND NEW.seed = OLD.seed THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A saved analysis cannot be changed';
END;
$$;

CREATE OR REPLACE FUNCTION sim.qra_runs_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'A saved analysis cannot be deleted';
  END IF;
  IF COALESCE(btrim(OLD.display_id), '') = ''
     AND NEW.display_id IS DISTINCT FROM OLD.display_id
     AND NEW.summary IS NOT DISTINCT FROM OLD.summary
     AND NEW.inputs_snapshot IS NOT DISTINCT FROM OLD.inputs_snapshot
     AND NEW.iterations = OLD.iterations AND NEW.seed = OLD.seed THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A saved analysis cannot be changed';
END;
$$;

CREATE OR REPLACE FUNCTION public.qra_stats_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Saved analysis results cannot be changed';
END;
$$;

CREATE OR REPLACE FUNCTION sim.qra_stats_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Saved analysis results cannot be changed';
END;
$$;
