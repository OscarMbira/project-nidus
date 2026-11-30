-- =====================================================================================
-- v1656 — Tenant isolation, stage 4b: system_settings — platform defaults vs organisation values
--         (v1362 plan, stage 4; owner decisions Q1, Q2)
-- =====================================================================================
-- Problems (v413):
--   * policy_system_settings_admin_all lets anyone holding 'system_admin' / 'System Admin' / 'super_admin' in ANY
--     organisation change EVERY platform setting;
--   * the PM concurrent-assignment limit ('pm_max_concurrent_assignments') is ONE global row that every
--     organisation's PMO admin reads and updates (is_pmo_admin_user()).
-- Fix:
--   * account_id column (→ public.accounts). Existing rows stay platform defaults (account_id NULL) — only the
--     Admin app (service role) changes them (Q1): the "admin anywhere" rule becomes false;
--   * public settings (is_public) stay readable, platform defaults only;
--   * an organisation keeps its own value as its own row (setting_key + account_id; unique per organisation),
--     readable by its members, created / changed by its PMO admins; a new row gets the signed-in user's
--     organisation from trigger trg_set_account_id_v1362 (v1654);
--   * app (same change): managerAssignmentService reads the organisation's value, else the default, and saves the
--     organisation's own row.
-- Each rule changed is saved first (stage 'v1656'; undo: SELECT public.rls_policy_restore('v1656');).
-- Run it ON ITS OWN (one statement).
-- =====================================================================================

DO $$
DECLARE
  v_limit CONSTANT TEXT := 'pm_max_concurrent_assignments';
  v_idx   RECORD;
  v_sql   TEXT;
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '60s', false);

  LOCK TABLE public.system_settings IN ACCESS EXCLUSIVE MODE;

  ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES public.accounts(id) ON DELETE CASCADE;
  CREATE INDEX IF NOT EXISTS idx_system_settings_account_v1362 ON public.system_settings (account_id);

  DROP TRIGGER IF EXISTS trg_set_account_id_v1362 ON public.system_settings;
  CREATE TRIGGER trg_set_account_id_v1362 BEFORE INSERT ON public.system_settings
    FOR EACH ROW EXECUTE FUNCTION public.trg_set_account_id_v1362();

  -- setting_key unique per organisation (platform defaults: one per key)
  FOR v_idx IN
    SELECT con.conname AS name, 'constraint' AS kind FROM pg_constraint con
    WHERE con.conrelid = 'public.system_settings'::regclass AND con.contype = 'u'
      AND con.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.system_settings'::regclass AND attname = 'setting_key')]::int2[]
    UNION ALL
    SELECT ic.relname, 'index' FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid
    WHERE i.indrelid = 'public.system_settings'::regclass AND i.indisunique AND NOT i.indisprimary
      AND i.indkey::int2[] = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.system_settings'::regclass AND attname = 'setting_key')]::int2[]
      AND NOT EXISTS (SELECT 1 FROM pg_constraint c2 WHERE c2.conindid = i.indexrelid)
  LOOP
    IF v_idx.kind = 'constraint' THEN
      EXECUTE format('ALTER TABLE public.system_settings DROP CONSTRAINT %I', v_idx.name);
    ELSE
      EXECUTE format('DROP INDEX public.%I', v_idx.name);
    END IF;
  END LOOP;
  CREATE UNIQUE INDEX IF NOT EXISTS uq_system_settings_account_key_v1362
    ON public.system_settings (account_id, setting_key) NULLS NOT DISTINCT WHERE is_deleted = FALSE;
  COMMIT;

  -- Rules -----------------------------------------------------------------------------
  -- public settings: platform defaults only
  FOR v_sql IN SELECT unnest(ARRAY['policy_system_settings_public_read', 'policy_system_settings_public_read_anon']) LOOP
    IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.system_settings'::regclass AND polname = v_sql) THEN
      PERFORM public.rls_backup_policy('v1656', 'public', 'system_settings', v_sql, 'alter',
        '((COALESCE(is_deleted, false) = false) AND (COALESCE(is_public, false) = true) AND (account_id IS NULL))', NULL);
      EXECUTE format('ALTER POLICY %I ON public.system_settings USING ((COALESCE(is_deleted, false) = false) AND (COALESCE(is_public, false) = true) AND (account_id IS NULL))', v_sql);
    END IF;
  END LOOP;

  -- the "admin anywhere" rule: platform settings change only through the Admin app (Q1)
  IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.system_settings'::regclass AND polname = 'policy_system_settings_admin_all') THEN
    PERFORM public.rls_backup_policy('v1656', 'public', 'system_settings', 'policy_system_settings_admin_all', 'alter', 'false', 'false');
    ALTER POLICY policy_system_settings_admin_all ON public.system_settings USING (false) WITH CHECK (false);
  END IF;

  -- assignment limit: the default and the reader's organisation's own value
  IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.system_settings'::regclass AND polname = 'policy_system_settings_pmo_select_assignment_limit') THEN
    PERFORM public.rls_backup_policy('v1656', 'public', 'system_settings', 'policy_system_settings_pmo_select_assignment_limit', 'alter',
      format('((setting_key)::text = %L) AND (COALESCE(is_deleted, false) = false) AND ((account_id IS NULL) OR (account_id IN (SELECT public.auth_user_account_ids())))', v_limit), NULL);
    EXECUTE format('ALTER POLICY policy_system_settings_pmo_select_assignment_limit ON public.system_settings USING (((setting_key)::text = %L) AND (COALESCE(is_deleted, false) = false) AND ((account_id IS NULL) OR (account_id IN (SELECT public.auth_user_account_ids()))))', v_limit);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.system_settings'::regclass AND polname = 'policy_system_settings_pmo_update_assignment_limit') THEN
    PERFORM public.rls_backup_policy('v1656', 'public', 'system_settings', 'policy_system_settings_pmo_update_assignment_limit', 'alter',
      format('((setting_key)::text = %L) AND (COALESCE(is_deleted, false) = false) AND (account_id IN (SELECT public.auth_user_pmo_admin_account_ids()))', v_limit),
      format('((setting_key)::text = %L) AND (account_id IN (SELECT public.auth_user_pmo_admin_account_ids()))', v_limit));
    EXECUTE format('ALTER POLICY policy_system_settings_pmo_update_assignment_limit ON public.system_settings USING (((setting_key)::text = %1$L) AND (COALESCE(is_deleted, false) = false) AND (account_id IN (SELECT public.auth_user_pmo_admin_account_ids()))) WITH CHECK (((setting_key)::text = %1$L) AND (account_id IN (SELECT public.auth_user_pmo_admin_account_ids())))', v_limit);
  END IF;
  DROP POLICY IF EXISTS policy_system_settings_pmo_insert_assignment_limit_v1362 ON public.system_settings;
  EXECUTE format('CREATE POLICY policy_system_settings_pmo_insert_assignment_limit_v1362 ON public.system_settings FOR INSERT TO authenticated WITH CHECK (((setting_key)::text = %1$L) AND (account_id IN (SELECT public.auth_user_pmo_admin_account_ids())))', v_limit);
  INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, new_check)
  VALUES ('v1656', 'create', 'public', 'system_settings', 'policy_system_settings_pmo_insert_assignment_limit_v1362', 'INSERT',
          format('((setting_key)::text = %L) AND (account_id IN (SELECT public.auth_user_pmo_admin_account_ids()))', v_limit));
  COMMIT;
END $$;
