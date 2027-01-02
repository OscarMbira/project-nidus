-- =============================================================================
-- v1762 — v1375 Tracker sync: background jobs, message texts and log retention (rule 80)
-- Plan: projectplan/v1375_tracker_sync_plan.md · Requires v1760, v1761, v1751 (ae_time_zone), v1596 (retention_targets), v1592, v1562.
--
--   tracker.send          handler, queued by ts_queue_send: creates / updates one tracker item, or adds the
--                         "Removed from the project plan in Nidus" comment (T2, T3-4, T4).
--   tracker.apply         handler, queued by tracker-hook (ts_w_hook_received): reads one item through the
--                         tracker's API and applies it (a webhook call is only a hint).
--   tracker.check         handler, every minute UTC: connections due their backup check (default every 15 minutes,
--                         Admin setting) read items updated since the last check (T4).
--   tracker.sync_now      handler, queued by Sync now: the same check for one connection straight away.
--   tracker.hook          handler, queued when a project is linked / unlinked: registers or removes the webhook
--                         (Jira) or service hook (Azure DevOps); refused → the link works on the backup check only.
--   tracker.renew_hooks   handler, daily UTC: renews Jira webhooks older than 20 days (they expire after 30).
--   tracker.pat_reminders SQL, 08:00 organisation time: Azure DevOps tokens expiring in 14 / 3 days (Admin setting)
--                         → connection admins; expired → "Needs a new token", syncing pauses (T7).
-- Idempotent: sends are merged per task while waiting; applies are keyed by item and update time; reminders are
-- marked once per connection and day count.
-- =============================================================================

-- ── 1. Message texts (rule 25.1; {placeholders} filled by bj_render) ─────────
INSERT INTO public.background_job_messages (message_key, title, body, description) VALUES
  ('tracker_connection_problem', 'Tracker sync: {connection} needs attention',
   E'The tracker connection "{connection}" stopped working, so tasks are not being sent or updated.\n\n{reason}\n\nOpen Integrations & Security › Tracker sync to fix it. Nothing is lost: changes are sent once it works again.',
   'v1375: a tracker connection stopped working (connection admins; in-app and one email a day).'),
  ('tracker_send_failed', '{task} was not sent to the tracker',
   E'A change to "{task}" could not be sent to the tracker.\n\n{reason}\n\nOpen the project''s Tracker sync page to send it again.',
   'v1375: a change to one task failed after all tries (the project manager; the learner in the Simulator).'),
  ('tracker_item_deleted', '{item} was deleted in the tracker',
   E'The tracker item {item} was deleted, so "{task}" is no longer linked. The task keeps its last synced status, progress and dates.',
   'v1375: a linked tracker item was deleted (the project manager; the learner in the Simulator).'),
  ('tracker_token_expiring', 'The Azure DevOps token for {connection} expires in {days} days',
   E'The personal access token of the tracker connection "{connection}" expires on {date}.\n\nCreate a new token for the service account and enter it on Integrations & Security › Tracker sync before then, or syncing pauses.',
   'v1375: an Azure DevOps personal access token expires soon (connection admins).'),
  ('tracker_token_expired', 'The Azure DevOps token for {connection} has expired',
   E'The personal access token of the tracker connection "{connection}" expired, so syncing is paused.\n\nEnter a new token on Integrations & Security › Tracker sync. Changes made meanwhile are sent then.',
   'v1375: an Azure DevOps personal access token expired (connection admins).')
ON CONFLICT (message_key) DO UPDATE SET
  title = EXCLUDED.title, body = EXCLUDED.body, description = EXCLUDED.description, updated_at = NOW();

-- ── 2. Azure DevOps token reminders (T7) ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.run_tracker_pat_reminders(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_dry   BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  v_days  INTEGER[] := (public.ts_settings()).pat_reminder_days;
  v_conn  RECORD;
  v_tz    TEXT;
  v_today DATE;
  v_left  INTEGER;
  v_step  INTEGER;
  v_sent  INTEGER := 0;
BEGIN
  FOR v_conn IN
    SELECT c.* FROM public.tracker_connections c
     WHERE c.provider = 'azure_devops' AND c.status IN ('connected', 'needs_attention', 'paused') AND c.pat_expires_on IS NOT NULL
  LOOP
    v_tz := public.ae_time_zone('public', v_conn.scope_id);
    CONTINUE WHEN NOT public.bj_zone_due(p_context, v_tz);
    CONTINUE WHEN NOT public.ts_on('public', v_conn.scope_id, NULL);
    v_today := (NOW() AT TIME ZONE v_tz)::DATE;
    v_left := v_conn.pat_expires_on - v_today;
    IF v_left < 0 THEN
      CONTINUE WHEN v_dry;
      UPDATE public.tracker_connections SET status = 'needs_token', last_error = 'The personal access token expired.', updated_at = NOW()
       WHERE id = v_conn.id;
      PERFORM public.ts_notify('public', ARRAY(SELECT public.ts_manager_user_ids(v_conn.scope_id)), 'tracker_token_expired',
                               jsonb_build_object('connection', v_conn.name), public.ts_page_path('public', v_conn.scope_id, NULL),
                               'ts-pat-expired:' || v_conn.id::TEXT, v_conn.scope_id);
      v_sent := v_sent + 1;
      CONTINUE;
    END IF;
    -- The smallest reminder step the token has reached and not yet been told about.
    v_step := (SELECT min(d) FROM unnest(v_days) d WHERE v_left <= d AND NOT (d = ANY (v_conn.reminded_days)));
    CONTINUE WHEN v_step IS NULL OR v_dry;
    UPDATE public.tracker_connections
       SET reminded_days = ARRAY(SELECT DISTINCT x FROM unnest(reminded_days || ARRAY(SELECT d FROM unnest(v_days) d WHERE d >= v_step)) x)
     WHERE id = v_conn.id;
    PERFORM public.ts_notify('public', ARRAY(SELECT public.ts_manager_user_ids(v_conn.scope_id)), 'tracker_token_expiring',
                             jsonb_build_object('connection', v_conn.name, 'days', v_left, 'date', to_char(v_conn.pat_expires_on, 'YYYY-MM-DD')),
                             public.ts_page_path('public', v_conn.scope_id, NULL), 'ts-pat:' || v_conn.id::TEXT || ':' || v_step::TEXT, v_conn.scope_id);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN jsonb_build_object('processed', v_sent, 'dry_run', v_dry);
END;
$$;
REVOKE ALL ON FUNCTION public.run_tracker_pat_reminders(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_tracker_pat_reminders(JSONB) TO service_role;

-- ── 3. Catalogue ─────────────────────────────────────────────────────────────
SELECT public.background_job_register(
  p_code => 'tracker.send',
  p_name => 'Tracker sync: send to tracker',
  p_kind => 'handler',
  p_description => 'Creates or updates the tracker item of one linked task (name, description on create, planned dates), or adds the "Removed from the project plan in Nidus" comment; stops after the Admin number of tries and tells the project manager (v1375 T2, T3, T4).',
  p_owner_system => 'platform',
  p_timeout_seconds => 60,
  p_max_attempts => 12,
  p_backoff_schedule => ARRAY[60, 300, 900, 1800, 3600, 3600, 3600, 3600, 3600, 3600, 3600],
  p_batch_size => 25,
  p_per_org_batch_cap => 10
);

SELECT public.background_job_register(
  p_code => 'tracker.apply',
  p_name => 'Tracker sync: take an update',
  p_kind => 'handler',
  p_description => 'After a tracker webhook: reads the item through the tracker''s API and applies status, % complete, actual dates and assignee to its linked task (v1375 T2, T3).',
  p_owner_system => 'platform',
  p_timeout_seconds => 60,
  p_max_attempts => 6,
  p_backoff_schedule => ARRAY[60, 300, 900, 1800, 3600],
  p_batch_size => 50,
  p_per_org_batch_cap => 20
);

SELECT public.background_job_register(
  p_code => 'tracker.check',
  p_name => 'Tracker sync: backup check',
  p_kind => 'handler',
  p_description => 'Every minute: each tracker connection due its backup check (Admin interval, default 15 minutes) reads the items updated since its last check and applies the linked ones, so a missed webhook is never lost (v1375 T4).',
  p_owner_system => 'platform',
  p_cron => '* * * * *',
  p_time_basis => 'utc',
  p_timeout_seconds => 240,
  p_max_attempts => 1
);

SELECT public.background_job_register(
  p_code => 'tracker.sync_now',
  p_name => 'Tracker sync: sync now',
  p_kind => 'handler',
  p_description => 'Queued by Sync now on a connection: the backup check for that connection straight away (v1375 story 8).',
  p_owner_system => 'platform',
  p_timeout_seconds => 240,
  p_max_attempts => 2,
  p_batch_size => 10
);

SELECT public.background_job_register(
  p_code => 'tracker.hook',
  p_name => 'Tracker sync: register webhook',
  p_kind => 'handler',
  p_description => 'When a project is linked or unlinked: registers or removes the Jira webhook or Azure DevOps service hook for its tracker project; when the tracker refuses, the project works on the backup check only (v1375 T4).',
  p_owner_system => 'platform',
  p_timeout_seconds => 60,
  p_max_attempts => 5,
  p_backoff_schedule => ARRAY[60, 300, 900, 3600],
  p_batch_size => 20
);

SELECT public.background_job_register(
  p_code => 'tracker.renew_hooks',
  p_name => 'Tracker sync: renew Jira webhooks',
  p_kind => 'handler',
  p_description => 'Daily: renews Jira webhooks older than 20 days, before Jira drops them after 30 (v1375 T4).',
  p_owner_system => 'platform',
  p_cron => '20 3 * * *',
  p_time_basis => 'utc',
  p_timeout_seconds => 300,
  p_max_attempts => 1
);

SELECT public.background_job_register(
  p_code => 'tracker.pat_reminders',
  p_name => 'Tracker sync: token reminders',
  p_kind => 'sql',
  p_description => 'Once a day in each organisation''s time zone: reminds connection admins before an Azure DevOps token expires (Admin reminder days, default 14 and 3) and pauses the connection when it has expired (v1375 T7).',
  p_owner_system => 'platform',
  p_sql_function => 'public.run_tracker_pat_reminders',
  p_cron => '0 8 * * *',
  p_time_basis => 'organisation'
);

-- ── 4. Sync log retention (v1352 slice 3): 180 days ─────────────────────────
INSERT INTO public.retention_targets (table_schema, table_name, date_column, retain_days, is_active, notes) VALUES
  ('public', 'tracker_sync_log', 'created_at', 180, TRUE, 'Tracker sync log (v1375).'),
  ('sim', 'tracker_sync_log', 'created_at', 180, TRUE, 'Simulator practice tracker sync log (v1375).')
ON CONFLICT (table_schema, table_name) DO NOTHING;

-- Check
SELECT code, kind, cron, time_basis FROM public.background_jobs WHERE code LIKE 'tracker.%' ORDER BY code;
SELECT message_key FROM public.background_job_messages WHERE message_key LIKE 'tracker\_%' ORDER BY 1;

DO $$ BEGIN RAISE NOTICE 'v1762_tracker_sync_jobs.sql completed'; END $$;
