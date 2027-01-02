-- =============================================================================
-- v1760 — v1375 Tracker sync (module 11 of v1363): foundation (Platform / Planner public + Simulator sim)
-- PRD: projectprd/v1375_tracker_sync_PRD.md · Plan: projectplan/v1375_tracker_sync_plan.md
--
-- Adds:
--   * public.tracker_settings — system defaults only (Admin v293 writes them; T11)
--   * tracker connections (T6, T7), sealed sign-in tokens and one-time sign-in states (Platform / Planner only),
--     the tracker's own lists (projects, item types, area paths, statuses), project links (one target per project),
--     status maps, item links (record_type 'task' today, T5), the sync log
--   * sim.tracker_practice_items — the Simulator practice tracker (T9)
-- "scope_id" is the organisation (public) or the learner's sign-in id (sim), like v1374.
-- Provider values are data only (rule 26): 'jira_cloud', 'azure_devops', 'practice' (Simulator).
-- New tables: RLS on, no client grants, service_role granted; every read and write goes through the ts_*
-- functions (v1761). The task guard triggers are in v1761. Idempotent. Run first.
-- =============================================================================

-- ── 1. System defaults (T11) ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tracker_settings (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  is_system          BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_system),
  check_minutes      INTEGER NOT NULL DEFAULT 15 CHECK (check_minutes IN (15, 30, 60)),
  pat_reminder_days  INTEGER[] NOT NULL DEFAULT ARRAY[14, 3],
  max_tries          INTEGER NOT NULL DEFAULT 5 CHECK (max_tries BETWEEN 1 AND 10),
  items_per_check    INTEGER NOT NULL DEFAULT 500 CHECK (items_per_check BETWEEN 50 AND 2000),
  updated_by_admin   UUID,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tracker_settings_system ON public.tracker_settings (is_system);
INSERT INTO public.tracker_settings (is_system)
SELECT TRUE WHERE NOT EXISTS (SELECT 1 FROM public.tracker_settings);

-- ── 2. Connections (T6, T7) ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tracker_connections (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id              UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  connection_reference  TEXT NOT NULL DEFAULT '',
  name                  TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  provider              TEXT NOT NULL CHECK (provider IN ('jira_cloud', 'azure_devops')),
  status                TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'connected', 'needs_attention', 'needs_token', 'paused', 'removed')),
  site_url              TEXT CHECK (site_url IS NULL OR char_length(site_url) <= 300),
  site_id               TEXT,
  site_name             TEXT,
  pat_expires_on        DATE,
  last_check_at         TIMESTAMPTZ,
  last_success_at       TIMESTAMPTZ,
  failure_count         INTEGER NOT NULL DEFAULT 0,
  last_error            TEXT,
  reminded_days         INTEGER[] NOT NULL DEFAULT '{}',
  created_by            UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by            UUID,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at            TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS sim.tracker_connections (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_reference  TEXT NOT NULL DEFAULT '',
  name                  TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  provider              TEXT NOT NULL CHECK (provider IN ('practice')),
  status                TEXT NOT NULL DEFAULT 'connected'
                        CHECK (status IN ('pending', 'connected', 'needs_attention', 'needs_token', 'paused', 'removed')),
  site_url              TEXT,
  site_id               TEXT,
  site_name             TEXT,
  pat_expires_on        DATE,
  last_check_at         TIMESTAMPTZ,
  last_success_at       TIMESTAMPTZ,
  failure_count         INTEGER NOT NULL DEFAULT 0,
  last_error            TEXT,
  reminded_days         INTEGER[] NOT NULL DEFAULT '{}',
  created_by            UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by            UUID,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at            TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tracker_connections_name ON public.tracker_connections (scope_id, lower(btrim(name))) WHERE status <> 'removed';
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_tracker_connections_one ON sim.tracker_connections (scope_id) WHERE status <> 'removed';
CREATE INDEX IF NOT EXISTS idx_tracker_connections_check ON public.tracker_connections (status, last_check_at);

-- Sealed sign-in (Platform / Planner only). token_box is made by the tracker-connect Edge Function with the
-- TRACKER_TOKEN_KEY secret (plan decision 1): a Jira refresh + access token, or an Azure DevOps PAT.
CREATE TABLE IF NOT EXISTS public.tracker_connection_tokens (
  connection_id  UUID PRIMARY KEY REFERENCES public.tracker_connections(id) ON DELETE CASCADE,
  token_box      TEXT NOT NULL,
  expires_at     TIMESTAMPTZ,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One-time Jira sign-in states: who started, for which connection, valid 15 minutes.
CREATE TABLE IF NOT EXISTS public.tracker_connect_states (
  state          TEXT PRIMARY KEY,
  connection_id  UUID NOT NULL REFERENCES public.tracker_connections(id) ON DELETE CASCADE,
  auth_user_id   UUID NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at     TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '15 minutes',
  used_at        TIMESTAMPTZ
);

-- ── 3. The tracker's own lists (for the link form) ───────────────────────────
-- parent_id: the tracker project the item type / area path / status belongs to ('' for projects).
CREATE TABLE IF NOT EXISTS public.tracker_targets (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES public.tracker_connections(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('project', 'item_type', 'area_path', 'status')),
  parent_id      TEXT NOT NULL DEFAULT '',
  external_id    TEXT NOT NULL,
  name           TEXT NOT NULL,
  extra          JSONB NOT NULL DEFAULT '{}'::jsonb,
  status_group   TEXT CHECK (status_group IS NULL OR status_group IN ('todo', 'doing', 'done')),
  fetched_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_tracker_targets UNIQUE (connection_id, kind, parent_id, external_id)
);
CREATE TABLE IF NOT EXISTS sim.tracker_targets (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES sim.tracker_connections(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('project', 'item_type', 'area_path', 'status')),
  parent_id      TEXT NOT NULL DEFAULT '',
  external_id    TEXT NOT NULL,
  name           TEXT NOT NULL,
  extra          JSONB NOT NULL DEFAULT '{}'::jsonb,
  status_group   TEXT CHECK (status_group IS NULL OR status_group IN ('todo', 'doing', 'done')),
  fetched_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sim_tracker_targets UNIQUE (connection_id, kind, parent_id, external_id)
);

-- ── 4. Project links: one target per project (T6) ────────────────────────────
-- hook_secret_hash: sha256 (hex) of the secret in the webhook address; the tracker-hook Edge Function looks the
-- link up by the hash, so the secret itself is never stored.
CREATE TABLE IF NOT EXISTS public.tracker_project_links (
  project_id           UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  connection_id        UUID NOT NULL REFERENCES public.tracker_connections(id) ON DELETE CASCADE,
  target_project_id    TEXT NOT NULL,
  target_project_key   TEXT,
  target_project_name  TEXT NOT NULL,
  item_type            TEXT NOT NULL DEFAULT 'Task',
  area_path            TEXT,
  half_step_on         BOOLEAN NOT NULL DEFAULT TRUE,
  hook_id              TEXT,
  hook_secret_hash     TEXT,
  hook_state           TEXT NOT NULL DEFAULT 'none' CHECK (hook_state IN ('none', 'waiting', 'active', 'backup_only')),
  hook_renewed_at      TIMESTAMPTZ,
  hook_note            TEXT,
  last_applied_at      TIMESTAMPTZ,
  linked_by            UUID,
  linked_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by           UUID,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sim.tracker_project_links (
  project_id           UUID PRIMARY KEY REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  connection_id        UUID NOT NULL REFERENCES sim.tracker_connections(id) ON DELETE CASCADE,
  target_project_id    TEXT NOT NULL,
  target_project_key   TEXT,
  target_project_name  TEXT NOT NULL,
  item_type            TEXT NOT NULL DEFAULT 'Task',
  area_path            TEXT,
  half_step_on         BOOLEAN NOT NULL DEFAULT TRUE,
  hook_id              TEXT,
  hook_secret_hash     TEXT,
  hook_state           TEXT NOT NULL DEFAULT 'none' CHECK (hook_state IN ('none', 'waiting', 'active', 'backup_only')),
  hook_renewed_at      TIMESTAMPTZ,
  hook_note            TEXT,
  last_applied_at      TIMESTAMPTZ,
  linked_by            UUID,
  linked_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by           UUID,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tracker_project_links_conn ON public.tracker_project_links (connection_id);
CREATE INDEX IF NOT EXISTS idx_sim_tracker_project_links_conn ON sim.tracker_project_links (connection_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tracker_project_links_hook ON public.tracker_project_links (hook_secret_hash) WHERE hook_secret_hash IS NOT NULL;

-- ── 5. Status map per project link (T2) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tracker_status_map (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id           UUID NOT NULL REFERENCES public.tracker_project_links(project_id) ON DELETE CASCADE,
  tracker_status_id    TEXT NOT NULL,
  tracker_status_name  TEXT NOT NULL,
  status_group         TEXT NOT NULL CHECK (status_group IN ('todo', 'doing', 'done')),
  nidus_status_id      UUID NOT NULL REFERENCES public.task_statuses(id),
  updated_by           UUID,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_tracker_status_map UNIQUE (project_id, tracker_status_id)
);
CREATE TABLE IF NOT EXISTS sim.tracker_status_map (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id           UUID NOT NULL REFERENCES sim.tracker_project_links(project_id) ON DELETE CASCADE,
  tracker_status_id    TEXT NOT NULL,
  tracker_status_name  TEXT NOT NULL,
  status_group         TEXT NOT NULL CHECK (status_group IN ('todo', 'doing', 'done')),
  nidus_status_id      UUID NOT NULL REFERENCES public.task_statuses(id),
  updated_by           UUID,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sim_tracker_status_map UNIQUE (project_id, tracker_status_id)
);

-- ── 6. Item links (T5: record_type 'task' today) ─────────────────────────────
-- state: pending (queued to be created in the tracker) · linked · unlinked (kept for history).
-- pending_op: what the next send does — create · update · removed (comment "Removed from the project plan").
-- sent_snapshot: name / start / finish as Nidus last sent them; differs: which of them differ in the tracker (T3-2).
CREATE TABLE IF NOT EXISTS public.tracker_item_links (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id              UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id            UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  connection_id         UUID NOT NULL REFERENCES public.tracker_connections(id) ON DELETE CASCADE,
  record_type           TEXT NOT NULL DEFAULT 'task' CHECK (record_type IN ('task')),
  record_id             UUID NOT NULL,
  item_id               TEXT,
  item_key              TEXT,
  item_url              TEXT,
  state                 TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'linked', 'unlinked')),
  pending_op            TEXT CHECK (pending_op IS NULL OR pending_op IN ('create', 'update', 'removed')),
  send_state            TEXT NOT NULL DEFAULT 'idle' CHECK (send_state IN ('idle', 'waiting', 'failed')),
  send_tries            INTEGER NOT NULL DEFAULT 0,
  send_error            TEXT,
  last_item_updated_at  TIMESTAMPTZ,
  sent_snapshot         JSONB NOT NULL DEFAULT '{}'::jsonb,
  differs               JSONB NOT NULL DEFAULT '{}'::jsonb,
  note                  TEXT,
  linked_by             UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unlinked_at           TIMESTAMPTZ,
  unlinked_reason       TEXT
);
CREATE TABLE IF NOT EXISTS sim.tracker_item_links (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id            UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  connection_id         UUID NOT NULL REFERENCES sim.tracker_connections(id) ON DELETE CASCADE,
  record_type           TEXT NOT NULL DEFAULT 'task' CHECK (record_type IN ('task')),
  record_id             UUID NOT NULL,
  item_id               TEXT,
  item_key              TEXT,
  item_url              TEXT,
  state                 TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'linked', 'unlinked')),
  pending_op            TEXT CHECK (pending_op IS NULL OR pending_op IN ('create', 'update', 'removed')),
  send_state            TEXT NOT NULL DEFAULT 'idle' CHECK (send_state IN ('idle', 'waiting', 'failed')),
  send_tries            INTEGER NOT NULL DEFAULT 0,
  send_error            TEXT,
  last_item_updated_at  TIMESTAMPTZ,
  sent_snapshot         JSONB NOT NULL DEFAULT '{}'::jsonb,
  differs               JSONB NOT NULL DEFAULT '{}'::jsonb,
  note                  TEXT,
  linked_by             UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unlinked_at           TIMESTAMPTZ,
  unlinked_reason       TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tracker_item_links_record ON public.tracker_item_links (record_type, record_id) WHERE state <> 'unlinked';
CREATE UNIQUE INDEX IF NOT EXISTS uq_tracker_item_links_item ON public.tracker_item_links (connection_id, item_id) WHERE state = 'linked' AND item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tracker_item_links_project ON public.tracker_item_links (project_id, state);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_tracker_item_links_record ON sim.tracker_item_links (record_type, record_id) WHERE state <> 'unlinked';
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_tracker_item_links_item ON sim.tracker_item_links (connection_id, item_id) WHERE state = 'linked' AND item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sim_tracker_item_links_project ON sim.tracker_item_links (project_id, state);

-- ── 7. Sync log (T11; kept 180 days — retention target in v1762) ─────────────
CREATE TABLE IF NOT EXISTS public.tracker_sync_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id    UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id  UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  link_id     UUID REFERENCES public.tracker_item_links(id) ON DELETE SET NULL,
  record_id   UUID,
  item_key    TEXT,
  direction   TEXT NOT NULL CHECK (direction IN ('out', 'in')),
  changes     JSONB NOT NULL DEFAULT '{}'::jsonb,
  result      TEXT NOT NULL CHECK (result IN ('ok', 'failed', 'ignored')),
  message     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sim.tracker_sync_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id  UUID REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  link_id     UUID REFERENCES sim.tracker_item_links(id) ON DELETE SET NULL,
  record_id   UUID,
  item_key    TEXT,
  direction   TEXT NOT NULL CHECK (direction IN ('out', 'in')),
  changes     JSONB NOT NULL DEFAULT '{}'::jsonb,
  result      TEXT NOT NULL CHECK (result IN ('ok', 'failed', 'ignored')),
  message     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tracker_sync_log_project ON public.tracker_sync_log (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracker_sync_log_created ON public.tracker_sync_log (created_at);
CREATE INDEX IF NOT EXISTS idx_sim_tracker_sync_log_project ON sim.tracker_sync_log (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_tracker_sync_log_created ON sim.tracker_sync_log (created_at);

-- ── 8. Simulator practice tracker (T9) ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS sim.tracker_practice_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id   UUID NOT NULL REFERENCES sim.tracker_connections(id) ON DELETE CASCADE,
  project_id      UUID NOT NULL REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  item_no         INTEGER NOT NULL,
  title           TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 255),
  description     TEXT,
  start_date      DATE,
  due_date        DATE,
  column_code     TEXT NOT NULL DEFAULT 'todo' CHECK (column_code IN ('todo', 'doing', 'done')),
  assignee_email  TEXT,
  assignee_name   TEXT,
  is_deleted      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sim_tracker_practice_items_no UNIQUE (scope_id, item_no)
);
CREATE INDEX IF NOT EXISTS idx_sim_tracker_practice_items_project ON sim.tracker_practice_items (project_id, is_deleted);

-- ── 9. RLS on, no client access; the server (worker, Edge Functions) uses the service role ──
ALTER TABLE public.tracker_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracker_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.tracker_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracker_connection_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracker_connect_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracker_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.tracker_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracker_project_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.tracker_project_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracker_status_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.tracker_status_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracker_item_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.tracker_item_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracker_sync_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.tracker_sync_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.tracker_practice_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.tracker_settings FROM anon, authenticated;
REVOKE ALL ON public.tracker_connections FROM anon, authenticated;
REVOKE ALL ON sim.tracker_connections FROM anon, authenticated;
REVOKE ALL ON public.tracker_connection_tokens FROM anon, authenticated;
REVOKE ALL ON public.tracker_connect_states FROM anon, authenticated;
REVOKE ALL ON public.tracker_targets FROM anon, authenticated;
REVOKE ALL ON sim.tracker_targets FROM anon, authenticated;
REVOKE ALL ON public.tracker_project_links FROM anon, authenticated;
REVOKE ALL ON sim.tracker_project_links FROM anon, authenticated;
REVOKE ALL ON public.tracker_status_map FROM anon, authenticated;
REVOKE ALL ON sim.tracker_status_map FROM anon, authenticated;
REVOKE ALL ON public.tracker_item_links FROM anon, authenticated;
REVOKE ALL ON sim.tracker_item_links FROM anon, authenticated;
REVOKE ALL ON public.tracker_sync_log FROM anon, authenticated;
REVOKE ALL ON sim.tracker_sync_log FROM anon, authenticated;
REVOKE ALL ON sim.tracker_practice_items FROM anon, authenticated;

GRANT ALL ON public.tracker_settings, public.tracker_connections, public.tracker_connection_tokens, public.tracker_connect_states,
             public.tracker_targets, public.tracker_project_links, public.tracker_status_map, public.tracker_item_links,
             public.tracker_sync_log TO service_role;
GRANT ALL ON sim.tracker_connections, sim.tracker_targets, sim.tracker_project_links, sim.tracker_status_map,
             sim.tracker_item_links, sim.tracker_sync_log, sim.tracker_practice_items TO service_role;

-- ── 10. Display IDs (rules 16.1 / 16.2; Admin rules TCON / STCN seeded by Admin SQL v293) ──
DROP TRIGGER IF EXISTS trg_tracker_connections_display_id ON public.tracker_connections;
CREATE TRIGGER trg_tracker_connections_display_id
  AFTER INSERT ON public.tracker_connections
  FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id('public.tracker_connections', 'connection_reference');
DROP TRIGGER IF EXISTS trg_sim_tracker_connections_display_id ON sim.tracker_connections;
CREATE TRIGGER trg_sim_tracker_connections_display_id
  AFTER INSERT ON sim.tracker_connections
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.tracker_connections', 'connection_reference');

-- ── 11. Registry ─────────────────────────────────────────────────────────────
INSERT INTO public.database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('tracker_settings', 'Tracker sync: system defaults (backup check interval, token reminders, tries, items per check) — v1375', true, true),
  ('tracker_connections', 'Tracker sync: an organisation''s connections to Jira Cloud or Azure DevOps — v1375', false, true),
  ('sim.tracker_connections', 'Simulator tracker sync: the learner''s practice tracker connection — v1375', false, true),
  ('tracker_connection_tokens', 'Tracker sync: sealed sign-in tokens of tracker connections (server only) — v1375', true, true),
  ('tracker_connect_states', 'Tracker sync: one-time sign-in states while connecting Jira (server only) — v1375', true, true),
  ('tracker_targets', 'Tracker sync: projects, item types, area paths and statuses read from a tracker — v1375', true, true),
  ('sim.tracker_targets', 'Simulator tracker sync: practice tracker project and statuses — v1375', true, true),
  ('tracker_project_links', 'Tracker sync: which tracker project a Nidus project sends its tasks to — v1375', false, true),
  ('sim.tracker_project_links', 'Simulator tracker sync: which practice tracker project a practice project uses — v1375', false, true),
  ('tracker_status_map', 'Tracker sync: which task status each tracker status means, per project — v1375', false, true),
  ('sim.tracker_status_map', 'Simulator tracker sync: practice status map per practice project — v1375', false, true),
  ('tracker_item_links', 'Tracker sync: which tracker item each task is linked to, with what was last sent — v1375', false, true),
  ('sim.tracker_item_links', 'Simulator tracker sync: practice task to practice item links — v1375', false, true),
  ('tracker_sync_log', 'Tracker sync: every change sent to or taken from a tracker, with its result — v1375', true, true),
  ('sim.tracker_sync_log', 'Simulator tracker sync: practice sync log — v1375', true, true),
  ('sim.tracker_practice_items', 'Simulator practice tracker: items on the learner''s board — v1375', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

-- Check
SELECT (SELECT count(*) FROM public.tracker_settings) AS settings_rows,
       (SELECT count(*) FROM information_schema.tables WHERE table_schema IN ('public', 'sim') AND table_name LIKE 'tracker\_%') AS tracker_tables;

DO $$ BEGIN RAISE NOTICE 'v1760_tracker_sync_foundation.sql completed'; END $$;
