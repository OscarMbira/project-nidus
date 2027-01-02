-- =============================================================================
-- v1766 — v1375 Tracker sync (T8) — retire the v45 Jira tables
--   v45 created jira_connections, jira_field_mappings, jira_item_mappings, jira_sync_logs and jira_webhooks for an
--   integration that was never built (no page or service reads them). Tracker sync (v1760–v1765) replaces them.
--   Guarded: the tables are dropped only when ALL of them are empty. If any holds rows, nothing is dropped and a
--   notice names the table, so the owner can decide.
--   Also removes their database_tables rows and the v1596 retention target for jira_sync_logs.
--   Idempotent (re-running after the drop only reports). Run after v1765.
-- =============================================================================

DO $do$
DECLARE
  v_tables TEXT[] := ARRAY['jira_webhooks', 'jira_sync_logs', 'jira_item_mappings', 'jira_field_mappings', 'jira_connections'];
  v_table  TEXT;
  v_rows   BIGINT;
  v_found  INTEGER := 0;
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      v_found := v_found + 1;
      EXECUTE format('SELECT count(*) FROM public.%I', v_table) INTO v_rows;
      IF v_rows > 0 THEN
        RAISE NOTICE 'KEEP v1766 — public.% holds % row(s); no v45 Jira table was dropped', v_table, v_rows;
        RETURN;
      END IF;
    END IF;
  END LOOP;

  IF v_found = 0 THEN
    RAISE NOTICE 'v1766 — the v45 Jira tables are already gone';
  ELSE
    -- Children first (they reference jira_connections).
    FOREACH v_table IN ARRAY v_tables LOOP
      EXECUTE format('DROP TABLE IF EXISTS public.%I', v_table);
    END LOOP;
    RAISE NOTICE 'v1766 — dropped % empty v45 Jira table(s)', v_found;
  END IF;

  DELETE FROM public.database_tables WHERE table_name = ANY (v_tables);
  IF to_regclass('public.retention_targets') IS NOT NULL THEN
    DELETE FROM public.retention_targets WHERE table_schema = 'public' AND table_name = 'jira_sync_logs';
  END IF;
END $do$;

SELECT count(*) AS v45_jira_tables_left
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r'
   AND c.relname IN ('jira_connections', 'jira_field_mappings', 'jira_item_mappings', 'jira_sync_logs', 'jira_webhooks');

DO $$ BEGIN RAISE NOTICE 'v1766_drop_v45_jira_tables.sql completed'; END $$;
