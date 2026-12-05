-- =============================================================================
-- v1670 — v1361: authenticated enqueue + worker load/commit helpers for import jobs
-- Run after v1669. Idempotent.
-- =============================================================================

-- Members of the account may queue processing for their own import job
CREATE OR REPLACE FUNCTION public.enqueue_import_job(p_job_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_job public.import_jobs;
  v_id UUID;
BEGIN
  SELECT * INTO v_job FROM public.import_jobs WHERE id = p_job_id AND COALESCE(is_deleted, FALSE) = FALSE;
  IF v_job.id IS NULL THEN
    SELECT * INTO v_job FROM sim.import_jobs WHERE id = p_job_id AND COALESCE(is_deleted, FALSE) = FALSE;
  END IF;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'Import job not found' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.auth_user_can_access_account(v_job.account_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  UPDATE public.import_jobs
     SET status = 'queued', updated_at = NOW()
   WHERE id = p_job_id;
  UPDATE sim.import_jobs
     SET status = 'queued', updated_at = NOW()
   WHERE id = p_job_id;

  v_id := public.enqueue_background_job(
    'imports.process',
    jsonb_build_object('job_id', p_job_id, 'app', v_job.app, 'entity_key', v_job.entity_key),
    NOW(),
    'imports.process:' || p_job_id::text,
    v_job.account_id
  );
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_import_job(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enqueue_import_job(UUID) TO authenticated, service_role;

-- Service-role: load job + pass rows awaiting commit
CREATE OR REPLACE FUNCTION public.import_job_worker_load(p_job_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, sim, extensions
SET row_security = off
AS $$
DECLARE
  v_job RECORD;
  v_rows JSONB;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_job FROM public.import_jobs WHERE id = p_job_id;
  IF v_job.id IS NULL THEN
    SELECT * INTO v_job FROM sim.import_jobs WHERE id = p_job_id;
  END IF;
  IF v_job.id IS NULL THEN
    RETURN jsonb_build_object('skip', 'missing');
  END IF;
  IF v_job.status IN ('completed', 'cancelled') THEN
    RETURN jsonb_build_object('skip', v_job.status);
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.row_index), '[]'::jsonb)
    INTO v_rows
    FROM (
      SELECT * FROM public.import_job_rows WHERE import_job_id = p_job_id AND status IN ('pass', 'pending')
      UNION ALL
      SELECT * FROM sim.import_job_rows WHERE import_job_id = p_job_id AND status IN ('pass', 'pending')
    ) r;

  RETURN jsonb_build_object(
    'id', v_job.id,
    'account_id', v_job.account_id,
    'project_id', v_job.project_id,
    'app', v_job.app,
    'entity_key', v_job.entity_key,
    'duplicate_mode', v_job.duplicate_mode,
    'status', v_job.status,
    'source_path', v_job.source_path,
    'rows', v_rows,
    'summary_json', v_job.summary_json
  );
END;
$$;

REVOKE ALL ON FUNCTION public.import_job_worker_load(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.import_job_worker_load(UUID) TO service_role;

-- Mark stored pass rows as inserted/skipped when client already committed sync,
-- or when summary says dry_run_only (large file validation complete).
CREATE OR REPLACE FUNCTION public.import_job_worker_commit(p_job_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, sim, extensions
SET row_security = off
AS $$
DECLARE
  v_job RECORD;
  v_mode TEXT;
  v_pass INT := 0;
  v_fail INT := 0;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_job FROM public.import_jobs WHERE id = p_job_id;
  IF v_job.id IS NULL THEN
    SELECT * INTO v_job FROM sim.import_jobs WHERE id = p_job_id;
  END IF;
  IF v_job.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'missing');
  END IF;

  v_mode := COALESCE(v_job.summary_json->>'worker_mode', 'finalize');

  -- finalize: counts from existing row statuses (client sync commit or dry-run persist)
  SELECT
    COUNT(*) FILTER (WHERE status IN ('pass', 'inserted', 'updated')),
    COUNT(*) FILTER (WHERE status = 'fail')
    INTO v_pass, v_fail
  FROM (
    SELECT status FROM public.import_job_rows WHERE import_job_id = p_job_id
    UNION ALL
    SELECT status FROM sim.import_job_rows WHERE import_job_id = p_job_id
  ) x;

  UPDATE public.import_jobs SET
    pass_count = COALESCE(v_pass, 0),
    fail_count = COALESCE(v_fail, 0),
    summary_json = COALESCE(summary_json, '{}'::jsonb) || jsonb_build_object(
      'worker_mode', v_mode,
      'finalized_at', NOW()
    ),
    updated_at = NOW()
  WHERE id = p_job_id;

  UPDATE sim.import_jobs SET
    pass_count = COALESCE(v_pass, 0),
    fail_count = COALESCE(v_fail, 0),
    summary_json = COALESCE(summary_json, '{}'::jsonb) || jsonb_build_object(
      'worker_mode', v_mode,
      'finalized_at', NOW()
    ),
    updated_at = NOW()
  WHERE id = p_job_id;

  RETURN jsonb_build_object('ok', true, 'pass', v_pass, 'fail', v_fail, 'mode', v_mode);
END;
$$;

REVOKE ALL ON FUNCTION public.import_job_worker_commit(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.import_job_worker_commit(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
DO $$ BEGIN RAISE NOTICE 'v1670_import_job_worker_rpcs_and_enqueue.sql completed'; END $$;
