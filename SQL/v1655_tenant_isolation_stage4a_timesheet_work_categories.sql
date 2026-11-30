-- =====================================================================================
-- v1655 — Tenant isolation, stage 4a: timesheet_work_categories (v1362 plan, stage 4; v1654 follow-up)
-- =====================================================================================
-- v1654 did not change public.timesheet_work_categories: its step that makes codes unique per organisation could
-- not drop the global unique key on `code`, because public.project_work_plans.work_category (v1183) references
-- timesheet_work_categories(code) through a foreign key — the whole step for that table rolled back.
--
-- This applies the rest of v1654 to the table — organisation column (existing rows stay shared system rows),
-- trigger for new rows, tenant_read / tenant_write rules (system + own organisation read; PMO admins of the
-- organisation write) — and KEEPS the global unique code. Known limit: two organisations cannot both create a
-- custom work category with the same code (they never see each other's rows). Making codes per organisation
-- needs project_work_plans to reference the category id instead (later change).
-- Undo the rules: SELECT public.rls_policy_restore('v1655'); Run it ON ITS OWN.
-- =====================================================================================

DO $$
DECLARE
  v_pol   RECORD;
  v_read  CONSTANT TEXT := '((timesheet_work_categories.account_id IS NULL) OR (timesheet_work_categories.account_id IN (SELECT public.auth_user_account_ids())))';
  v_write CONSTANT TEXT := '(timesheet_work_categories.account_id IN (SELECT public.auth_user_pmo_admin_account_ids()))';
BEGIN
  PERFORM set_config('lock_timeout', '5s', false);
  PERFORM set_config('statement_timeout', '60s', false);

  LOCK TABLE public.timesheet_work_categories IN ACCESS EXCLUSIVE MODE;

  ALTER TABLE public.timesheet_work_categories ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES public.accounts(id) ON DELETE CASCADE;
  CREATE INDEX IF NOT EXISTS idx_timesheet_work_categories_account_v1362 ON public.timesheet_work_categories (account_id);

  DROP TRIGGER IF EXISTS trg_set_account_id_v1362 ON public.timesheet_work_categories;
  CREATE TRIGGER trg_set_account_id_v1362 BEFORE INSERT ON public.timesheet_work_categories
    FOR EACH ROW EXECUTE FUNCTION public.trg_set_account_id_v1362();

  FOR v_pol IN
    SELECT pol.polname FROM pg_policy pol
    WHERE pol.polrelid = 'public.timesheet_work_categories'::regclass AND pol.polpermissive
  LOOP
    PERFORM public.rls_backup_policy('v1655', 'public', 'timesheet_work_categories', v_pol.polname, 'drop');
    EXECUTE format('DROP POLICY %I ON public.timesheet_work_categories', v_pol.polname);
  END LOOP;

  EXECUTE format('CREATE POLICY tenant_read_v1362 ON public.timesheet_work_categories FOR SELECT TO authenticated USING (%s)', v_read);
  EXECUTE format('CREATE POLICY tenant_write_v1362 ON public.timesheet_work_categories FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', v_write, v_write);
  INSERT INTO public.rls_policy_backups (stage, action, schemaname, tablename, policyname, cmd, new_using, new_check)
  VALUES ('v1655', 'create', 'public', 'timesheet_work_categories', 'tenant_read_v1362', 'SELECT', v_read, NULL),
         ('v1655', 'create', 'public', 'timesheet_work_categories', 'tenant_write_v1362', 'ALL', v_write, v_write);

  ALTER TABLE public.timesheet_work_categories ENABLE ROW LEVEL SECURITY;
END $$;
