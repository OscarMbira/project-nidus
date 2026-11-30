-- =====================================================================================
-- v1652 — Tenant isolation: RLS-off tables — APPLY (v1362 plan)
-- =====================================================================================
-- Run after v1650 / v1651, ON ITS OWN (one statement — it commits after every table).
--
-- For every staged table (stage 'rls-off' in public.rls_rewrite_preview), in its own short transaction:
--   rule tables:      CREATE POLICY tenant_read_v1362  FOR SELECT TO authenticated USING (read rule)
--                     CREATE POLICY tenant_write_v1362 FOR ALL    TO authenticated USING / WITH CHECK (change rule)
--                     Planner wall as v1251 (allow-listed → write guards; otherwise planner_wall)
--                     ENABLE ROW LEVEL SECURITY
--   no client access: REVOKE ALL FROM anon, authenticated; ENABLE ROW LEVEL SECURITY
--   manual:           left as it is (security stays off) — reported
-- Each created rule is recorded (stage 'v1652') so SELECT public.rls_policy_restore('v1652'); drops them.
-- To switch one table back:  ALTER TABLE <table> DISABLE ROW LEVEL SECURITY;  (and re-GRANT for the
-- no-client-access tables). Each table waits at most 5 s for its lock; a refused table is marked 'failed: …'
-- and can be retried by running this file again.
-- Result: SELECT action, count(*) FROM public.rls_rewrite_preview WHERE stage = 'rls-off' GROUP BY 1;
-- =====================================================================================

DO $$
DECLARE
  v_row   RECORD;
  v_t     TEXT;
  v_allow BOOLEAN;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '30s', false);

  FOR v_row IN
    SELECT id, schemaname, tablename, action, new_using, new_check
    FROM public.rls_rewrite_preview
    WHERE stage = 'rls-off'
      AND (action LIKE 'rule:%' OR action = 'no client access' OR action LIKE 'failed:%')
    ORDER BY schemaname, tablename
  LOOP
    v_t := format('%I.%I', v_row.schemaname, v_row.tablename);
    BEGIN
      IF v_row.action = 'no client access' OR (v_row.action LIKE 'failed:%' AND v_row.new_check IS NULL) THEN
        EXECUTE format('REVOKE ALL ON %s FROM anon, authenticated', v_t);
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', v_t);
        UPDATE public.rls_rewrite_preview SET action = 'applied: no client access' WHERE id = v_row.id;
      ELSE
        EXECUTE format('DROP POLICY IF EXISTS tenant_read_v1362 ON %s', v_t);
        EXECUTE format('DROP POLICY IF EXISTS tenant_write_v1362 ON %s', v_t);
        EXECUTE format('CREATE POLICY tenant_read_v1362 ON %s FOR SELECT TO authenticated USING (%s)', v_t, v_row.new_using);
        EXECUTE format('CREATE POLICY tenant_write_v1362 ON %s FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', v_t, v_row.new_check, v_row.new_check);
        INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, new_using, new_check)
        VALUES ('v1652', 'create', v_row.schemaname, v_row.tablename, 'tenant_read_v1362', 'SELECT', v_row.new_using, NULL),
               ('v1652', 'create', v_row.schemaname, v_row.tablename, 'tenant_write_v1362', 'ALL', v_row.new_check, v_row.new_check);

        -- Planner wall (v1251 rule) for public tables
        IF v_row.schemaname = 'public' THEN
          SELECT EXISTS (SELECT 1 FROM public.planner_table_allowlist a WHERE a.table_name = v_row.tablename) INTO v_allow;
          EXECUTE format('DROP POLICY IF EXISTS planner_wall ON %s', v_t);
          EXECUTE format('DROP POLICY IF EXISTS planner_write_wall_ins ON %s', v_t);
          EXECUTE format('DROP POLICY IF EXISTS planner_write_wall_upd ON %s', v_t);
          EXECUTE format('DROP POLICY IF EXISTS planner_write_wall_del ON %s', v_t);
          IF v_allow THEN
            EXECUTE format('CREATE POLICY planner_write_wall_ins ON %s AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.planner_session_can_write()))', v_t);
            EXECUTE format('CREATE POLICY planner_write_wall_upd ON %s AS RESTRICTIVE FOR UPDATE TO authenticated USING ((SELECT public.planner_session_can_write())) WITH CHECK ((SELECT public.planner_session_can_write()))', v_t);
            EXECUTE format('CREATE POLICY planner_write_wall_del ON %s AS RESTRICTIVE FOR DELETE TO authenticated USING ((SELECT public.planner_session_can_write()))', v_t);
          ELSE
            EXECUTE format('CREATE POLICY planner_wall ON %s AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.planner_session_is_planner())) WITH CHECK (NOT (SELECT public.planner_session_is_planner()))', v_t);
          END IF;
        END IF;

        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', v_t);
        UPDATE public.rls_rewrite_preview SET action = 'applied: ' || regexp_replace(v_row.action, '^failed:.*$', 'rule (retry)') WHERE id = v_row.id;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.rls_rewrite_preview SET action = 'failed: ' || left(SQLERRM, 200) WHERE id = v_row.id;
    END;
    COMMIT;  -- one table at a time
  END LOOP;
END $$;
