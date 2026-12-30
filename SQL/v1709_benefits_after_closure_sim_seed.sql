-- =============================================================================
-- v1709 — v1368 Benefits after closure — Simulator practice benefits seed (rule 18.2, rule 77)
--   Gives existing practice projects three fictional practice benefits each, so the Simulator
--   Benefits Register, the handover on "Closing a project" and My benefits have something to show.
--   - Only practice projects that have no practice benefits yet (re-running adds nothing).
--   - At most the 25 oldest practice projects.
--   - benefit_code is left blank: the Admin ID rule (Admin SQL v286) assigns it through the trigger.
--     Run Admin v286 first.
--   - Owner and creator are the practice project's learner.
--   - No aftercare rows: the learner hands the benefits over on "Closing a project".
-- Idempotent. Run after v1705.
-- =============================================================================

DO $$
DECLARE
  r RECORD;
  v_count INTEGER := 0;
BEGIN
  FOR r IN
    SELECT pp.id, pp.user_id, COALESCE(pp.start_date, CURRENT_DATE) AS start_date
      FROM sim.practice_projects pp
     WHERE NOT EXISTS (SELECT 1 FROM sim.practice_benefits b WHERE b.practice_project_id = pp.id)
     ORDER BY pp.created_at NULLS LAST, pp.id
     LIMIT 25
  LOOP
    INSERT INTO sim.practice_benefits (
      practice_project_id, benefit_code, benefit_name, benefit_description, benefit_category, benefit_type,
      measurement_unit, baseline_value, target_value, current_value, benefit_status, owner_user_id,
      tracking_frequency, expected_realization_date, user_id, created_by, updated_by)
    VALUES
      (r.id, '', 'Faster invoice processing',
       'Invoices are paid in fewer days once the new approval workflow is live. Measured from the finance system.',
       'operational', 'quantifiable', 'Days', 12, 5, 12, 'planned', r.user_id,
       'monthly', r.start_date + 270, r.user_id, r.user_id, r.user_id),
      (r.id, '', 'Lower office running costs',
       'Monthly running costs fall after the move to the shared office. Measured from the monthly accounts.',
       'financial', 'quantifiable', 'Per month', 40000, 30000, 40000, 'planned', r.user_id,
       'quarterly', r.start_date + 365, r.user_id, r.user_id, r.user_id),
      (r.id, '', 'Higher customer satisfaction',
       'Average customer rating out of 5 rises after the new service desk opens. Measured from the quarterly survey.',
       'customer', 'quantifiable', 'Rating out of 5', 3.6, 4.3, 3.6, 'planned', r.user_id,
       'quarterly', r.start_date + 365, r.user_id, r.user_id, r.user_id);
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'v1709: practice benefits added to % practice project(s)', v_count;
END $$;

SELECT COUNT(*) AS practice_benefits,
       COUNT(*) FILTER (WHERE benefit_code = '') AS without_code
  FROM sim.practice_benefits;

DO $$ BEGIN RAISE NOTICE 'v1709_benefits_after_closure_sim_seed.sql completed'; END $$;
