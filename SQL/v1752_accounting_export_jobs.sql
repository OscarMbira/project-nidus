-- =============================================================================
-- v1752 — v1374 Accounting export: background jobs and message texts (rule 80)
-- Plan: projectplan/v1374_accounting_export_plan.md · Requires v1750, v1751, v1592 (queue_email), v1562 (bj_*).
--
--   accounting.send           handler, queued by public|sim.ae_dispatch: sends one invoice / credit note / journal to
--                             Xero or Sage (the Simulator practice ledger is delivered at once in the database).
--   accounting.read_payments  handler, hourly UTC: connections due a payment read (organisation's every-N-hours
--                             setting, default 4) — ask public.ae_w_due_reads('payments').
--   accounting.read_spend     handler, hourly UTC: connections due their once-a-day spend read at the organisation's
--                             hour in its own time zone — public.ae_w_due_reads('spend').
--   accounting.refresh        handler, queued by Refresh now: payments and spend of one connection.
--   accounting.digest         SQL, 07:00 organisation time: at most one email a day to the people who manage
--                             accounting, only when records failed or a ledger needs reconnecting (A13).
-- Idempotent: records are unique per ledger and document; payments and spend are unique per ledger item; the
-- digest is marked once per organisation, person and day.
-- =============================================================================

-- ── 1. Message texts (rule 25.1; {placeholders} filled by bj_render) ─────────
INSERT INTO public.background_job_messages (message_key, title, body, description) VALUES
  ('accounting_record_failed', '{reference} was not sent to the ledger',
   E'{reference} could not be sent to the ledger.\n\n{reason}\n\nOpen Accounting › Records to fix it and send it again.',
   'v1374: an invoice, credit note or internal recharge could not be sent to the ledger (people who manage accounting; the learner in the Simulator).'),
  ('accounting_needs_reconnect', 'Reconnect {connection}',
   E'The ledger connection "{connection}" stopped working, so nothing is being sent or read.\n\nOpen Accounting › Connections and choose Reconnect.',
   'v1374: a live ledger refused the connection (people who manage accounting).'),
  ('accounting_contact_choice', 'Choose the ledger contact for {reference}',
   E'Several contacts in the ledger have the same name as the client on {reference}.\n\nOpen the client''s page and choose the ledger contact; the record is then sent again.',
   'v1374: more than one ledger contact matched the client''s name (people who manage accounting; the learner in the Simulator).'),
  ('accounting_digest', 'Accounting needs attention',
   E'Today in Accounting:\n- Records not sent: {failed}\n- Ledger connections to reconnect: {reconnect}\n\nOpen Money & Resources › Accounting to fix them.',
   'v1374: daily email, only when something needs action (people who manage accounting).')
ON CONFLICT (message_key) DO UPDATE SET
  title = EXCLUDED.title, body = EXCLUDED.body, description = EXCLUDED.description, updated_at = NOW();

-- ── 2. Daily digest (A13) ────────────────────────────────────────────────────
-- Platform organisations only; Simulator learners get in-app notices (and the general daily notice digest).
CREATE OR REPLACE FUNCTION public.run_accounting_digest(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_dry     BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  v_msg     public.background_job_messages;
  v_org     RECORD;
  v_user    RECORD;
  v_tz      TEXT;
  v_day     TEXT;
  v_vars    JSONB;
  v_sent    INTEGER := 0;
  v_orgs    INTEGER := 0;
BEGIN
  v_msg := (SELECT m FROM public.background_job_messages m WHERE m.message_key = 'accounting_digest');
  IF v_msg.message_key IS NULL THEN RETURN jsonb_build_object('processed', 0, 'note', 'message missing'); END IF;
  FOR v_org IN
    SELECT c.scope_id AS account_id,
           (SELECT count(*) FROM public.accounting_records r WHERE r.scope_id = c.scope_id AND r.status = 'failed') AS failed,
           count(*) FILTER (WHERE c.status = 'needs_reconnect') AS reconnect
      FROM public.ledger_connections c
     WHERE c.status <> 'removed'
     GROUP BY c.scope_id
  LOOP
    CONTINUE WHEN v_org.failed = 0 AND v_org.reconnect = 0;
    v_tz := public.ae_time_zone('public', v_org.account_id);
    CONTINUE WHEN NOT public.bj_zone_due(p_context, v_tz);
    CONTINUE WHEN NOT public.ae_on('public', v_org.account_id, NULL);
    v_orgs := v_orgs + 1;
    v_day := to_char((NOW() AT TIME ZONE v_tz)::DATE, 'YYYY-MM-DD');
    v_vars := jsonb_build_object('failed', v_org.failed, 'reconnect', v_org.reconnect);
    FOR v_user IN
      SELECT u.id, u.email FROM public.users u
       WHERE u.id IN (SELECT public.ae_manager_user_ids(v_org.account_id))
         AND NOT COALESCE(u.is_deleted, FALSE) AND u.email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
    LOOP
      CONTINUE WHEN v_dry;
      CONTINUE WHEN NOT public.bj_mark_once('accounting.digest', 'ae-digest:' || v_org.account_id::TEXT || ':' || v_user.id::TEXT || ':' || v_day,
                                            v_org.account_id);
      PERFORM public.queue_email(v_user.email, public.bj_render(v_msg.title, v_vars), NULL, public.bj_render(v_msg.body, v_vars),
                                 'ae-digest:' || v_org.account_id::TEXT || ':' || v_user.id::TEXT || ':' || v_day, v_org.account_id, FALSE);
      v_sent := v_sent + 1;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('processed', v_sent, 'organisations', v_orgs, 'dry_run', v_dry);
END;
$$;
REVOKE ALL ON FUNCTION public.run_accounting_digest(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_accounting_digest(JSONB) TO service_role;

-- ── 3. Catalogue ─────────────────────────────────────────────────────────────
SELECT public.background_job_register(
  p_code => 'accounting.send',
  p_name => 'Accounting: send to ledger',
  p_kind => 'handler',
  p_description => 'Sends one issued invoice, credit note or internal recharge journal to the organisation''s Xero or Sage ledger in the organisation currency; finds or creates the client contact; marks the record Sent or Failed (v1374 A4, A5, A11).',
  p_owner_system => 'platform',
  p_timeout_seconds => 60,
  p_max_attempts => 12,
  p_backoff_schedule => ARRAY[60, 300, 900, 1800, 3600, 3600, 3600, 3600, 3600, 3600, 3600],
  p_batch_size => 25,
  p_per_org_batch_cap => 10
);

SELECT public.background_job_register(
  p_code => 'accounting.read_payments',
  p_name => 'Accounting: read payments',
  p_kind => 'handler',
  p_description => 'Every hour: for each ledger connection due a read (organisation setting, default every 4 hours) reads payments on invoices sent to that ledger and records them, setting Part paid / Paid (v1374 A8).',
  p_owner_system => 'platform',
  p_cron => '5 * * * *',
  p_time_basis => 'utc',
  p_timeout_seconds => 300,
  p_max_attempts => 1
);

SELECT public.background_job_register(
  p_code => 'accounting.read_spend',
  p_name => 'Accounting: read actual costs',
  p_kind => 'handler',
  p_description => 'Every hour: for each ledger connection whose daily read hour has come in the organisation''s time zone, reads spend tagged with each project''s tracking code and saves it as locked From-ledger actual costs (v1374 A7).',
  p_owner_system => 'platform',
  p_cron => '15 * * * *',
  p_time_basis => 'utc',
  p_timeout_seconds => 300,
  p_max_attempts => 1
);

SELECT public.background_job_register(
  p_code => 'accounting.refresh',
  p_name => 'Accounting: refresh now',
  p_kind => 'handler',
  p_description => 'Queued by Refresh now: reads payments and actual costs of one ledger connection straight away (v1374 story 23).',
  p_owner_system => 'platform',
  p_timeout_seconds => 120,
  p_max_attempts => 2,
  p_batch_size => 10
);

SELECT public.background_job_register(
  p_code => 'accounting.digest',
  p_name => 'Accounting: daily email',
  p_kind => 'sql',
  p_description => 'Once a day in each organisation''s time zone: one email to the people who manage accounting, only when records were not sent or a ledger needs reconnecting (v1374 A13).',
  p_owner_system => 'platform',
  p_sql_function => 'public.run_accounting_digest',
  p_cron => '0 7 * * *',
  p_time_basis => 'organisation'
);

-- Check
SELECT code, kind, cron, time_basis FROM public.background_jobs WHERE code LIKE 'accounting.%' ORDER BY code;
SELECT message_key FROM public.background_job_messages WHERE message_key LIKE 'accounting\_%' ORDER BY 1;

DO $$ BEGIN RAISE NOTICE 'v1752_accounting_export_jobs.sql completed'; END $$;
