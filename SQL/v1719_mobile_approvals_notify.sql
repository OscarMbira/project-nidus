-- =============================================================================
-- v1719 — v1370 Approvals and updates on the move (module 5) — telling people, reminders, sending
--
--   1. Source triggers (public + sim): when an approval starts waiting, its approver is told on their chosen
--      channels (M3); when it is decided, the requester is told the outcome by phone notification and email only
--      (M15). No approver (mandates / stage gates with no executive or sponsor, M16) → the project manager is told
--      once. Triggers never break the source write (errors become warnings).
--   2. public.run_mobile_approvals_reminders (job 'mobile_approvals.remind', daily, organisation time): after N
--      working days the approver gets one reminder; after N more the requester is told it is still waiting (M10).
--   3. Service-role functions used by the sender handlers (background-job-worker) and the messaging-status
--      Edge Function: message context / result / delivery status (with the one-time SMS fallback, M3), push targets.
--   4. Job catalogue: mobile_approvals.remind (sql) · mobile_approvals.message / .push / .email (handlers).
--
-- "Told once" markers are rows of public.background_job_markers (job code 'mobile_approvals.remind'):
--   open:<schema>:<type>:<id>                              the item is waiting; detail = item, approver, schema
--   notified|reminder|still_waiting:<type>:<id>:<approver>:<requested epoch>
--   no_approver:<type>:<id>:<requested epoch> · outcome:<type>:<id>:<requested epoch>
-- Idempotent. Run after v1718.
-- =============================================================================

-- ── 0. Helpers ───────────────────────────────────────────────────────────────
-- Monday–Friday days after p_from up to and including p_to.
CREATE OR REPLACE FUNCTION public.ma_working_days(p_from DATE, p_to DATE)
RETURNS INTEGER
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p_from IS NULL OR p_to IS NULL OR p_to <= p_from THEN 0
              ELSE (SELECT COUNT(*)::INT FROM generate_series(p_from + 1, p_to, INTERVAL '1 day') d
                     WHERE extract(isodow FROM d) < 6) END;
$$;

-- The outcome word for a decided status, NULL when the status is not a decision (withdrawn, draft, …).
CREATE OR REPLACE FUNCTION public.ma_outcome_word(p_status TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE lower(COALESCE(p_status, ''))
    WHEN 'approved' THEN 'approved'
    WHEN 'rejected' THEN 'rejected'
    WHEN 'requested_changes' THEN 'returned for changes'
    ELSE NULL END;
$$;

-- The project manager to tell when an item has no approver (public.users id).
CREATE OR REPLACE FUNCTION public.ma_project_manager(p_schema TEXT, p_project UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
  SELECT CASE WHEN p_project IS NULL THEN NULL
              WHEN p_schema = 'sim' THEN public.ma_user((SELECT COALESCE(pp.project_manager_user_id, pp.user_id)
                                                          FROM sim.practice_projects pp WHERE pp.id = p_project))
              ELSE public.ma_user((SELECT p.project_manager_user_id FROM public.projects p WHERE p.id = p_project)) END;
$$;

-- ── 1. What happens when a source row changes ────────────────────────────────
-- p_status: the row's new status (NULL when unknown — the item is re-read).
CREATE OR REPLACE FUNCTION public.ma_process(p_schema TEXT, p_type TEXT, p_id UUID, p_status TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_job     CONSTANT TEXT := 'mobile_approvals.remind';
  v_open    TEXT := 'open:' || p_schema || ':' || p_type || ':' || p_id::TEXT;
  v_item    JSONB;
  v_account UUID;
  v_epoch   TEXT;
  v_appr    UUID;
  v_pm      UUID;
  v_prev    JSONB;
  v_word    TEXT;
BEGIN
  v_item := (SELECT to_jsonb(i) FROM public.ma_items(p_schema, p_type, p_id) i LIMIT 1);

  IF v_item IS NOT NULL THEN
    v_account := public.ma_project_account(p_schema, (v_item ->> 'project_id')::UUID);
    IF NOT COALESCE(public.ma_module_on_for(p_schema, v_account, NULL), FALSE) THEN RETURN; END IF;
    v_epoch := COALESCE(floor(extract(epoch FROM (v_item ->> 'requested_at')::TIMESTAMPTZ))::BIGINT::TEXT, '0');
    v_appr := (v_item ->> 'approver_id')::UUID;

    IF v_appr IS NULL THEN
      -- M16: nobody to approve it — the item waits on its own page; the project manager is told once.
      IF public.bj_mark_once(v_job, 'no_approver:' || p_type || ':' || p_id::TEXT || ':' || v_epoch, v_account) THEN
        v_pm := public.ma_project_manager(p_schema, (v_item ->> 'project_id')::UUID);
        PERFORM public.ma_tell(p_schema, v_pm, 'no_approver', v_item);
      END IF;
      RETURN;
    END IF;

    IF public.bj_mark_once(v_job, 'notified:' || p_type || ':' || p_id::TEXT || ':' || v_appr::TEXT || ':' || v_epoch, v_account) THEN
      PERFORM public.ma_tell(p_schema, v_appr, 'waiting', v_item);
      -- The waiting clock (reminders) starts when this approver is told.
      INSERT INTO public.background_job_markers (job_code, marker_key, organisation_id, detail, created_at)
      VALUES (v_job, v_open, v_account,
              jsonb_build_object('schema', p_schema, 'item', v_item, 'approver_id', v_appr, 'epoch', v_epoch), NOW())
      ON CONFLICT (job_code, marker_key) DO UPDATE
        SET detail = EXCLUDED.detail, created_at = EXCLUDED.created_at, organisation_id = EXCLUDED.organisation_id;
    END IF;
    RETURN;
  END IF;

  -- No longer waiting: tell the requester the outcome (push + email only, M15), once per request.
  v_prev := (SELECT m.detail FROM public.background_job_markers m WHERE m.job_code = v_job AND m.marker_key = v_open);
  IF v_prev IS NULL THEN RETURN; END IF;
  DELETE FROM public.background_job_markers WHERE job_code = v_job AND marker_key = v_open;
  v_word := public.ma_outcome_word(p_status);
  IF v_word IS NULL THEN RETURN; END IF;
  IF public.bj_mark_once(v_job, 'outcome:' || p_type || ':' || p_id::TEXT || ':' || (v_prev ->> 'epoch'),
                         public.ma_project_account(p_schema, (v_prev -> 'item' ->> 'project_id')::UUID)) THEN
    PERFORM public.ma_tell(p_schema, (v_prev -> 'item' ->> 'requester_id')::UUID, 'outcome', v_prev -> 'item', v_word);
  END IF;
END;
$$;

-- Generic trigger. TG_ARGV: 0 schema ('public' | 'sim'), 1 item type, 2 status column, 3 approver column (optional).
CREATE OR REPLACE FUNCTION public.ma_source_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_new    JSONB := to_jsonb(NEW);
  v_old    JSONB := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END;
  v_status TEXT := v_new ->> TG_ARGV[2];
BEGIN
  IF TG_OP = 'UPDATE'
     AND (v_old ->> TG_ARGV[2]) IS NOT DISTINCT FROM v_status
     AND (TG_NARGS < 4 OR (v_old ->> TG_ARGV[3]) IS NOT DISTINCT FROM (v_new ->> TG_ARGV[3])) THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM public.ma_process(TG_ARGV[0], TG_ARGV[1], (v_new ->> 'id')::UUID, v_status);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'mobile_approvals: could not notify for % % (%): %', TG_ARGV[1], v_new ->> 'id', SQLSTATE, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t TEXT[];
BEGIN
  FOREACH t SLICE 1 IN ARRAY ARRAY[
    ARRAY['public', 'mandate_approvals',               'public', 'mandate',              'approval_status', ''],
    ARRAY['public', 'change_requests',                 'public', 'change_request',       'status',          'current_approver_user_id'],
    ARRAY['public', 'benefits_review_plan_approvals',  'public', 'benefits_review_plan', 'approval_status', 'approver_user_id'],
    ARRAY['public', 'record_authorisation_requests',   'public', 'record_signoff',       'status',          'authoriser_id'],
    ARRAY['public', 'stage_gate_reviews',              'public', 'stage_gate',           'status',          ''],
    ARRAY['public', 'timesheets',                      'public', 'timesheet',            'approval_status', ''],
    ARRAY['public', 'work_authorisations',             'public', 'work_authorisation',   'status',          'primary_approver_user_id'],
    ARRAY['sim',    'practice_change_requests',        'sim',    'change_request',       'status',          'current_approver_user_id'],
    ARRAY['sim',    'practice_benefits_review_plans',  'sim',    'benefits_review_plan', 'status',          ''],
    ARRAY['sim',    'record_authorisation_requests',   'sim',    'record_signoff',       'status',          'authoriser_id'],
    ARRAY['sim',    'timesheets',                      'sim',    'timesheet',            'approval_status', ''],
    ARRAY['sim',    'work_authorisations',             'sim',    'work_authorisation',   'status',          'primary_approver_user_id']
  ] LOOP
    IF to_regclass(t[1] || '.' || t[2]) IS NULL THEN
      RAISE NOTICE 'v1719: %.% not found — skipped', t[1], t[2];
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg_mobile_approvals_notify ON %I.%I', t[1], t[2]);
    IF t[6] = '' THEN
      EXECUTE format('CREATE TRIGGER trg_mobile_approvals_notify AFTER INSERT OR UPDATE ON %I.%I FOR EACH ROW '
                     'EXECUTE FUNCTION public.ma_source_trigger(%L, %L, %L)', t[1], t[2], t[3], t[4], t[5]);
    ELSE
      EXECUTE format('CREATE TRIGGER trg_mobile_approvals_notify AFTER INSERT OR UPDATE ON %I.%I FOR EACH ROW '
                     'EXECUTE FUNCTION public.ma_source_trigger(%L, %L, %L, %L)', t[1], t[2], t[3], t[4], t[5], t[6]);
    END IF;
  END LOOP;
END $$;

-- ── 2. Daily reminders (M10) ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.run_mobile_approvals_reminders(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_job      CONSTANT TEXT := 'mobile_approvals.remind';
  v_dry      BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  m          RECORD;
  v_schema   TEXT;
  v_type     TEXT;
  v_id       UUID;
  v_item     JSONB;
  v_account  UUID;
  v_tz       TEXT;
  v_today    DATE;
  v_days     INTEGER;
  v_n        INTEGER;
  v_appr     UUID;
  v_tail     TEXT;
  v_checked  INTEGER := 0;
  v_reminded INTEGER := 0;
  v_waiting  INTEGER := 0;
  v_errors   JSONB := '[]'::jsonb;
BEGIN
  FOR m IN
    SELECT b.marker_key, b.detail, b.created_at, b.organisation_id
      FROM public.background_job_markers b
     WHERE b.job_code = v_job AND b.marker_key LIKE 'open:%'
     ORDER BY b.created_at
  LOOP
    BEGIN
      v_schema := m.detail ->> 'schema';
      v_type := m.detail -> 'item' ->> 'item_type';
      v_id := (m.detail -> 'item' ->> 'item_id')::UUID;
      v_account := COALESCE(m.organisation_id, public.ma_project_account(v_schema, (m.detail -> 'item' ->> 'project_id')::UUID));
      v_tz := COALESCE(public.bj_account_time_zone(v_account), 'UTC');
      CONTINUE WHEN NOT public.bj_zone_due(p_context, v_tz);
      v_checked := v_checked + 1;
      CONTINUE WHEN v_dry;

      v_item := (SELECT to_jsonb(i) FROM public.ma_items(v_schema, v_type, v_id) i LIMIT 1);
      IF v_item IS NULL THEN
        -- Decided without the trigger seeing it (e.g. module switched off meanwhile): close quietly.
        DELETE FROM public.background_job_markers WHERE job_code = v_job AND marker_key = m.marker_key;
        CONTINUE;
      END IF;
      CONTINUE WHEN NOT COALESCE(public.ma_module_on_for(v_schema, v_account, NULL), FALSE);
      v_appr := (v_item ->> 'approver_id')::UUID;
      IF v_appr IS DISTINCT FROM (m.detail ->> 'approver_id')::UUID THEN
        -- Approver changed (e.g. a new executive): tell the new approver; the clock restarts.
        PERFORM public.ma_process(v_schema, v_type, v_id, NULL);
        CONTINUE;
      END IF;

      v_n := COALESCE((public.ma_settings(v_account) ->> 'reminder_working_days')::INT, 2);
      v_today := (NOW() AT TIME ZONE v_tz)::DATE;
      v_days := public.ma_working_days((m.created_at AT TIME ZONE v_tz)::DATE, v_today);
      v_tail := v_type || ':' || v_id::TEXT || ':' || v_appr::TEXT || ':' || (m.detail ->> 'epoch');

      IF v_days >= v_n AND public.bj_mark_once(v_job, 'reminder:' || v_tail, v_account) THEN
        PERFORM public.ma_tell(v_schema, v_appr, 'reminder', v_item);
        v_reminded := v_reminded + 1;
      END IF;
      IF v_days >= 2 * v_n AND public.bj_mark_once(v_job, 'still_waiting:' || v_tail, v_account) THEN
        PERFORM public.ma_tell(v_schema, (v_item ->> 'requester_id')::UUID, 'still_waiting', v_item);
        v_waiting := v_waiting + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('marker', m.marker_key, 'error', SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('checked', v_checked, 'reminders', v_reminded, 'still_waiting', v_waiting,
                            'errors', v_errors, 'dry_run', v_dry);
END;
$$;

-- ── 3. Sender support (service role only) ────────────────────────────────────
-- What the WhatsApp / SMS handler needs for one queued message. Nothing when it is no longer queued.
CREATE OR REPLACE FUNCTION public.ma_message_context(p_message_id UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT CASE WHEN m.id IS NULL THEN NULL ELSE jsonb_build_object(
           'id', m.id, 'status', m.status, 'channel', m.channel, 'kind', m.kind, 'to', m.to_number,
           'body', m.body, 'vars', m.template_vars,
           'provider', jsonb_build_object(
             'provider', pr.provider, 'test_mode', COALESCE(pr.test_mode, TRUE),
             'whatsapp_from', pr.whatsapp_from, 'sms_from', pr.sms_from,
             'template', CASE m.kind WHEN 'waiting' THEN pr.template_waiting WHEN 'reminder' THEN pr.template_reminder
                                     ELSE pr.template_code END,
             'status_callback_url', pr.status_callback_url)) END
    FROM public.mobile_approvals_messages m
    LEFT JOIN public.mobile_approvals_provider pr ON pr.id = 1
   WHERE m.id = p_message_id;
$$;

-- A WhatsApp message that failed falls back to SMS once, when the person consented to SMS (M3). The fallback
-- costs one more message (M7) and does not fall back again.
CREATE OR REPLACE FUNCTION public.ma_message_fallback(p_message_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  m public.mobile_approvals_messages;
  c public.mobile_approvals_contacts;
  v_ok BOOLEAN := FALSE;
BEGIN
  m := (SELECT x FROM public.mobile_approvals_messages x WHERE x.id = p_message_id FOR UPDATE);
  IF m.id IS NULL OR m.channel <> 'whatsapp' OR m.status <> 'failed' OR m.fallback_queued OR m.kind = 'code' THEN
    RETURN FALSE;
  END IF;
  c := (SELECT x FROM public.mobile_approvals_contacts x WHERE x.user_id = m.user_id);
  IF c.user_id IS NOT NULL AND c.sms_consent_at IS NOT NULL AND c.phone_verified_at IS NOT NULL
     AND COALESCE((public.ma_settings(m.account_id) ->> 'messaging_enabled')::BOOLEAN, FALSE) THEN
    v_ok := public.ma_queue_message(m.account_id, m.user_id, 'sms', m.kind, m.item_type, m.item_id, c.phone_e164,
                                    m.body, m.template_vars, m.id);
  END IF;
  UPDATE public.mobile_approvals_messages SET fallback_queued = TRUE, updated_at = NOW() WHERE id = m.id;
  RETURN v_ok;
END;
$$;

-- The handler's result: p_status 'sent' | 'failed' | 'test'.
CREATE OR REPLACE FUNCTION public.ma_message_result(p_message_id UUID, p_status TEXT, p_provider_id TEXT DEFAULT NULL,
                                                    p_error TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_fallback BOOLEAN := FALSE;
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'test') THEN
    RAISE EXCEPTION 'Unknown message status %', p_status USING ERRCODE = '22023';
  END IF;
  UPDATE public.mobile_approvals_messages
     SET status = p_status, provider_message_id = COALESCE(p_provider_id, provider_message_id),
         error = left(p_error, 500), sent_at = CASE WHEN p_status IN ('sent', 'test') THEN NOW() ELSE sent_at END,
         updated_at = NOW()
   WHERE id = p_message_id AND status = 'queued';
  IF p_status = 'failed' THEN v_fallback := public.ma_message_fallback(p_message_id); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'fallback_queued', v_fallback);
END;
$$;

-- Delivery status from the provider's callback (messaging-status Edge Function). Twilio statuses:
-- queued / accepted / sending / sent / delivered / read / undelivered / failed.
CREATE OR REPLACE FUNCTION public.ma_message_status(p_provider_id TEXT, p_status TEXT, p_error TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_id       UUID;
  v_status   TEXT := CASE lower(COALESCE(p_status, ''))
                       WHEN 'delivered' THEN 'delivered' WHEN 'read' THEN 'delivered'
                       WHEN 'failed' THEN 'failed' WHEN 'undelivered' THEN 'failed'
                       WHEN 'sent' THEN 'sent' ELSE NULL END;
  v_fallback BOOLEAN := FALSE;
BEGIN
  IF p_provider_id IS NULL OR v_status IS NULL THEN RETURN jsonb_build_object('ok', TRUE, 'ignored', TRUE); END IF;
  v_id := (SELECT m.id FROM public.mobile_approvals_messages m WHERE m.provider_message_id = p_provider_id LIMIT 1);
  IF v_id IS NULL THEN RETURN jsonb_build_object('ok', TRUE, 'ignored', TRUE); END IF;
  -- Never step back: delivered stays delivered.
  UPDATE public.mobile_approvals_messages
     SET status = v_status, error = CASE WHEN v_status = 'failed' THEN left(COALESCE(p_error, error), 500) ELSE error END,
         updated_at = NOW()
   WHERE id = v_id AND status <> 'delivered' AND NOT (status = 'failed' AND v_status = 'sent');
  IF v_status = 'failed' THEN v_fallback := public.ma_message_fallback(v_id); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'fallback_queued', v_fallback);
END;
$$;

-- Phone-notification subscriptions: the table was defined in v353 but never created on every
-- database. Create it here if it is missing (same shape as v353); each person sees only their own.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL DEFAULT '',
  auth text NOT NULL DEFAULT '',
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint)
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON public.push_subscriptions (user_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions"
  ON public.push_subscriptions
  FOR ALL
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
COMMENT ON TABLE public.push_subscriptions IS 'Web Push subscription endpoints per user/device for PWA notifications.';
INSERT INTO database_tables (table_name, table_description, is_system_table, is_active)
VALUES ('push_subscriptions', 'Web Push subscription endpoints and keys per user for PWA notifications', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

-- Phone-notification subscriptions of one person (sign-in id), and removal of an expired one.
CREATE OR REPLACE FUNCTION public.ma_push_targets(p_auth_user UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    FROM public.push_subscriptions s
   WHERE s.user_id = p_auth_user AND s.p256dh <> '' AND s.auth <> '';
$$;

CREATE OR REPLACE FUNCTION public.ma_push_remove(p_endpoint TEXT)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint;
$$;

-- ── 4. Grants ────────────────────────────────────────────────────────────────
DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.ma_working_days(DATE, DATE)', 'public.ma_outcome_word(TEXT)', 'public.ma_project_manager(TEXT, UUID)',
    'public.ma_process(TEXT, TEXT, UUID, TEXT)', 'public.ma_source_trigger()',
    'public.run_mobile_approvals_reminders(JSONB)', 'public.ma_message_context(UUID)',
    'public.ma_message_fallback(UUID)', 'public.ma_message_result(UUID, TEXT, TEXT, TEXT)',
    'public.ma_message_status(TEXT, TEXT, TEXT)', 'public.ma_push_targets(UUID)', 'public.ma_push_remove(TEXT)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

-- ── 5. Job catalogue (rule 80) ───────────────────────────────────────────────
SELECT public.background_job_register(
  p_code => 'mobile_approvals.remind',
  p_name => 'Approval reminders',
  p_kind => 'sql',
  p_description => 'Once a day in each organisation''s time zone: reminds approvers of approvals waiting longer than the organisation''s reminder days and tells requesters when it has waited twice as long (v1370 M10). Platform and Simulator.',
  p_owner_system => 'platform',
  p_sql_function => 'public.run_mobile_approvals_reminders',
  p_cron => '0 9 * * 1-5',
  p_time_basis => 'organisation',
  p_timeout_seconds => 900
);

SELECT public.background_job_register(
  p_code => 'mobile_approvals.message',
  p_name => 'WhatsApp / SMS approval messages',
  p_kind => 'handler',
  p_description => 'Sends one queued WhatsApp or SMS approval message through the message provider (Twilio first) and records the result; a failed WhatsApp message falls back to SMS once (v1370 M3, M4).',
  p_owner_system => 'platform',
  p_timeout_seconds => 60,
  p_max_attempts => 4,
  p_backoff_schedule => ARRAY[60, 300, 1800],
  p_batch_size => 25
);

SELECT public.background_job_register(
  p_code => 'mobile_approvals.push',
  p_name => 'Approval phone notifications',
  p_kind => 'handler',
  p_description => 'Sends one phone (web push) notification about an approval to every device the person switched on; removes expired subscriptions (v1370 M3).',
  p_owner_system => 'platform',
  p_timeout_seconds => 60,
  p_max_attempts => 3,
  p_backoff_schedule => ARRAY[60, 600],
  p_batch_size => 50
);

SELECT public.background_job_register(
  p_code => 'mobile_approvals.email',
  p_name => 'Approval emails',
  p_kind => 'handler',
  p_description => 'Sends one approval email with a link to the phone approval page (v1370 M3, M15).',
  p_owner_system => 'platform',
  p_timeout_seconds => 60,
  p_max_attempts => 5,
  p_batch_size => 50
);

DO $$ BEGIN RAISE NOTICE 'v1719_mobile_approvals_notify.sql completed'; END $$;
