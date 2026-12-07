-- ============================================================================
-- v1681: Query plans for the slow sidebar reads at sign-in (v1360 gate, F45 part 6) — DIAGNOSTIC ONLY
-- PostgreSQL 15+ / Supabase
--
-- Why: at a Project Manager's sign-in the sidebar reads the role's menu grants
-- (role_menu_items) in pages of 500. Each page takes 1.5–2.5 s, even the last one, which returns
-- few or no rows, so the time is spent finding the rows, not sending them. The menu item pages
-- (menu_items) take about 1 s each. This script shows where the time goes.
--
-- What it does:
--   * lists the live row-level rules and indexes on both tables, and their sizes;
--   * runs EXPLAIN ANALYZE on the reads exactly as the app sends them, as the e2e Project Manager
--     (e2e.pm@company.example), signed in as the app does (role authenticated + JWT claims), so
--     the row-level rules apply exactly as in the browser;
--   * runs the same grants read again without row-level rules (as the table owner), so the cost of
--     the rules themselves is visible.
--
-- Safe: everything runs inside BEGIN … ROLLBACK. Nothing is created or changed; the helper
-- function lives in pg_temp and disappears with the session. Takes a few seconds on a quiet database.
--
-- How to run: open the Supabase SQL editor, paste the whole file and run it once. The result is
-- one column "plan". Copy all rows (or export them as CSV) and send them back.
-- Run it when no e2e gate is running against the same database: the gate floods the smallest
-- compute size and the SQL editor then cannot connect ("connection timeout").
-- To test another person, change the value in the "Settings" block below.
-- ============================================================================

BEGIN;

-- Runs EXPLAIN on one query, as the signed-in person (role authenticated) unless p_as_owner,
-- and returns its plan lines under a heading. The role switch is undone at the end of each call.
CREATE FUNCTION pg_temp.v1681_plan(p_label TEXT, p_sql TEXT, p_as_owner BOOLEAN DEFAULT FALSE)
RETURNS SETOF TEXT
LANGUAGE plpgsql
AS $fn$
DECLARE
    v_line RECORD;
    v_start TIMESTAMPTZ := clock_timestamp();
BEGIN
    RETURN NEXT '';
    RETURN NEXT '=== ' || p_label;
    IF NOT p_as_owner THEN
        EXECUTE 'SET LOCAL ROLE authenticated';
    END IF;
    FOR v_line IN EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, SETTINGS) ' || p_sql LOOP
        RETURN NEXT v_line."QUERY PLAN";
    END LOOP;
    EXECUTE 'RESET ROLE';
    RETURN NEXT '--- wall time ' || round(EXTRACT(EPOCH FROM clock_timestamp() - v_start) * 1000) || ' ms';
EXCEPTION WHEN OTHERS THEN
    RETURN NEXT '!!! ' || SQLSTATE || ' ' || SQLERRM;
END;
$fn$;

-- Settings: the person to test with.
SELECT set_config('v1681.email', 'e2e.pm@company.example', TRUE);

-- Sign in as that person (the row-level rules read these claims through auth.uid()).
SELECT set_config(
    'request.jwt.claims',
    (SELECT json_build_object('sub', u.id::TEXT, 'role', 'authenticated', 'email', u.email)::TEXT
     FROM auth.users u WHERE lower(u.email) = lower(current_setting('v1681.email'))),
    TRUE);
SELECT set_config('request.jwt.claim.sub', (current_setting('request.jwt.claims')::json ->> 'sub'), TRUE);

-- The person's role ids, written the way the app sends them (role_id=in.(…)).
SELECT set_config('v1681.role_ids', coalesce((
    SELECT string_agg(DISTINCT quote_literal(ur.role_id::TEXT) || '::uuid', ',')
    FROM public.user_roles ur
    JOIN public.users u ON u.id = ur.user_id
    WHERE u.auth_user_id = (current_setting('request.jwt.claims')::json ->> 'sub')::uuid
      AND ur.is_active = TRUE AND COALESCE(ur.is_deleted, FALSE) = FALSE), 'NULL::uuid'), TRUE);

-- Stops after 45 s so the SQL editor (about a minute) always gets an answer back; a step that
-- runs out of time shows "!!! 57014" in its place instead of losing the whole result.
SET LOCAL statement_timeout = '45s';

SELECT plan
FROM (
    SELECT 0 AS step, 0 AS n, 'Signed in as ' || coalesce(current_setting('request.jwt.claims')::json ->> 'email', '(person not found — check v1681.email)')
                                || ', auth.uid() = ' || coalesce(auth.uid()::TEXT, 'NULL')
                                || ', roles = ' || current_setting('v1681.role_ids') AS plan

    UNION ALL
    -- 1. Live row-level rules on both tables (the SQL files may not show everything).
    SELECT 1, row_number() OVER (ORDER BY p.tablename, p.cmd, p.policyname),
           '=== 1 rule ' || p.tablename || ' | ' || p.policyname || ' | ' || p.cmd || ' | ' || array_to_string(p.roles, ',')
           || ' | USING: ' || coalesce(p.qual, '-')
    FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.tablename IN ('role_menu_items', 'menu_items')

    UNION ALL
    -- 2. Indexes on both tables.
    SELECT 2, row_number() OVER (ORDER BY i.tablename, i.indexname), '=== 2 index ' || i.tablename || ' | ' || i.indexdef
    FROM pg_indexes i
    WHERE i.schemaname = 'public' AND i.tablename IN ('role_menu_items', 'menu_items')

    UNION ALL
    -- 3. Sizes, and how many grants the person's roles have.
    SELECT 3, 1, '=== 3 sizes (estimated rows): ' || string_agg(c.relname || ' ' || c.reltuples::BIGINT, ', ' ORDER BY c.relname)
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'public' AND c.relname IN ('role_menu_items', 'menu_items')

    UNION ALL
    SELECT 4, n, p FROM pg_temp.v1681_plan('4 count of the person''s visible grants (no row-level rules)', format($q$
        SELECT count(*) FROM public.role_menu_items
        WHERE role_id IN (%s) AND can_view = TRUE AND is_active = TRUE AND is_deleted = FALSE $q$,
        current_setting('v1681.role_ids')), TRUE) WITH ORDINALITY AS t(p, n)

    UNION ALL
    -- 5. The grants read exactly as the app sends it (first page; later pages cost the same).
    SELECT 5, n, p FROM pg_temp.v1681_plan('5 grants page 1 (as the app asks)', format($q$
        SELECT menu_item_id, can_use FROM public.role_menu_items
        WHERE role_id IN (%s) AND can_view = TRUE AND is_active = TRUE AND is_deleted = FALSE
        ORDER BY id ASC OFFSET 0 LIMIT 500 $q$, current_setting('v1681.role_ids'))) WITH ORDINALITY AS t(p, n)

    UNION ALL
    -- 7. The same first page without row-level rules: the difference is the rules' cost.
    SELECT 7, n, p FROM pg_temp.v1681_plan('7 grants page 1 WITHOUT row-level rules (table owner)', format($q$
        SELECT menu_item_id, can_use FROM public.role_menu_items
        WHERE role_id IN (%s) AND can_view = TRUE AND is_active = TRUE AND is_deleted = FALSE
        ORDER BY id ASC OFFSET 0 LIMIT 500 $q$, current_setting('v1681.role_ids')), TRUE) WITH ORDINALITY AS t(p, n)

    UNION ALL
    -- 8. The management helper one of the rules calls, on its own.
    SELECT 8, n, p FROM pg_temp.v1681_plan('8 rule helper: is_role_menu_management_user()', $q$
        SELECT public.is_role_menu_management_user() $q$) WITH ORDINALITY AS t(p, n)

    UNION ALL
    -- 9. One menu item page exactly as the app sends it.
    SELECT 9, n, p FROM pg_temp.v1681_plan('9 menu items page 1 (as the app asks)', $q$
        SELECT id, menu_code, menu_label, menu_description, parent_menu_id, menu_level, sort_order, route_path,
               external_url, menu_icon, menu_color, badge_text, badge_color, is_visible, is_active, methodology
        FROM public.menu_items
        WHERE is_active = TRUE AND is_visible = TRUE
        ORDER BY id ASC OFFSET 0 LIMIT 500 $q$) WITH ORDINALITY AS t(p, n)
) all_plans
ORDER BY step, n;

ROLLBACK;
