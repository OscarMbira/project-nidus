-- =====================================================================================
-- v1657 — Tenant isolation: drop the leftover GLOBAL unique code indexes (v1654 / v1656 follow-up)
-- =====================================================================================
-- v1654 / v1656 made codes / setting keys unique per organisation (account_id, code) and meant to drop the old
-- global unique key. They compared pg_index.indkey (int2vector, 0-based) with a 1-based array; Postgres arrays
-- with different lower bounds are never equal, so standalone unique INDEXES were not found (unique CONSTRAINTS
-- were). Found 2026-11-30: an organisation saving its own PM assignment limit was refused — duplicate key
-- "idx_system_settings_key_unique". The same old indexes still block per-organisation codes on project statuses /
-- types, assignment roles, expense categories and the timesheet lists.
--
-- This drops every single-column unique index on the code / key column of those tables (comparing indkey[0]),
-- keeping the new per-organisation index. Left alone on purpose: timesheet_work_categories (its code is the
-- target of a foreign key from project_work_plans — v1655). One table per short transaction. Run it ON ITS OWN.
-- =====================================================================================

DO $$
DECLARE
  v_tab RECORD;
  v_idx RECORD;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '60s', false);

  FOR v_tab IN
    SELECT * FROM (VALUES
      ('public', 'project_statuses', 'status_code'),
      ('public', 'project_types', 'type_code'),
      ('public', 'assignment_roles', 'code'),
      ('public', 'expense_categories', 'category_code'),
      ('sim', 'expense_categories', 'category_code'),
      ('public', 'timesheet_overtime_types', 'code'),
      ('public', 'timesheet_entry_approve_reasons', 'code'),
      ('public', 'timesheet_entry_reject_reasons', 'code'),
      ('public', 'constraint_categories', 'code'),
      ('sim', 'constraint_categories', 'code'),
      ('public', 'system_settings', 'setting_key')
    ) AS t(schemaname, tablename, code_col)
  LOOP
    BEGIN
      FOR v_idx IN
        SELECT ic.relname AS name, con.conname AS constraint_name
        FROM pg_index i
        JOIN pg_class ic ON ic.oid = i.indexrelid
        LEFT JOIN pg_constraint con ON con.conindid = i.indexrelid AND con.contype = 'u'
        WHERE i.indrelid = format('%I.%I', v_tab.schemaname, v_tab.tablename)::regclass
          AND i.indisunique AND NOT i.indisprimary
          AND i.indnkeyatts = 1
          AND i.indkey[0] = (SELECT attnum FROM pg_attribute
                             WHERE attrelid = format('%I.%I', v_tab.schemaname, v_tab.tablename)::regclass
                               AND attname = v_tab.code_col)
      LOOP
        IF v_idx.constraint_name IS NOT NULL THEN
          EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', v_tab.schemaname, v_tab.tablename, v_idx.constraint_name);
        ELSE
          EXECUTE format('DROP INDEX %I.%I', v_tab.schemaname, v_idx.name);
        END IF;
        RAISE NOTICE 'v1657: %.% — dropped global unique %', v_tab.schemaname, v_tab.tablename, v_idx.name;
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'v1657: %.% refused: %', v_tab.schemaname, v_tab.tablename, SQLERRM;
    END;
    COMMIT;
  END LOOP;
END $$;
