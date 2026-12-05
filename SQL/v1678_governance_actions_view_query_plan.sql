-- ============================================================================
-- v1678: Query plans for the slow PM dashboard queries (v1360 gate, F45) — DIAGNOSTIC ONLY
-- PostgreSQL 15+ / Supabase
--
-- Why: public.unified_governance_actions_v (PM dashboard "Upcoming Actions") takes 5–13 s at
-- sign-in and hits the 8 s statement timeout (57014, HTTP 500) under load. The lessons_learned
-- count on the same dashboard also timed out once. This script shows where the time goes.
--
-- What it does: runs EXPLAIN ANALYZE on each query as the e2e Project Manager
-- (e2e.pm@company.example), signed in as the app does (role authenticated + JWT claims), so the
-- row-level security rules are applied exactly as in the browser.
--
-- Safe: everything runs inside BEGIN … ROLLBACK. Nothing is created or changed; the helper
-- function lives in pg_temp and disappears with the session.
-- It takes up to about a minute (each query really runs).
--
-- How to run: open the Supabase SQL editor, paste the whole file and run it once. The result is
-- one column "plan" (about 100–300 lines). Copy all rows and send them back.
-- To test another person or project, change the two values in the "Settings" block below.
-- ============================================================================

BEGIN;

-- Runs EXPLAIN on one query as the signed-in person (role authenticated) and returns its plan
-- lines under a heading. The role switch is undone at the end of each call (and on error).
CREATE FUNCTION pg_temp.v1678_plan(p_label TEXT, p_sql TEXT)
RETURNS SETOF TEXT
LANGUAGE plpgsql
AS $fn$
DECLARE
    v_line RECORD;
    v_start TIMESTAMPTZ := clock_timestamp();
BEGIN
    RETURN NEXT '';
    RETURN NEXT '=== ' || p_label;
    EXECUTE 'SET LOCAL ROLE authenticated';
    FOR v_line IN EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, SETTINGS) ' || p_sql LOOP
        RETURN NEXT v_line."QUERY PLAN";
    END LOOP;
    EXECUTE 'RESET ROLE';
    RETURN NEXT '--- wall time ' || round(EXTRACT(EPOCH FROM clock_timestamp() - v_start) * 1000) || ' ms';
EXCEPTION WHEN OTHERS THEN
    RETURN NEXT '!!! ' || SQLSTATE || ' ' || SQLERRM;
END;
$fn$;

-- Settings: the person and the project to test with.
SELECT set_config('v1678.email', 'e2e.pm@company.example', TRUE);
SELECT set_config('v1678.project_id', '6a758aab-af7e-4cd6-b65f-e81872a0bbb7', TRUE);  -- e2e baseline project

-- Sign in as that person (the row-level rules read these claims through auth.uid()).
SELECT set_config(
    'request.jwt.claims',
    (SELECT json_build_object('sub', u.id::TEXT, 'role', 'authenticated', 'email', u.email)::TEXT
     FROM auth.users u WHERE lower(u.email) = lower(current_setting('v1678.email'))),
    TRUE);
SELECT set_config('request.jwt.claim.sub', (current_setting('request.jwt.claims')::json ->> 'sub'), TRUE);

-- Allow longer than the API's 8 s so the slow plans finish and show their real cost.
SET LOCAL statement_timeout = '120s';

SELECT plan
FROM (
    SELECT 0 AS step, 0 AS n, 'Signed in as ' || coalesce(current_setting('request.jwt.claims')::json ->> 'email', '(person not found — check v1678.email)')
                                || ', auth.uid() = ' || coalesce(auth.uid()::TEXT, 'NULL') AS plan

    UNION ALL
    -- 1. The dashboard query exactly as the app sends it.
    SELECT 1, n, p FROM pg_temp.v1678_plan('1 Upcoming Actions (view, as the dashboard asks)', format($q$
        SELECT * FROM public.unified_governance_actions_v
        WHERE status = 'pending' AND project_id = %L::uuid
        ORDER BY due_date ASC NULLS LAST, created_at DESC
        LIMIT 5 $q$, current_setting('v1678.project_id'))) WITH ORDINALITY AS t(p, n)

    UNION ALL
    -- 2–4. Each part of the view on its own, with the same filters written against the base tables.
    SELECT 2, n, p FROM pg_temp.v1678_plan('2 view part: quality actions', format($q$
        SELECT qaa.id FROM public.quality_activity_actions qaa
        LEFT JOIN public.quality_reviews qr ON qaa.activity_type = 'review' AND qr.id = qaa.activity_id
        LEFT JOIN public.quality_inspections qi ON qaa.activity_type = 'inspection' AND qi.id = qaa.activity_id
        WHERE COALESCE(qaa.is_deleted, FALSE) = FALSE
          AND qaa.status IN ('open', 'in_progress')
          AND COALESCE(qr.project_id, qi.project_id) = %L::uuid $q$, current_setting('v1678.project_id'))) WITH ORDINALITY AS t(p, n)

    UNION ALL
    SELECT 3, n, p FROM pg_temp.v1678_plan('3 view part: issue actions', format($q$
        SELECT ia.id FROM public.issue_actions ia
        JOIN public.issues i ON i.id = ia.issue_id
        WHERE COALESCE(i.is_deleted, FALSE) = FALSE
          AND ia.status IN ('planned', 'in_progress', 'blocked')
          AND i.project_id = %L::uuid $q$, current_setting('v1678.project_id'))) WITH ORDINALITY AS t(p, n)

    UNION ALL
    SELECT 4, n, p FROM pg_temp.v1678_plan('4 view part: lesson actions', format($q$
        SELECT la.id FROM public.lesson_actions la
        JOIN public.lessons l ON l.id = la.lesson_id
        JOIN public.lessons_logs ll ON ll.id = l.lessons_log_id
        WHERE COALESCE(la.is_deleted, FALSE) = FALSE
          AND la.status IN ('pending', 'in_progress')
          AND ll.project_id = %L::uuid $q$, current_setting('v1678.project_id'))) WITH ORDINALITY AS t(p, n)

    UNION ALL
    -- 5. The Lessons Logged count on the same dashboard.
    SELECT 5, n, p FROM pg_temp.v1678_plan('5 Lessons Logged count', format($q$
        SELECT count(*) FROM public.lessons_learned
        WHERE project_id = %L::uuid AND is_deleted = FALSE $q$, current_setting('v1678.project_id'))) WITH ORDINALITY AS t(p, n)

    UNION ALL
    -- 6. The access helper every row-level rule above calls (v1633), on its own.
    SELECT 6, n, p FROM pg_temp.v1678_plan('6 access helper: auth_user_accessible_project_ids()', $q$
        SELECT count(*) FROM public.auth_user_accessible_project_ids() $q$) WITH ORDINALITY AS t(p, n)

    UNION ALL
    -- 7. Row counts behind the view (sizes help read the plans).
    SELECT 7, 1, '=== 7 table sizes (estimated rows): ' || string_agg(c.relname || ' ' || c.reltuples::BIGINT, ', ' ORDER BY c.relname)
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'public'
      AND c.relname IN ('quality_activity_actions', 'quality_reviews', 'quality_inspections', 'issue_actions',
                        'issues', 'lesson_actions', 'lessons', 'lessons_logs', 'lessons_learned')
) all_plans
ORDER BY step, n;

ROLLBACK;
