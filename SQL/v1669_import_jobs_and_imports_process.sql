-- =============================================================================
-- v1669 — v1361 Migration Centre: import_jobs / import_job_rows + imports.process
-- PRD:  projectprd/v1361_migration_centre_and_bulk_import_engine_PRD.md
-- Plan: projectplan/v1361_migration_centre_and_bulk_import_engine_plan.md
--
-- public + sim tables, RLS via auth_user_can_access_account, private storage bucket
-- import-uploads, display_id trigger, background job imports.process (handler).
-- Idempotent. After run: Admin ID rule (admin SQL v272), redeploy background-job-worker,
-- re-run SQL/v1251_planner_table_wall.sql if Planner uses these tables.
-- =============================================================================

DO $$
DECLARE s TEXT;
BEGIN
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP
    EXECUTE format($t$
      CREATE TABLE IF NOT EXISTS %1$I.import_jobs (
        id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        display_id         TEXT NOT NULL DEFAULT '',
        account_id         UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
        project_id         UUID,
        app                TEXT NOT NULL DEFAULT 'platform'
                             CHECK (app IN ('platform', 'simulator', 'planner')),
        entity_key         TEXT NOT NULL CHECK (entity_key ~ '^[a-z][a-z0-9_]{1,62}$'),
        duplicate_mode     TEXT NOT NULL DEFAULT 'insert'
                             CHECK (duplicate_mode IN ('insert', 'update', 'skip')),
        status             TEXT NOT NULL DEFAULT 'draft'
                             CHECK (status IN (
                               'draft', 'uploaded', 'mapping', 'dry_run', 'awaiting_confirm',
                               'queued', 'processing', 'completed', 'failed', 'cancelled'
                             )),
        source_filename    TEXT,
        source_path        TEXT,
        source_bytes       BIGINT,
        row_count          INTEGER NOT NULL DEFAULT 0,
        pass_count         INTEGER NOT NULL DEFAULT 0,
        fail_count         INTEGER NOT NULL DEFAULT 0,
        skip_count         INTEGER NOT NULL DEFAULT 0,
        inserted_count     INTEGER NOT NULL DEFAULT 0,
        updated_count      INTEGER NOT NULL DEFAULT 0,
        progress_pct       INTEGER NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
        error_message      TEXT,
        mapping_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
        conversions_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
        summary_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by         UUID REFERENCES public.users(id) ON DELETE SET NULL,
        updated_by         UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at       TIMESTAMPTZ,
        is_deleted         BOOLEAN NOT NULL DEFAULT FALSE
      )$t$, s);

    EXECUTE format($t$
      CREATE TABLE IF NOT EXISTS %1$I.import_job_rows (
        id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        import_job_id      UUID NOT NULL REFERENCES %1$I.import_jobs(id) ON DELETE CASCADE,
        row_index          INTEGER NOT NULL,
        status             TEXT NOT NULL DEFAULT 'pending'
                             CHECK (status IN (
                               'pending', 'pass', 'fail', 'skipped', 'inserted', 'updated'
                             )),
        action             TEXT CHECK (action IS NULL OR action IN ('insert', 'update', 'skip')),
        payload            JSONB NOT NULL DEFAULT '{}'::jsonb,
        errors             TEXT[] NOT NULL DEFAULT '{}',
        warnings           TEXT[] NOT NULL DEFAULT '{}',
        existing_id        UUID,
        result_record_id   UUID,
        result_display_id  TEXT,
        created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (import_job_id, row_index)
      )$t$, s);

    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%1$s_import_jobs_account ON %1$I.import_jobs (account_id, created_at DESC)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%1$s_import_jobs_project ON %1$I.import_jobs (project_id, created_at DESC) WHERE project_id IS NOT NULL', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%1$s_import_jobs_status ON %1$I.import_jobs (status) WHERE COALESCE(is_deleted, FALSE) = FALSE', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%1$s_import_job_rows_job ON %1$I.import_job_rows (import_job_id, row_index)', s);

    EXECUTE format('ALTER TABLE %1$I.import_jobs ENABLE ROW LEVEL SECURITY', s);
    EXECUTE format('ALTER TABLE %1$I.import_job_rows ENABLE ROW LEVEL SECURITY', s);

    EXECUTE format('DROP POLICY IF EXISTS import_jobs_select ON %1$I.import_jobs', s);
    EXECUTE format('CREATE POLICY import_jobs_select ON %1$I.import_jobs FOR SELECT TO authenticated
      USING (public.auth_user_can_access_account(account_id) AND COALESCE(is_deleted, FALSE) = FALSE)', s);
    EXECUTE format('DROP POLICY IF EXISTS import_jobs_insert ON %1$I.import_jobs', s);
    EXECUTE format('CREATE POLICY import_jobs_insert ON %1$I.import_jobs FOR INSERT TO authenticated
      WITH CHECK (public.auth_user_can_access_account(account_id))', s);
    EXECUTE format('DROP POLICY IF EXISTS import_jobs_update ON %1$I.import_jobs', s);
    EXECUTE format('CREATE POLICY import_jobs_update ON %1$I.import_jobs FOR UPDATE TO authenticated
      USING (public.auth_user_can_access_account(account_id))
      WITH CHECK (public.auth_user_can_access_account(account_id))', s);
    EXECUTE format('DROP POLICY IF EXISTS import_jobs_delete ON %1$I.import_jobs', s);
    EXECUTE format('CREATE POLICY import_jobs_delete ON %1$I.import_jobs FOR DELETE TO authenticated
      USING (public.auth_user_can_access_account(account_id))', s);

    EXECUTE format('DROP POLICY IF EXISTS import_job_rows_select ON %1$I.import_job_rows', s);
    EXECUTE format($p$
      CREATE POLICY import_job_rows_select ON %1$I.import_job_rows FOR SELECT TO authenticated
      USING (EXISTS (
        SELECT 1 FROM %1$I.import_jobs j
         WHERE j.id = import_job_id
           AND public.auth_user_can_access_account(j.account_id)
           AND COALESCE(j.is_deleted, FALSE) = FALSE
      ))$p$, s);
    EXECUTE format('DROP POLICY IF EXISTS import_job_rows_insert ON %1$I.import_job_rows', s);
    EXECUTE format($p$
      CREATE POLICY import_job_rows_insert ON %1$I.import_job_rows FOR INSERT TO authenticated
      WITH CHECK (EXISTS (
        SELECT 1 FROM %1$I.import_jobs j
         WHERE j.id = import_job_id AND public.auth_user_can_access_account(j.account_id)
      ))$p$, s);
    EXECUTE format('DROP POLICY IF EXISTS import_job_rows_update ON %1$I.import_job_rows', s);
    EXECUTE format($p$
      CREATE POLICY import_job_rows_update ON %1$I.import_job_rows FOR UPDATE TO authenticated
      USING (EXISTS (
        SELECT 1 FROM %1$I.import_jobs j
         WHERE j.id = import_job_id AND public.auth_user_can_access_account(j.account_id)
      ))
      WITH CHECK (EXISTS (
        SELECT 1 FROM %1$I.import_jobs j
         WHERE j.id = import_job_id AND public.auth_user_can_access_account(j.account_id)
      ))$p$, s);
    EXECUTE format('DROP POLICY IF EXISTS import_job_rows_delete ON %1$I.import_job_rows', s);
    EXECUTE format($p$
      CREATE POLICY import_job_rows_delete ON %1$I.import_job_rows FOR DELETE TO authenticated
      USING (EXISTS (
        SELECT 1 FROM %1$I.import_jobs j
         WHERE j.id = import_job_id AND public.auth_user_can_access_account(j.account_id)
      ))$p$, s);

    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %1$I.import_jobs TO authenticated', s);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %1$I.import_job_rows TO authenticated', s);
    EXECUTE format('GRANT ALL ON %1$I.import_jobs TO service_role', s);
    EXECUTE format('GRANT ALL ON %1$I.import_job_rows TO service_role', s);

    -- Display ID trigger (Admin generate_display_id) when helper exists
    IF to_regprocedure('public.trg_apply_admin_display_id(text, text)') IS NOT NULL
       OR EXISTS (
         SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'trg_apply_admin_display_id'
       ) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_import_jobs_display_id ON %1$I.import_jobs', s);
      BEGIN
        EXECUTE format(
          'CREATE TRIGGER trg_import_jobs_display_id AFTER INSERT ON %1$I.import_jobs
           FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id(%L, %L)',
          s || '.import_jobs', 'display_id'
        );
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'v1669: display_id trigger skipped for %.import_jobs (%)', s, SQLERRM;
      END;
    END IF;
  END LOOP;
END $$;

-- Storage bucket for staging uploads
INSERT INTO storage.buckets (id, name, public)
VALUES ('import-uploads', 'import-uploads', FALSE)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS import_uploads_select ON storage.objects;
CREATE POLICY import_uploads_select ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'import-uploads'
    AND public.auth_user_can_access_account((split_part(name, '/', 1))::uuid)
  );

DROP POLICY IF EXISTS import_uploads_insert ON storage.objects;
CREATE POLICY import_uploads_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'import-uploads'
    AND public.auth_user_can_access_account((split_part(name, '/', 1))::uuid)
  );

DROP POLICY IF EXISTS import_uploads_update ON storage.objects;
CREATE POLICY import_uploads_update ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'import-uploads'
    AND public.auth_user_can_access_account((split_part(name, '/', 1))::uuid)
  );

DROP POLICY IF EXISTS import_uploads_delete ON storage.objects;
CREATE POLICY import_uploads_delete ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'import-uploads'
    AND public.auth_user_can_access_account((split_part(name, '/', 1))::uuid)
  );

-- Background job catalogue entry (handler — edge worker)
SELECT public.background_job_register(
  p_code => 'imports.process',
  p_name => 'Bulk import process',
  p_kind => 'handler',
  p_description => 'Processes large Migration Centre / bulk import jobs (parse, dry-run persist, commit batches). v1361.',
  p_owner_system => 'platform',
  p_timeout_seconds => 600,
  p_max_attempts => 5,
  p_backoff_schedule => ARRAY[60, 300, 1800, 7200],
  p_item_ttl_seconds => 86400,
  p_batch_size => 10,
  p_per_org_batch_cap => 2
);

-- Worker helper: mark job processing / complete (service role)
CREATE OR REPLACE FUNCTION public.import_job_set_progress(
  p_job_id UUID,
  p_status TEXT DEFAULT NULL,
  p_progress_pct INTEGER DEFAULT NULL,
  p_summary JSONB DEFAULT NULL,
  p_error TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.import_jobs
     SET status = COALESCE(p_status, status),
         progress_pct = COALESCE(p_progress_pct, progress_pct),
         summary_json = COALESCE(p_summary, summary_json),
         error_message = COALESCE(p_error, error_message),
         completed_at = CASE WHEN p_status IN ('completed', 'failed', 'cancelled') THEN NOW() ELSE completed_at END,
         updated_at = NOW()
   WHERE id = p_job_id;
  UPDATE sim.import_jobs
     SET status = COALESCE(p_status, status),
         progress_pct = COALESCE(p_progress_pct, progress_pct),
         summary_json = COALESCE(p_summary, summary_json),
         error_message = COALESCE(p_error, error_message),
         completed_at = CASE WHEN p_status IN ('completed', 'failed', 'cancelled') THEN NOW() ELSE completed_at END,
         updated_at = NOW()
   WHERE id = p_job_id;
END;
$$;

REVOKE ALL ON FUNCTION public.import_job_set_progress(UUID, TEXT, INTEGER, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.import_job_set_progress(UUID, TEXT, INTEGER, JSONB, TEXT) TO service_role;

INSERT INTO public.database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('import_jobs', 'Migration Centre / bulk import jobs (v1361)', false, true),
  ('import_job_rows', 'Per-row dry-run and commit results for import jobs (v1361)', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  updated_at = NOW();

NOTIFY pgrst, 'reload schema';
DO $$ BEGIN RAISE NOTICE 'v1669_import_jobs_and_imports_process.sql completed'; END $$;
