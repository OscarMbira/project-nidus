-- v1759 — Simulator: practice project (and run / certificate / scenario) codes no longer repeat.
-- Found by the v1374 AE-01 gate after v1758: a learner's new practice project failed with
-- "duplicate key value violates unique constraint uq_sim_practice_projects_practice_code".
--
-- sim.phase12_max_suffix_sim (v528, fixed v550) finds the highest PP- / run / certificate / scenario number
-- for the code triggers. It ran as the signed-in learner, so row-level security hid every other learner's rows:
-- the learner saw no projects, got PP-0001, and collided with an existing project.
-- It now runs as its owner with row security off, so it counts every row. It still accepts only its four
-- fixed tables and returns only a number — no row data reaches the learner. Body unchanged from v550.
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION sim.phase12_max_suffix_sim(p_table text, p_col text, p_prefix text)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = sim, public
SET row_security = off
AS $$
DECLARE
  v_max int;
  v_re text := '^' || p_prefix || '-[0-9]+$';
  v_from int := length(p_prefix) + 2;
BEGIN
  IF p_table NOT IN ('scenarios', 'simulation_runs', 'practice_projects', 'certificates') THEN
    RAISE EXCEPTION 'phase12_max_suffix_sim: unsupported table %', p_table;
  END IF;
  EXECUTE format(
    $q$SELECT COALESCE(MAX(
      CASE WHEN %I ~ $1 THEN SUBSTRING(%I FROM $2)::INT END
    ), 0) FROM sim.%I$q$,
    p_col,
    p_col,
    p_table
  )
  INTO v_max
  USING v_re, v_from;
  RETURN v_max;
END;
$$;

REVOKE ALL ON FUNCTION sim.phase12_max_suffix_sim(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sim.phase12_max_suffix_sim(text, text, text) TO authenticated, service_role;

-- Check: security_definer = true; next_practice_code is one above the highest existing PP- number.
SELECT p.prosecdef AS security_definer,
       'PP-' || LPAD((sim.phase12_max_suffix_sim('practice_projects', 'practice_code', 'PP') + 1)::TEXT, 4, '0') AS next_practice_code
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'sim' AND p.proname = 'phase12_max_suffix_sim';
