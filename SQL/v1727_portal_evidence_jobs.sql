-- =============================================================================
-- v1727 — v1371 Client and donor portal with evidence — background jobs (rule 80)
-- PRD: projectprd/v1371_client_donor_portal_evidence_PRD.md · Plan: projectplan/v1371_client_donor_portal_evidence_plan.md
--
--   portal.email            handler: one guest / manager email with a link <SITE_URL><path> (P9)
--   portal.remind           SQL, weekdays 09:00 organisation time: one reminder to the guests of a sign-off still
--                           waiting after the organisation's reminder working days (P9, default 5)
--   portal.activity_cleanup SQL, daily 02:30 UTC: removes guest activity older than 12 months and ended visits older
--                           than 12 months; sign-offs are kept (P13)
-- Platform only: the Simulator never emails and its sign-offs are decided at once (P11).
-- Display-ID triggers are created in v1724. Requires v1724–v1726. Idempotent.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.run_portal_reminders(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_job      CONSTANT TEXT := 'portal.remind';
  v_dry      BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  s          RECORD;
  g          RECORD;
  v_account  UUID;
  v_tz       TEXT;
  v_n        INTEGER;
  v_days     INTEGER;
  v_checked  INTEGER := 0;
  v_reminded INTEGER := 0;
  v_errors   JSONB := '[]'::jsonb;
BEGIN
  FOR s IN
    SELECT ps.id, ps.portal_id, ps.project_id, ps.milestone_id, ps.sent_at, c.portal_slug, c.portal_name,
           m.milestone_name
      FROM public.portal_signoffs ps
      JOIN public.client_portal_configs c ON c.id = ps.portal_id
      JOIN public.milestones m ON m.id = ps.milestone_id
     WHERE ps.status = 'waiting' AND c.is_active AND NOT c.is_deleted
     ORDER BY ps.sent_at
  LOOP
    BEGIN
      v_account := public.ma_project_account('public', s.project_id);
      v_tz := COALESCE(public.bj_account_time_zone(v_account), 'UTC');
      CONTINUE WHEN NOT public.bj_zone_due(p_context, v_tz);
      CONTINUE WHEN NOT public.pe_module_on('public', v_account, NULL);
      v_checked := v_checked + 1;
      CONTINUE WHEN v_dry;
      v_n := (public.pe_settings(v_account)).reminder_working_days;
      v_days := public.ma_working_days((s.sent_at AT TIME ZONE v_tz)::DATE, (NOW() AT TIME ZONE v_tz)::DATE);
      IF v_days >= v_n AND public.bj_mark_once(v_job, 'reminder:' || s.id::TEXT, v_account) THEN
        FOR g IN SELECT x.id, x.guest_email FROM public.client_portal_guests x
                  WHERE x.portal_id = s.portal_id AND x.status = 'active' AND NOT x.is_deleted
                    AND (x.expires_at IS NULL OR x.expires_at > NOW()) LOOP
          PERFORM public.pe_guest_email(g.guest_email, 'portal_signoff_reminder',
            jsonb_build_object('milestone', s.milestone_name, 'project', public.ma_project_name('public', s.project_id),
                               'portal', s.portal_name, 'sent', to_char(s.sent_at AT TIME ZONE v_tz, 'DD Mon YYYY')),
            '/portal/' || s.portal_slug, 'portal-reminder:' || s.id::TEXT || ':' || g.id::TEXT, v_account);
        END LOOP;
        v_reminded := v_reminded + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('signoff', s.id, 'error', SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('checked', v_checked, 'reminded', v_reminded, 'errors', v_errors, 'dry_run', v_dry);
END;
$$;

CREATE OR REPLACE FUNCTION public.run_portal_activity_cleanup(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off
AS $$
DECLARE
  v_dry      BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  v_activity INTEGER;
  v_visits   INTEGER;
BEGIN
  IF v_dry THEN
    RETURN jsonb_build_object('dry_run', TRUE,
      'activity', (SELECT count(*) FROM public.portal_activity WHERE created_at < NOW() - INTERVAL '12 months'),
      'visits', (SELECT count(*) FROM public.client_portal_sessions
                  WHERE session_started_at < NOW() - INTERVAL '12 months' AND (session_ended_at IS NOT NULL OR expires_at < NOW())));
  END IF;
  DELETE FROM public.portal_activity WHERE created_at < NOW() - INTERVAL '12 months';
  GET DIAGNOSTICS v_activity = ROW_COUNT;
  DELETE FROM public.client_portal_sessions
   WHERE session_started_at < NOW() - INTERVAL '12 months' AND (session_ended_at IS NOT NULL OR expires_at < NOW());
  GET DIAGNOSTICS v_visits = ROW_COUNT;
  RETURN jsonb_build_object('activity', v_activity, 'visits', v_visits, 'dry_run', FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.run_portal_reminders(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_portal_activity_cleanup(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_portal_reminders(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.run_portal_activity_cleanup(jsonb) TO service_role;

-- ── Job catalogue (rule 80) ──────────────────────────────────────────────────
SELECT public.background_job_register(
  p_code => 'portal.remind',
  p_name => 'Client portal sign-off reminders',
  p_kind => 'sql',
  p_description => 'Once a day in each organisation''s time zone: emails the guests of a portal once when a milestone sign-off has waited longer than the organisation''s reminder working days (v1371 P9). Platform only.',
  p_owner_system => 'platform',
  p_sql_function => 'public.run_portal_reminders',
  p_cron => '0 9 * * 1-5',
  p_time_basis => 'organisation',
  p_timeout_seconds => 600
);

SELECT public.background_job_register(
  p_code => 'portal.activity_cleanup',
  p_name => 'Client portal activity clean-up',
  p_kind => 'sql',
  p_description => 'Daily: removes portal guest activity and ended guest visits older than 12 months. Sign-offs and their evidence snapshots are kept (v1371 P13).',
  p_owner_system => 'platform',
  p_sql_function => 'public.run_portal_activity_cleanup',
  p_cron => '30 2 * * *',
  p_time_basis => 'utc',
  p_timeout_seconds => 600
);

SELECT public.background_job_register(
  p_code => 'portal.email',
  p_name => 'Client portal emails',
  p_kind => 'handler',
  p_description => 'Sends one client portal email (invitation, sign-in code, sign-off request, reminder, published report, decision to the project manager); the link is built from SITE_URL (v1371 P2, P9).',
  p_owner_system => 'platform',
  p_timeout_seconds => 60,
  p_max_attempts => 5,
  p_batch_size => 50
);

DO $$ BEGIN RAISE NOTICE 'v1727_portal_evidence_jobs.sql completed'; END $$;
