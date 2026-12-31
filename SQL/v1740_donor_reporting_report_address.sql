-- =============================================================================
-- v1740 — v1372 Donor and grant reporting: report page a PMO admin can open (gate DR-01 fix)
-- Plan: projectplan/v1372_donor_grant_reporting_pack_plan.md (§7 gate run)
--
-- Every /pm/... page is closed to a person whose roles are PMO only, so a PMO admin named as finance approver was
-- sent to the Dashboard from the "waiting for your sign-off" notice and could not sign. One report now also opens
-- at /donor-reports/<reference> (open to every role; the report's own permissions decide what each person may do).
--   1. public.dr_report_url: Platform notices and emails link to /donor-reports/<reference>.
--   2. Notices already sent with a /pm/reporting/donor-reports/<reference> link are pointed at the new address
--      (the calendar link /pm/reporting/donor-reports?projectId=... is left alone).
--   3. donor_overview (public + sim) returns report_ref per grant, so a PMO overview row opens that report.
-- The old /pm/reporting/donor-reports/<reference> page still works. Idempotent. Run after v1733.
-- =============================================================================

-- 1 ──────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.dr_report_url(p_schema TEXT, p_ref TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN p_schema = 'sim' THEN '/simulator/practice-donor-reports/' ELSE '/donor-reports/' END
         || p_ref;
$$;

-- 2 ──────────────────────────────────────────────────────────────────────────
UPDATE public.notifications
   SET action_url = '/donor-reports/' || substr(action_url, length('/pm/reporting/donor-reports/') + 1)
 WHERE notification_category = 'donor_reporting'
   AND action_url LIKE '/pm/reporting/donor-reports/%';

-- 3 ──────────────────────────────────────────────────────────────────────────
DO $do$
DECLARE
  s TEXT;
BEGIN
  FOREACH s IN ARRAY ARRAY['public', 'sim'] LOOP
    EXECUTE format($f$CREATE OR REPLACE FUNCTION %1$I.donor_overview() RETURNS JSONB
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, sim SET row_security = off
      AS $b$
      DECLARE
        v_rows JSONB;
      BEGIN
        IF auth.uid() IS NULL THEN RETURN public.pe_fail('not_signed_in'); END IF;
        v_rows := (
          SELECT COALESCE(jsonb_agg(r ORDER BY lower(r ->> 'grant_title'), r ->> 'project_code'), '[]'::jsonb)
            FROM (SELECT jsonb_build_object(
                    'setup_id', su.id, 'project_id', su.project_id,
                    'project_code', public.ma_project_code(%2$L, su.project_id), 'project_name', public.ma_project_name(%2$L, su.project_id),
                    'grant_title', COALESCE(g.x ->> 'title', ''), 'grant_display_id', g.x ->> 'display_id',
                    'donor', g.x -> 'field_values' ->> 'donor',
                    'next_due', (SELECT min(p.due_date) FROM %1$I.donor_report_periods p WHERE p.setup_id = su.id AND p.status = 'open'),
                    'due_soon', (SELECT count(*) FROM %1$I.donor_report_periods p
                                  WHERE p.setup_id = su.id AND p.status = 'open' AND p.due_date >= CURRENT_DATE
                                    AND p.due_date <= CURRENT_DATE + COALESCE((public.dr_settings(su.account_id)).reminder_days_before, 14)
                                    AND NOT EXISTS (SELECT 1 FROM %1$I.donor_reports r WHERE r.period_id = p.id AND NOT r.is_deleted AND r.status = 'submitted')),
                    'overdue', (SELECT count(*) FROM %1$I.donor_report_periods p
                                 WHERE p.setup_id = su.id AND p.status = 'open' AND p.due_date < CURRENT_DATE),
                    'waiting', (SELECT count(*) FROM %1$I.donor_reports r WHERE r.setup_id = su.id AND NOT r.is_deleted AND r.status = 'submitted'),
                    'approved_quarter', (SELECT count(*) FROM %1$I.donor_reports r WHERE r.setup_id = su.id AND NOT r.is_deleted
                                           AND r.status = 'approved' AND r.approved_at >= date_trunc('quarter', NOW())),
                    'last_approved_at', (SELECT max(r.approved_at) FROM %1$I.donor_reports r WHERE r.setup_id = su.id AND NOT r.is_deleted),
                    -- v1740: the report a row opens — the one waiting for sign-off, else the newest.
                    'report_ref', (SELECT COALESCE(NULLIF(r.report_reference, ''), r.id::TEXT) FROM %1$I.donor_reports r
                                    WHERE r.setup_id = su.id AND NOT r.is_deleted
                                    ORDER BY (r.status = 'submitted') DESC, r.created_at DESC LIMIT 1)) AS r
                    FROM %1$I.donor_grant_setups su
                    CROSS JOIN LATERAL (SELECT public.dr_record(%2$L, su.grant_record_id) AS x) g
                   WHERE NOT su.is_deleted AND su.status = 'active'
                     AND public.pe_is_member(%2$L, su.project_id)
                     AND public.dr_module_on(%2$L, public.ma_project_account(%2$L, su.project_id), auth.uid())) q);
        RETURN jsonb_build_object('ok', TRUE, 'rows', v_rows,
          'totals', jsonb_build_object(
            'grants', jsonb_array_length(v_rows),
            'due_soon', (SELECT COALESCE(sum((e ->> 'due_soon')::INTEGER), 0) FROM jsonb_array_elements(v_rows) e),
            'overdue', (SELECT COALESCE(sum((e ->> 'overdue')::INTEGER), 0) FROM jsonb_array_elements(v_rows) e),
            'waiting', (SELECT COALESCE(sum((e ->> 'waiting')::INTEGER), 0) FROM jsonb_array_elements(v_rows) e),
            'approved_quarter', (SELECT COALESCE(sum((e ->> 'approved_quarter')::INTEGER), 0) FROM jsonb_array_elements(v_rows) e)));
      END;
      $b$$f$, s, s);
  END LOOP;
END $do$;

-- Checks: the new address; no donor notice left on the old report address.
SELECT public.dr_report_url('public', 'DRP-0001') AS platform_link, public.dr_report_url('sim', 'SDRP-0001') AS simulator_link;
SELECT count(*) AS old_report_links_left FROM public.notifications
 WHERE notification_category = 'donor_reporting' AND action_url LIKE '/pm/reporting/donor-reports/%';
