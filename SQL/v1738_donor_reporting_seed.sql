-- =============================================================================
-- v1738 — v1372 Donor and grant reporting pack — sample data (rule 18.2)
--   One donor reporting set-up on the NGO sample grant "SWRL – Northern Development Fund" (project SEED334-PRJ-08,
--   grant record 00000000-0000-4000-c208-000000000001), six-monthly periods from 2026-04-01 (so period 2 is due
--   2027-04-30, the grant's existing Next Report Due), four indicators, and an approved report for period 1
--   (April – September 2026) with both sign-offs. Approval goes through public.dr_apply, so the Grants register and
--   Results Framework move on exactly as a real approval would. Report reference is left blank: the Admin ID rule
--   (Admin v290) assigns it (rule 16.2).
--   Simulator: no practice grant records exist in sim (the NGO samples are Platform only), so there is no Simulator
--   sample; learners set up their own grant on the practice pages.
--   Idempotent: does nothing when the grant already has a set-up, or the sample grant / two project people are missing.
--   Run after v1732, v1733, v1735–v1737 and Admin v290.
-- =============================================================================

DO $do$
DECLARE
  v_grant    UUID := '00000000-0000-4000-c208-000000000001';
  v_tpl      UUID := '00000000-0000-4000-d372-000000000001';
  v_project  UUID;
  v_account  UUID;
  v_g        JSONB;
  v_people   JSONB;
  v_preparer UUID;
  v_finance  UUID;
  v_setup    UUID := gen_random_uuid();
  v_period   UUID;
  v_report   UUID := gen_random_uuid();
  v_res      JSONB;
BEGIN
  IF EXISTS (SELECT 1 FROM public.donor_grant_setups s WHERE s.grant_record_id = v_grant AND NOT s.is_deleted) THEN
    RAISE NOTICE 'v1738: the sample grant already has a donor reporting set-up - nothing to do';
    RETURN;
  END IF;
  v_g := public.dr_record('public', v_grant);
  IF v_g IS NULL THEN
    RAISE NOTICE 'v1738: sample grant not found - nothing to do';
    RETURN;
  END IF;
  v_project := (SELECT COALESCE(r.record_project_id, r.project_id) FROM public.local_register_records r WHERE r.id = v_grant);
  v_account := (SELECT p.account_id FROM public.projects p WHERE p.id = v_project);
  v_people := public.dr_people('public', v_project);
  v_preparer := NULLIF(v_people -> 0 ->> 'id', '')::UUID;
  v_finance := NULLIF(v_people -> 1 ->> 'id', '')::UUID;
  IF v_preparer IS NULL OR v_finance IS NULL THEN
    RAISE NOTICE 'v1738: the sample project needs two people for the two sign-offs - nothing to do';
    RETURN;
  END IF;

  -- Set-up: opening spend = what the Grants register shows as spent per budget line before reporting moved here.
  INSERT INTO public.donor_grant_setups (id, project_id, account_id, grant_record_id, template_id, grant_currency, spending_currency,
                                         finance_approver, grant_manager, start_date, end_date, first_period_start,
                                         opening_spend, created_by, updated_by)
  VALUES (v_setup, v_project, v_account, v_grant, v_tpl, 'USD', 'USD', v_finance, v_preparer, DATE '2025-04-01', DATE '2028-03-31',
          DATE '2026-04-01',
          COALESCE((SELECT jsonb_object_agg(lower(b.line), COALESCE(b.spent, 0))
                      FROM public.dr_budget_lines(v_g -> 'field_values' ->> 'budget_lines') b), '{}'::jsonb),
          v_preparer, v_preparer);

  -- Indicators (opening value = the Results Framework's current value), as donor_setup_save does.
  INSERT INTO public.donor_grant_indicators (setup_id, indicator_record_id, rollup, sort_order)
  VALUES (v_setup, '00000000-0000-4000-c20e-000000000002', 'sum',    10),   -- People with safe water all year
         (v_setup, '00000000-0000-4000-c20e-000000000006', 'sum',    20),   -- Water points completed
         (v_setup, '00000000-0000-4000-c20e-000000000005', 'latest', 30),   -- Water points functional after 12 months
         (v_setup, '00000000-0000-4000-c20e-000000000008', 'latest', 40)    -- Savings groups active
  ON CONFLICT (setup_id, indicator_record_id) DO NOTHING;
  UPDATE public.donor_grant_setups s
     SET opening_values = COALESCE((SELECT jsonb_object_agg(gi.indicator_record_id::TEXT,
                                                          COALESCE(public.dr_num(public.dr_record('public', gi.indicator_record_id) -> 'field_values' ->> 'current_value'), 0))
                                      FROM public.donor_grant_indicators gi WHERE gi.setup_id = v_setup), '{}'::jsonb)
   WHERE s.id = v_setup;

  PERFORM public.dr_generate_periods(v_setup);
  v_period := (SELECT p.id FROM public.donor_report_periods p WHERE p.setup_id = v_setup AND p.period_number = 1);

  -- Period 1 report, as donor_report_start creates it, then filled in and submitted.
  INSERT INTO public.donor_reports (id, report_reference, setup_id, period_id, project_id, version, status, submission, rate, rate_source,
                                    beneficiaries_women, beneficiaries_men, beneficiaries_girls, beneficiaries_boys, beneficiaries_disability,
                                    narratives, sections, submitted_by, submitted_at, created_by, updated_by)
  VALUES (v_report, '', v_setup, v_period, v_project, 1, 'submitted', 1, 1, 'same',
          5200, 4800, 7100, 6900, 610,
          jsonb_build_object(
            'summary', 'In the first half of the 2026-27 year the programme completed 18 water points and brought safe water all year to a further 24,000 people. Spending is in line with the time elapsed on every budget line.',
            'progress', 'Drilling in the two northern districts finished a month early because the dry season started late. Spare-parts supply to the new water points is the main challenge: two of the eight planned shops are open.',
            'lessons', 'Water committees with at least half women members reported repairs faster. The programme now asks for this from the start of each new committee.',
            'next_period', 'Complete a further 20 water points, open two more spare-parts shops and start the mid-term review with the donor''s evaluation adviser.'),
          COALESCE((SELECT jsonb_agg(jsonb_build_object('key', ts.section_key, 'kind', ts.kind, 'label', ts.label) ORDER BY ts.sort_order, ts.section_key)
                      FROM public.donor_report_template_sections ts WHERE ts.template_id = v_tpl AND ts.enabled), '[]'::jsonb),
          v_preparer, TIMESTAMPTZ '2026-10-20 09:00:00+00', v_preparer, v_preparer);

  INSERT INTO public.donor_report_indicator_values (report_id, indicator_record_id, name, code, unit, baseline, target, rollup, period_value, comment, sort_order)
  SELECT v_report, gi.indicator_record_id, COALESCE(r.title, 'Indicator'), r.field_values ->> 'indicator_code', r.field_values ->> 'unit',
         public.dr_num(r.field_values ->> 'baseline_value'), public.dr_num(r.field_values ->> 'target_value'), gi.rollup,
         CASE gi.indicator_record_id
           WHEN '00000000-0000-4000-c20e-000000000002' THEN 24000
           WHEN '00000000-0000-4000-c20e-000000000006' THEN 18
           WHEN '00000000-0000-4000-c20e-000000000005' THEN 86
           WHEN '00000000-0000-4000-c20e-000000000008' THEN 690 END,
         CASE gi.indicator_record_id
           WHEN '00000000-0000-4000-c20e-000000000005' THEN 'Checked at the end of September on a sample of 60 water points.' END,
         gi.sort_order
    FROM public.donor_grant_indicators gi
    JOIN public.dr_records('public', v_project, 'ngo_results_framework') r ON r.id = gi.indicator_record_id
   WHERE gi.setup_id = v_setup;

  INSERT INTO public.donor_report_spend_lines (report_id, line_name, budget, period_spend, sort_order)
  SELECT DISTINCT ON (lower(b.line)) v_report, left(b.line, 200), b.budget,
         CASE lower(b.line) WHEN 'water infrastructure' THEN 820000 WHEN 'livelihoods' THEN 260000
                            WHEN 'staff' THEN 240000 WHEN 'monitoring and evaluation' THEN 60000 ELSE 0 END,
         b.ord
    FROM public.dr_budget_lines(v_g -> 'field_values' ->> 'budget_lines') b
   ORDER BY lower(b.line), b.ord;

  INSERT INTO public.donor_report_approvals (report_id, submission, kind, decision, justification, decided_by, decided_at)
  VALUES (v_report, 1, 'results', 'approved', 'Indicator figures match the field monitoring reports for the period.', v_preparer, TIMESTAMPTZ '2026-10-22 10:00:00+00'),
         (v_report, 1, 'finance', 'approved', 'Spending matches the finance system for April to September 2026.', v_finance, TIMESTAMPTZ '2026-10-23 14:00:00+00');

  v_res := public.dr_apply(v_report);
  RAISE NOTICE 'v1738: sample set-up % with % periods; period 1 report approved (unmatched lines: %)',
    v_setup, (SELECT count(*) FROM public.donor_report_periods p WHERE p.setup_id = v_setup), v_res -> 'unmatched_lines';
END $do$;

DO $$ BEGIN RAISE NOTICE 'v1738_donor_reporting_seed.sql completed'; END $$;
