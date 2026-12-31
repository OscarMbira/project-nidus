-- =============================================================================
-- v1712 — v1369 Offline site and field capture (module 4, 'field_capture') — foundation
-- PRD: projectprd/v1369_offline_field_capture_PRD.md · Plan: projectplan/v1369_offline_field_capture_plan.md
--
--   public.field_capture_settings            Admin defaults row (account_id NULL) + one optional row per organisation (F11)
--   public.field_capture_register_settings   per organisation × register_key: works offline, record location (F1, F4)
--   public|sim.field_capture_meta            one row per record / task changed from the offline engine: capture time
--                                            (phone clock), sync time, location, device (F4, Audit tab)
--   public|sim.field_capture_changes         one row per synced change (client id): idempotency and the history of
--                                            clashes, incl. the value not chosen (F5)
--   public|sim.field_capture_offline_projects  projects a person keeps on the phone (F2, limit from settings)
--   public.field_capture_device_status       per person × app × device: counts only, no content (F6 PMO view)
--   public|sim.task_progress_notes           progress notes on a task, with photos (F8; online and offline)
--   local_registers.behaviour.field_capture  system defaults for the 9 field registers (F1, F4)
--   local_register_fields.field_type 'photos' new register field type (F3)
--   Storage bucket field-capture-photos      private; path <platform|simulator>/<project_id>/<photo_id>.jpg
--
-- Every new table has row-level security on and no client grants except task_progress_notes (read through the
-- task's project) and the photos bucket (project access). Platform, Simulator and Planner use the SECURITY
-- DEFINER functions in v1713 (rule 81).
-- Idempotent. Run order: v1712 → v1713 → v1714 → v1715 → Admin v287 → re-run v1251 (Planner wall) → v1716 (tests).
-- =============================================================================

-- ── 1. Settings (F11) ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.field_capture_settings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id            UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  max_offline_projects  INTEGER NOT NULL DEFAULT 5 CHECK (max_offline_projects BETWEEN 1 AND 20),
  pack_window_days      INTEGER NOT NULL DEFAULT 90 CHECK (pack_window_days BETWEEN 7 AND 365),
  storage_cap_mb        INTEGER NOT NULL DEFAULT 500 CHECK (storage_cap_mb BETWEEN 50 AND 4000),
  photos_per_field      INTEGER NOT NULL DEFAULT 10 CHECK (photos_per_field BETWEEN 1 AND 50),
  photos_per_record     INTEGER NOT NULL DEFAULT 20 CHECK (photos_per_record BETWEEN 1 AND 100),
  photo_long_side_px    INTEGER NOT NULL DEFAULT 1600 CHECK (photo_long_side_px BETWEEN 800 AND 3000),
  clear_after_days      INTEGER NOT NULL DEFAULT 30 CHECK (clear_after_days BETWEEN 1 AND 365),
  updated_by            UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_admin      UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_field_capture_photo_limits CHECK (photos_per_field <= photos_per_record)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_field_capture_settings_account
  ON public.field_capture_settings (COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid));
INSERT INTO public.field_capture_settings (account_id)
SELECT NULL
WHERE NOT EXISTS (SELECT 1 FROM public.field_capture_settings WHERE account_id IS NULL);
COMMENT ON TABLE public.field_capture_settings IS
  'v1369: Offline field capture settings. Row with account_id NULL = system defaults (Admin, v287); other rows = organisation overrides (PMO admin, v1713).';

CREATE TABLE IF NOT EXISTS public.field_capture_register_settings (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  register_key     VARCHAR(100) NOT NULL,
  works_offline    BOOLEAN NOT NULL DEFAULT FALSE,
  record_location  BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, register_key)
);
COMMENT ON TABLE public.field_capture_register_settings IS
  'v1369: per organisation, which registers work offline and record location (overrides local_registers.behaviour.field_capture). Keyed by register_key so one setting covers Platform and Simulator.';

-- ── 2. Offline engine tables (public + sim) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.field_capture_meta (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind   TEXT NOT NULL CHECK (record_kind IN ('register', 'task')),
  record_id     UUID NOT NULL,
  project_id    UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  account_id    UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  client_id     UUID NOT NULL,
  action        TEXT NOT NULL CHECK (action IN ('created', 'edited', 'updated')),
  captured_at   TIMESTAMPTZ,
  synced_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lat           NUMERIC(9,6) CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  lng           NUMERIC(9,6) CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  accuracy_m    NUMERIC(10,1) CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
  device_label  VARCHAR(100),
  user_id       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_field_capture_meta_record ON public.field_capture_meta (record_kind, record_id, synced_at);

CREATE TABLE IF NOT EXISTS sim.field_capture_meta (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind          TEXT NOT NULL CHECK (record_kind IN ('register', 'task')),
  record_id            UUID NOT NULL,
  practice_project_id  UUID REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  client_id            UUID NOT NULL,
  action               TEXT NOT NULL CHECK (action IN ('created', 'edited', 'updated')),
  captured_at          TIMESTAMPTZ,
  synced_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lat                  NUMERIC(9,6) CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  lng                  NUMERIC(9,6) CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  accuracy_m           NUMERIC(10,1) CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
  device_label         VARCHAR(100),
  user_id              UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sim_field_capture_meta_record ON sim.field_capture_meta (record_kind, record_id, synced_at);

CREATE TABLE IF NOT EXISTS public.field_capture_changes (
  client_id     UUID PRIMARY KEY,
  user_id       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  account_id    UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  record_kind   TEXT NOT NULL CHECK (record_kind IN ('register', 'task')),
  record_id     UUID NOT NULL,
  result        TEXT NOT NULL CHECK (result IN ('saved', 'merged', 'clash_resolved')),
  clash_fields  JSONB NOT NULL DEFAULT '[]'::jsonb,
  response      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_field_capture_changes_record ON public.field_capture_changes (record_kind, record_id, created_at);

CREATE TABLE IF NOT EXISTS sim.field_capture_changes (
  client_id            UUID PRIMARY KEY,
  user_id              UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  practice_project_id  UUID REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  record_kind          TEXT NOT NULL CHECK (record_kind IN ('register', 'task')),
  record_id            UUID NOT NULL,
  result               TEXT NOT NULL CHECK (result IN ('saved', 'merged', 'clash_resolved')),
  clash_fields         JSONB NOT NULL DEFAULT '[]'::jsonb,
  response             JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sim_field_capture_changes_record ON sim.field_capture_changes (record_kind, record_id, created_at);

CREATE TABLE IF NOT EXISTS public.field_capture_offline_projects (
  user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  project_id  UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  added_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, project_id)
);

CREATE TABLE IF NOT EXISTS sim.field_capture_offline_projects (
  user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  practice_project_id  UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  added_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, practice_project_id)
);

-- Counts only — never what the items are (F6). One row per person × app × device.
CREATE TABLE IF NOT EXISTS public.field_capture_device_status (
  auth_user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  app                TEXT NOT NULL CHECK (app IN ('platform', 'simulator', 'planner')),
  device_id          UUID NOT NULL,
  device_label       VARCHAR(100),
  waiting_count      INTEGER NOT NULL DEFAULT 0 CHECK (waiting_count >= 0),
  attention_count    INTEGER NOT NULL DEFAULT 0 CHECK (attention_count >= 0),
  oldest_waiting_at  TIMESTAMPTZ,
  pack_bytes         BIGINT NOT NULL DEFAULT 0 CHECK (pack_bytes >= 0),
  last_sync_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (auth_user_id, app, device_id)
);

-- ── 3. Task progress notes (F8) ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.task_progress_notes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id     UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  project_id  UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  note        TEXT CHECK (note IS NULL OR length(note) <= 4000),
  photos      JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(photos) = 'array'),
  created_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted  BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_task_progress_notes_task ON public.task_progress_notes (task_id, created_at) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_task_progress_notes_project ON public.task_progress_notes (project_id);

CREATE TABLE IF NOT EXISTS sim.task_progress_notes (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id              UUID NOT NULL REFERENCES sim.tasks(id) ON DELETE CASCADE,
  practice_project_id  UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  note                 TEXT CHECK (note IS NULL OR length(note) <= 4000),
  photos               JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(photos) = 'array'),
  created_by           UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted           BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_sim_task_progress_notes_task ON sim.task_progress_notes (task_id, created_at) WHERE NOT is_deleted;

-- ── 4. Row-level security ────────────────────────────────────────────────────
ALTER TABLE public.field_capture_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_capture_register_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_capture_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_capture_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_capture_offline_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_capture_device_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_progress_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.field_capture_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.field_capture_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.field_capture_offline_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.task_progress_notes ENABLE ROW LEVEL SECURITY;

-- Functions only (rule 81): no client policies, no client grants.
REVOKE ALL ON public.field_capture_settings, public.field_capture_register_settings, public.field_capture_meta,
              public.field_capture_changes, public.field_capture_offline_projects, public.field_capture_device_status
  FROM anon, authenticated;
REVOKE ALL ON sim.field_capture_meta, sim.field_capture_changes, sim.field_capture_offline_projects FROM anon, authenticated;
GRANT ALL ON public.field_capture_settings, public.field_capture_register_settings, public.field_capture_meta,
             public.field_capture_changes, public.field_capture_offline_projects, public.field_capture_device_status
  TO service_role;
GRANT ALL ON sim.field_capture_meta, sim.field_capture_changes, sim.field_capture_offline_projects TO service_role;

-- Progress notes: read by anyone on the task's project; written only through v1713 functions.
REVOKE ALL ON public.task_progress_notes FROM anon;
REVOKE ALL ON sim.task_progress_notes FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.task_progress_notes FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON sim.task_progress_notes FROM authenticated;
GRANT SELECT ON public.task_progress_notes TO authenticated;
GRANT SELECT ON sim.task_progress_notes TO authenticated;
GRANT ALL ON public.task_progress_notes TO service_role;
GRANT ALL ON sim.task_progress_notes TO service_role;

DROP POLICY IF EXISTS task_progress_notes_select ON public.task_progress_notes;
CREATE POLICY task_progress_notes_select ON public.task_progress_notes FOR SELECT TO authenticated
  USING (project_id IN (SELECT public.auth_user_accessible_project_ids()));
DROP POLICY IF EXISTS task_progress_notes_select ON sim.task_progress_notes;
CREATE POLICY task_progress_notes_select ON sim.task_progress_notes FOR SELECT TO authenticated
  USING (practice_project_id IN (SELECT sim.auth_user_visible_practice_project_ids()));

-- ── 5. Photos field type (F3) ────────────────────────────────────────────────
ALTER TABLE public.local_register_fields DROP CONSTRAINT IF EXISTS chk_local_register_fields_field_type;
ALTER TABLE public.local_register_fields
  ADD CONSTRAINT chk_local_register_fields_field_type CHECK (field_type IN
    ('text', 'long_text', 'multi_line', 'number', 'date', 'dropdown', 'multi_select', 'boolean', 'user_picker', 'currency', 'table',
     'linked_records', 'datetime', 'record_ref', 'photos'));
ALTER TABLE sim.local_register_fields DROP CONSTRAINT IF EXISTS chk_sim_local_register_fields_field_type;
ALTER TABLE sim.local_register_fields
  ADD CONSTRAINT chk_sim_local_register_fields_field_type CHECK (field_type IN
    ('text', 'long_text', 'multi_line', 'number', 'date', 'dropdown', 'multi_select', 'boolean', 'user_picker', 'currency', 'table',
     'linked_records', 'datetime', 'record_ref', 'photos'));

-- ── 6. System defaults for the 9 field registers (F1, F4) ────────────────────
-- Location on for inspections, incidents, snags and the site diary; off for daily progress and toolbox talks.
UPDATE public.local_registers
   SET behaviour = COALESCE(behaviour, '{}'::jsonb) || jsonb_build_object('field_capture', jsonb_build_object(
         'works_offline', TRUE,
         'record_location', register_key NOT IN ('con_daily_progress', 'con_toolbox_talks')))
 WHERE register_key IN ('con_site_diary', 'con_daily_progress', 'con_site_inspections', 'con_safety_inspections',
                        'con_quality_inspections', 'con_snag_punch_list', 'con_toolbox_talks', 'con_hse_incidents',
                        'safety_incidents')
   AND is_system_defined AND account_id IS NULL;

-- A Photos field on the inspection, snag and incident registers (F3, F1 — "take 4 photos with captions").
INSERT INTO public.local_register_fields (register_id, field_key, field_label, field_type, is_required, display_order, dropdown_options, field_group)
SELECT lr.id, 'photos', 'Photos', 'photos', FALSE,
       COALESCE((SELECT MAX(f.display_order) FROM public.local_register_fields f WHERE f.register_id = lr.id), 0) + 10,
       NULL, NULL
  FROM public.local_registers lr
 WHERE lr.register_key IN ('con_site_diary', 'con_site_inspections', 'con_safety_inspections', 'con_quality_inspections',
                           'con_snag_punch_list', 'con_hse_incidents', 'safety_incidents')
   AND lr.is_system_defined AND lr.account_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM public.local_register_fields f WHERE f.register_id = lr.id AND f.field_key = 'photos');

-- ── 7. Photos bucket (F3) ────────────────────────────────────────────────────
-- Path: <platform|simulator>/<project_id or practice_project_id>/<photo_id>.jpg — a photo can be saved before its
-- record exists (offline create), so access follows the project, as for the record itself.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('field-capture-photos', 'field-capture-photos', false, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.fc_storage_project(p_name TEXT)
RETURNS UUID
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN (storage.foldername(p_name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              THEN ((storage.foldername(p_name))[2])::UUID END;
$$;

DROP POLICY IF EXISTS "Field capture photos: read by project" ON storage.objects;
CREATE POLICY "Field capture photos: read by project" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'field-capture-photos'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);
DROP POLICY IF EXISTS "Field capture photos: upload by project" ON storage.objects;
CREATE POLICY "Field capture photos: upload by project" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'field-capture-photos'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);
-- Re-sending the same photo after a dropped upload (upsert) needs UPDATE on the same path.
DROP POLICY IF EXISTS "Field capture photos: re-upload by project" ON storage.objects;
CREATE POLICY "Field capture photos: re-upload by project" ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'field-capture-photos'
  AND (
    ((storage.foldername(name))[1] = 'platform' AND public.fc_storage_project(name) IN (SELECT public.auth_user_accessible_project_ids()))
    OR ((storage.foldername(name))[1] = 'simulator' AND public.fc_storage_project(name) IN (SELECT sim.auth_user_visible_practice_project_ids()))
  )
);

-- ── 8. Registry (database_tables) ────────────────────────────────────────────
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('field_capture_settings', 'v1369 Offline field capture: Admin defaults and organisation settings (offline projects, pack window, storage cap, photo limits, clear-after days)', true, true),
  ('field_capture_register_settings', 'v1369 Offline field capture: per organisation, which registers work offline and record location', true, true),
  ('field_capture_meta', 'v1369 Offline field capture: capture time, sync time, location and device of records and task updates made offline (public and sim)', true, true),
  ('field_capture_changes', 'v1369 Offline field capture: each synced offline change (idempotency) and its clash history (public and sim)', true, true),
  ('field_capture_offline_projects', 'v1369 Offline field capture: projects a person keeps available offline (public and sim)', true, true),
  ('field_capture_device_status', 'v1369 Offline field capture: per person and device, counts of items waiting to sync (no content)', true, true),
  ('task_progress_notes', 'v1369 Progress notes on a task, with photos (public and sim)', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();
