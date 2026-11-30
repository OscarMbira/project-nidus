-- =====================================================================================
-- v1654 — Tenant isolation, stage 4a: organisation columns for shared lists, integrations, dashboards
--         (v1362 plan, stage 4; owner decisions Q1, Q2)
-- =====================================================================================
-- Problem: these tables have no organisation column, so one organisation's PMO admin edited ONE list that every
-- organisation shares (project statuses / types, assignment roles, expense categories, timesheet categories /
-- overtime types / approve + reject reasons, constraint categories), and integrations (with their stored
-- connection credentials) / analytics dashboards were scoped only through their creator (v1651, interim).
--
-- For each table, in its own short transaction (one table lock at a time):
--   1. account_id UUID → public.accounts (ON DELETE CASCADE) + index;
--   2. existing rows: configuration lists stay SHARED SYSTEM ROWS (account_id NULL — they were global before, so
--      no organisation loses a row; only the Admin app changes them, Q1); integrations / dashboards get their
--      creator's organisation (they are one organisation's data);
--   3. new rows: BEFORE INSERT trigger public.trg_set_account_id_v1362 sets the signed-in user's organisation
--      (last active / owned, else the first they belong to) — the app does not need to send it;
--   4. unique codes become unique PER ORGANISATION (account_id, code) — one organisation's code no longer blocks
--      another's;
--   5. the table's permissive rules are replaced (each saved first, stage 'v1654') by:
--        tenant_read_v1362   SELECT  lists: system rows OR own organisation; integrations / dashboards: own organisation
--        tenant_write_v1362  ALL     lists / integrations: PMO admins of the row's organisation;
--                                    dashboards: anyone in the row's organisation
--      (the Planner wall, restrictive, is kept).
-- Undo the rules: SELECT public.rls_policy_restore('v1654'); (columns / indexes stay — harmless).
-- Run it ON ITS OWN (one statement). Code follow-up: hide Edit / Delete on system rows in the PMO configuration
-- pages (an edit of a system row is now refused).
-- =====================================================================================

DO $$
DECLARE
  v_tab   RECORD;
  v_pol   RECORD;
  v_t     TEXT;
  v_read  TEXT;
  v_write TEXT;
  v_has_deleted BOOLEAN;
  v_has_created_by BOOLEAN;
  v_idx   RECORD;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '60s', false);

  -- Organisation for a new row: the signed-in user's current organisation, else the first they belong to.
  EXECUTE $f$
    CREATE OR REPLACE FUNCTION public.trg_set_account_id_v1362()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $body$
    BEGIN
      IF NEW.account_id IS NULL AND auth.uid() IS NOT NULL THEN
        NEW.account_id := COALESCE(public.auth_user_current_account_id(),
                                   (SELECT x FROM public.auth_user_account_ids() AS x LIMIT 1));
      END IF;
      RETURN NEW;
    END;
    $body$
  $f$;
  EXECUTE 'REVOKE ALL ON FUNCTION public.trg_set_account_id_v1362() FROM PUBLIC';
  COMMIT;

  FOR v_tab IN
    SELECT * FROM (VALUES
      ('public', 'project_statuses', 'status_code', 'list'),
      ('public', 'project_types', 'type_code', 'list'),
      ('public', 'assignment_roles', 'code', 'list'),
      ('public', 'expense_categories', 'category_code', 'list'),
      ('sim', 'expense_categories', 'category_code', 'list'),
      ('public', 'timesheet_work_categories', 'code', 'list'),
      ('public', 'timesheet_overtime_types', 'code', 'list'),
      ('public', 'timesheet_entry_approve_reasons', 'code', 'list'),
      ('public', 'timesheet_entry_reject_reasons', 'code', 'list'),
      ('public', 'constraint_categories', 'code', 'list'),
      ('sim', 'constraint_categories', 'code', 'list'),
      ('public', 'integrations', NULL, 'admin'),
      ('public', 'analytics_dashboards', NULL, 'member')
    ) AS t(schemaname, tablename, code_col, kind)
  LOOP
    v_t := format('%I.%I', v_tab.schemaname, v_tab.tablename);
    BEGIN
      EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', v_t);

      -- 1. column + index
      EXECUTE format('ALTER TABLE %s ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES public.accounts(id) ON DELETE CASCADE', v_t);
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %s (account_id)', 'idx_' || v_tab.tablename || '_account_v1362', v_t);

      SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = v_t::regclass AND attname = 'is_deleted' AND NOT attisdropped),
             EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = v_t::regclass AND attname = 'created_by' AND NOT attisdropped)
        INTO v_has_deleted, v_has_created_by;

      -- 2. existing rows of integrations / dashboards: the creator's organisation (created_by may hold either id kind)
      IF v_tab.kind <> 'list' AND v_has_created_by THEN
        EXECUTE format($q$
          UPDATE %s t SET account_id = COALESCE(
              public.resolve_user_account_id(t.created_by),
              public.resolve_user_account_id((SELECT u.id FROM public.users u WHERE u.auth_user_id = t.created_by)))
          WHERE t.account_id IS NULL AND t.created_by IS NOT NULL
        $q$, v_t);
      END IF;

      -- 3. new rows get the signed-in user's organisation
      EXECUTE format('DROP TRIGGER IF EXISTS trg_set_account_id_v1362 ON %s', v_t);
      EXECUTE format('CREATE TRIGGER trg_set_account_id_v1362 BEFORE INSERT ON %s FOR EACH ROW EXECUTE FUNCTION public.trg_set_account_id_v1362()', v_t);

      -- 4. unique codes per organisation
      IF v_tab.code_col IS NOT NULL THEN
        FOR v_idx IN
          SELECT con.conname AS name, 'constraint' AS kind FROM pg_constraint con
          WHERE con.conrelid = v_t::regclass AND con.contype = 'u'
            AND con.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = v_t::regclass AND attname = v_tab.code_col)]::int2[]
          UNION ALL
          SELECT ic.relname, 'index' FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid
          WHERE i.indrelid = v_t::regclass AND i.indisunique AND NOT i.indisprimary
            AND i.indkey::int2[] = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = v_t::regclass AND attname = v_tab.code_col)]::int2[]
            AND NOT EXISTS (SELECT 1 FROM pg_constraint c2 WHERE c2.conindid = i.indexrelid)
        LOOP
          IF v_idx.kind = 'constraint' THEN
            EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', v_t, v_idx.name);
          ELSE
            EXECUTE format('DROP INDEX %I.%I', v_tab.schemaname, v_idx.name);
          END IF;
        END LOOP;
        EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS %I ON %s (account_id, %I) NULLS NOT DISTINCT%s',
          'uq_' || v_tab.tablename || '_account_code_v1362', v_t, v_tab.code_col,
          CASE WHEN v_has_deleted THEN ' WHERE is_deleted = FALSE' ELSE '' END);
      END IF;

      -- 5. rules
      v_read := CASE WHEN v_tab.kind = 'list'
        THEN format('((%1$s.account_id IS NULL) OR (%1$s.account_id IN (SELECT public.auth_user_account_ids())))', quote_ident(v_tab.tablename))
        ELSE format('(%s.account_id IN (SELECT public.auth_user_account_ids()))', quote_ident(v_tab.tablename)) END;
      v_write := CASE WHEN v_tab.kind = 'member'
        THEN format('(%s.account_id IN (SELECT public.auth_user_account_ids()))', quote_ident(v_tab.tablename))
        ELSE format('(%s.account_id IN (SELECT public.auth_user_pmo_admin_account_ids()))', quote_ident(v_tab.tablename)) END;

      FOR v_pol IN
        SELECT pol.polname FROM pg_policy pol WHERE pol.polrelid = v_t::regclass AND pol.polpermissive
      LOOP
        PERFORM public.rls_backup_policy('v1654', v_tab.schemaname, v_tab.tablename, v_pol.polname, 'drop');
        EXECUTE format('DROP POLICY %I ON %s', v_pol.polname, v_t);
      END LOOP;
      EXECUTE format('CREATE POLICY tenant_read_v1362 ON %s FOR SELECT TO authenticated USING (%s)', v_t, v_read);
      EXECUTE format('CREATE POLICY tenant_write_v1362 ON %s FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', v_t, v_write, v_write);
      INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, new_using, new_check)
      VALUES ('v1654', 'create', v_tab.schemaname, v_tab.tablename, 'tenant_read_v1362', 'SELECT', v_read, NULL),
             ('v1654', 'create', v_tab.schemaname, v_tab.tablename, 'tenant_write_v1362', 'ALL', v_write, v_write);
      EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', v_t);

      RAISE NOTICE 'v1654: % done', v_t;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'v1654: % refused: %', v_t, SQLERRM;
    END;
    COMMIT;
  END LOOP;
END $$;
