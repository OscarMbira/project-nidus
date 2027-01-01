-- =============================================================================
-- v1747 — v1373 Simulator for training buyers — demo data (rule 18.2)
--   One demo training team owned by the oldest signed-up user, with one cohort, two invited seats (fictional
--   .example addresses, rule 77) and one scenario assignment due in two weeks. Skipped when there are no users.
--   References are inserted blank so the Admin ID Generation trigger assigns them (rule 16.2).
--   Fixed ids a1373000-…; idempotent (ON CONFLICT DO NOTHING). Run after v1741–v1746.
--   The demo team has no payment: it is active for 30 days from the first run, then follows the normal expiry.
-- =============================================================================

DO $do$
DECLARE
  v_owner UUID := (SELECT u.id FROM auth.users u ORDER BY u.created_at LIMIT 1);
  v_scen  UUID := (SELECT s.id FROM sim.scenarios s WHERE COALESCE(s.is_active, TRUE) ORDER BY s.created_at LIMIT 1);
BEGIN
  IF v_owner IS NULL THEN
    RAISE NOTICE 'v1747: no users yet, demo training team skipped';
    RETURN;
  END IF;

  INSERT INTO sim.team_subscriptions (id, owner_user_id, seat_limit, status, started_at, expires_at, billing_cycle, currency, team_name)
  VALUES ('a1373000-0000-4000-8000-000000000001', v_owner, 10, 'active', NOW(), NOW() + INTERVAL '30 days', 'monthly', 'USD',
          'Example Training Academy')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO sim.training_cohorts (id, team_id, cohort_reference, name, description, start_date, end_date, requires_confirmation, created_by, updated_by)
  VALUES ('a1373000-0000-4000-8000-000000000011', 'a1373000-0000-4000-8000-000000000001', '', 'Spring intake',
          'New project coordinators starting this term.', CURRENT_DATE, CURRENT_DATE + 90, TRUE, v_owner, v_owner),
         ('a1373000-0000-4000-8000-000000000012', 'a1373000-0000-4000-8000-000000000001', '', 'Autumn intake',
          'Team leads refreshing their risk and change skills.', CURRENT_DATE + 120, CURRENT_DATE + 210, FALSE, v_owner, v_owner)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO sim.team_subscription_seats (id, team_subscription_id, invited_email, invited_name, status, invited_by, invited_at,
                                           invitation_token, invitation_expires_at)
  VALUES
    ('a1373000-0000-4000-8000-000000000021', 'a1373000-0000-4000-8000-000000000001', 'trainee.analyst@company.example',
     'Trainee Analyst', 'invited', v_owner, NOW(), replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), NOW() + INTERVAL '14 days'),
    ('a1373000-0000-4000-8000-000000000022', 'a1373000-0000-4000-8000-000000000001', 'project.coordinator@company.example',
     'Project Coordinator', 'invited', v_owner, NOW(), replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), NOW() + INTERVAL '14 days')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO sim.training_cohort_members (cohort_id, seat_id, added_by)
  VALUES ('a1373000-0000-4000-8000-000000000011', 'a1373000-0000-4000-8000-000000000021', v_owner),
         ('a1373000-0000-4000-8000-000000000011', 'a1373000-0000-4000-8000-000000000022', v_owner)
  ON CONFLICT (cohort_id, seat_id) DO NOTHING;

  IF v_scen IS NOT NULL THEN
    INSERT INTO sim.training_assignments (id, cohort_id, assignment_reference, title, instructions, kind, scenario_id, role_id, due_date,
                                          pass_mark, created_by, updated_by)
    VALUES ('a1373000-0000-4000-8000-000000000031', 'a1373000-0000-4000-8000-000000000011', '', 'First practice scenario',
            'Play as Project Manager and log every risk you find.', 'scenario', v_scen, 'project_manager', CURRENT_DATE + 14,
            70, v_owner, v_owner)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END
$do$;

SELECT t.team_name, t.status, t.seat_limit,
       (SELECT COUNT(*) FROM sim.training_cohorts c WHERE c.team_id = t.id) AS cohorts,
       (SELECT COUNT(*) FROM sim.team_subscription_seats s WHERE s.team_subscription_id = t.id) AS seats,
       (SELECT string_agg(NULLIF(c.cohort_reference, ''), ', ') FROM sim.training_cohorts c WHERE c.team_id = t.id) AS cohort_refs
  FROM sim.team_subscriptions t
 WHERE t.id = 'a1373000-0000-4000-8000-000000000001';

DO $$ BEGIN RAISE NOTICE 'v1747_sim_training_seed.sql completed'; END $$;
