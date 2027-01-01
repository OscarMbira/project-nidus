-- v1749 — Simulator training teams (v1373): table access for the service role.
-- v1741 locked the training tables from anon / authenticated but, unlike the earlier modules
-- (e.g. v1724), never granted them to service_role. Server-side code and the TB-01 gate
-- (service key: make a test team, seat and certificate; check and clean up) need that access.
-- Learners and owners are unchanged: they still use only the sim.tb_* functions.
-- Safe to run more than once.

DO $do$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'sim.team_subscriptions', 'sim.team_subscription_seats', 'sim.team_payments', 'sim.certificates',
    'sim.certificate_requests', 'sim.training_settings', 'sim.training_instructors', 'sim.training_cohorts',
    'sim.training_cohort_members', 'sim.training_cohort_instructors', 'sim.training_assignments',
    'sim.training_assignment_reminders', 'sim.training_team_notices'
  ] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('GRANT ALL ON %s TO service_role', t);
    END IF;
  END LOOP;
END $do$;

-- Check: every row should show TRUE.
SELECT c.relname AS table_name,
       has_table_privilege('service_role', c.oid, 'INSERT') AS service_role_can_insert
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'sim'
   AND c.relname IN ('team_subscriptions', 'team_subscription_seats', 'team_payments', 'certificates',
                     'certificate_requests', 'training_settings', 'training_instructors', 'training_cohorts',
                     'training_cohort_members', 'training_cohort_instructors', 'training_assignments',
                     'training_assignment_reminders', 'training_team_notices')
 ORDER BY 1;
