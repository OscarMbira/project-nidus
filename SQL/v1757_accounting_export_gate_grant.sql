-- v1757 — Accounting export (v1374): read access to Simulator practice projects for the service role.
-- The AE-01 gate (service key) looks up the learner's practice project before it sets up a practice
-- invoice, and sim.practice_projects refuses the service role (every other table the gate uses allows it).
-- The service key is server-only and already bypasses row-level security, so this changes nothing for
-- learners, organisations or tenant isolation. Read only. Safe to run more than once.

DO $do$
BEGIN
  IF to_regclass('sim.practice_projects') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON sim.practice_projects TO service_role';
  END IF;
END $do$;

-- Check: should show TRUE.
SELECT has_table_privilege('service_role', 'sim.practice_projects', 'SELECT') AS service_role_can_read_practice_projects;
