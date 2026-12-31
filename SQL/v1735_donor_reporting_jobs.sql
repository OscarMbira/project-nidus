-- =============================================================================
-- v1735 — v1372 Donor and grant reporting pack — reminders job and message texts (rule 80)
-- PRD: projectprd/v1372_donor_grant_reporting_pack_PRD.md · Plan: projectplan/v1372_donor_grant_reporting_pack_plan.md
--
--   donor_reporting.remind  SQL, daily 08:00 organisation time (R9, R11):
--     · once, the set number of days before a report is due (organisation setting, default 14), tells the grant
--       manager and the project manager the report is coming due;
--     · once, the day after the due date, tells them it is overdue;
--     · refreshes the Grant Register's Next Report Due / Reports Overdue.
--   Platform: in-app notice + email. Simulator: in-app notice only. A report already submitted is not reminded.
-- Message texts for the reminders and the sign-off flow (used by v1733 dr_notify).
-- Requires v1732–v1733. Idempotent.
-- =============================================================================

-- ── 1. Message texts (rule 25.1; {placeholders} filled by bj_render) ─────────
INSERT INTO public.background_job_messages (message_key, title, body, description) VALUES
  ('donor_report_due', 'Donor report for {grant} is due on {due}',
   E'The report for {grant} ({project}), period {period}, is due on {due}.\n\nStart or finish it on the Donor reports page.',
   'v1372: the set number of days before a donor report is due (grant manager and project manager).'),
  ('donor_report_overdue', 'Donor report for {grant} is overdue',
   E'The report for {grant} ({project}), period {period}, was due on {due} and has not been submitted.',
   'v1372: the day after a donor report''s due date (grant manager and project manager).'),
  ('donor_report_submitted', 'Donor report {report} is waiting for your sign-off',
   E'{person} submitted donor report {report} for {grant} ({project}).\n\nPlease check the {signoff} and approve or return it with a comment.',
   'v1372: a donor report was submitted (project manager for results, finance approver for figures).'),
  ('donor_report_returned', 'Donor report {report} was returned',
   E'{person} returned donor report {report} for {grant} ({project}).\n\nComment: {comment}',
   'v1372: a sign-off returned a donor report to draft (to the person who submitted it).'),
  ('donor_report_approved', 'Donor report {report} is approved',
   E'Donor report {report} for {grant} ({project}) has both sign-offs. The Grant Register and Results Framework are updated.',
   'v1372: both sign-offs given (to the person who submitted it and the grant manager).')
ON CONFLICT (message_key) DO UPDATE SET
  title = EXCLUDED.title, body = EXCLUDED.body, description = EXCLUDED.description, updated_at = NOW();

-- ── 2. The job ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.run_donor_reporting_reminders(p_context JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, sim SET row_security = off
AS $$
DECLARE
  v_job      CONSTANT TEXT := 'donor_reporting.remind';
  v_dry      BOOLEAN := COALESCE((p_context ->> 'dry_run')::BOOLEAN, FALSE);
  p          RECORD;
  v_tz       TEXT;
  v_today    DATE;
  v_before   INTEGER;
  v_kind     TEXT;
  v_vars     JSONB;
  v_url      TEXT;
  v_users    UUID[];
  u          UUID;
  v_setups   UUID[] := '{}';
  v_checked  INTEGER := 0;
  v_sent     INTEGER := 0;
  v_errors   JSONB := '[]'::jsonb;
BEGIN
  FOR p IN
    SELECT 'public'::TEXT AS sch, pr.id, pr.period_number, pr.period_start, pr.period_end, pr.due_date,
           su.id AS setup_id, su.project_id, su.account_id, su.grant_record_id, su.grant_manager,
           (SELECT x.project_manager_user_id FROM public.projects x WHERE x.id = su.project_id) AS pm
      FROM public.donor_report_periods pr
      JOIN public.donor_grant_setups su ON su.id = pr.setup_id AND NOT su.is_deleted AND su.status = 'active'
     WHERE pr.status = 'open'
       AND NOT EXISTS (SELECT 1 FROM public.donor_reports r WHERE r.period_id = pr.id AND NOT r.is_deleted AND r.status = 'submitted')
    UNION ALL
    SELECT 'sim', pr.id, pr.period_number, pr.period_start, pr.period_end, pr.due_date,
           su.id, su.project_id, su.account_id, su.grant_record_id, su.grant_manager,
           (SELECT public.ma_user(x.user_id) FROM sim.practice_projects x WHERE x.id = su.project_id)
      FROM sim.donor_report_periods pr
      JOIN sim.donor_grant_setups su ON su.id = pr.setup_id AND NOT su.is_deleted AND su.status = 'active'
     WHERE pr.status = 'open'
       AND NOT EXISTS (SELECT 1 FROM sim.donor_reports r WHERE r.period_id = pr.id AND NOT r.is_deleted AND r.status = 'submitted')
     ORDER BY 6
  LOOP
    BEGIN
      v_tz := COALESCE(public.bj_account_time_zone(p.account_id), 'UTC');
      CONTINUE WHEN NOT public.bj_zone_due(p_context, v_tz);
      CONTINUE WHEN NOT public.dr_module_on(p.sch, p.account_id, NULL);
      v_today := (NOW() AT TIME ZONE v_tz)::DATE;
      v_before := COALESCE((public.dr_settings(p.account_id)).reminder_days_before, 14);
      v_kind := CASE WHEN v_today > p.due_date THEN 'overdue'
                     WHEN v_today >= p.due_date - v_before THEN 'due' END;
      v_checked := v_checked + 1;
      CONTINUE WHEN v_dry;
      IF NOT (p.setup_id = ANY (v_setups)) THEN
        v_setups := v_setups || p.setup_id;
        IF p.sch = 'sim' THEN PERFORM sim.dr_refresh_grant(p.setup_id); ELSE PERFORM public.dr_refresh_grant(p.setup_id); END IF;
      END IF;
      CONTINUE WHEN v_kind IS NULL;
      CONTINUE WHEN NOT public.bj_mark_once(v_job, p.sch || ':' || v_kind || ':' || p.id::TEXT, p.account_id);
      v_vars := jsonb_build_object(
        'grant', COALESCE(public.dr_record(p.sch, p.grant_record_id) ->> 'title', 'the grant'),
        'project', public.ma_project_name(p.sch, p.project_id),
        'period', p.period_number::TEXT || ' (' || to_char(p.period_start, 'DD Mon YYYY') || ' to ' || to_char(p.period_end, 'DD Mon YYYY') || ')',
        'due', to_char(p.due_date, 'DD Mon YYYY'));
      v_url := CASE WHEN p.sch = 'sim' THEN '/simulator/practice-donor-reports'
                    ELSE '/pm/reporting/donor-reports?projectId=' || COALESCE(public.ma_project_code('public', p.project_id), p.project_id::TEXT) END;
      v_users := ARRAY(SELECT DISTINCT x FROM unnest(ARRAY[p.grant_manager, p.pm]) x WHERE x IS NOT NULL);
      FOREACH u IN ARRAY v_users LOOP
        PERFORM public.dr_notify(p.sch, u, p.project_id, 'donor_report_' || v_kind, v_vars, v_url, p.id, TRUE,
                                 v_kind || ':' || p.id::TEXT);
      END LOOP;
      v_sent := v_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('period', p.id, 'schema', p.sch, 'error', SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('checked', v_checked, 'reminded', v_sent, 'errors', v_errors, 'dry_run', v_dry);
END;
$$;

REVOKE ALL ON FUNCTION public.run_donor_reporting_reminders(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_donor_reporting_reminders(jsonb) TO service_role;

-- ── 3. Job catalogue (rule 80) ───────────────────────────────────────────────
SELECT public.background_job_register(
  p_code => 'donor_reporting.remind',
  p_name => 'Donor report reminders',
  p_kind => 'sql',
  p_description => 'Once a day in each organisation''s time zone: tells the grant manager and project manager once when a donor report is coming due (organisation setting, default 14 days) and once when it is overdue, and refreshes the Grant Register''s reporting fields (v1372 R9, R11). Platform and Simulator (in-app only).',
  p_owner_system => 'platform',
  p_sql_function => 'public.run_donor_reporting_reminders',
  p_cron => '0 8 * * *',
  p_time_basis => 'organisation',
  p_timeout_seconds => 600
);

DO $$ BEGIN RAISE NOTICE 'v1735_donor_reporting_jobs.sql completed'; END $$;
