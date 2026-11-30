import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkSql, statements, sqlVersion, FIRST_CHECKED_VERSION } from '../check-tenant-rls.mjs'

test('version parsing and first checked version', () => {
  assert.equal(sqlVersion('v1654_new_feature.sql'), 1654)
  assert.equal(sqlVersion('notes.sql'), null)
  assert.ok(FIRST_CHECKED_VERSION >= 1654)
})

test('statements split outside $$ bodies and quotes', () => {
  const s = statements("SELECT 'a;b'; DO $$ BEGIN PERFORM 1; END $$; SELECT 2")
  assert.equal(s.length, 3)
})

test('unscoped admin checks in a rule fail', () => {
  const p = checkSql('ALTER TABLE public.t ENABLE ROW LEVEL SECURITY; CREATE POLICY p ON public.t FOR SELECT USING (public.is_pmo_admin_user());')
  assert.equal(p.length, 1)
  assert.match(p[0], /unscoped/)
  assert.equal(checkSql('CREATE POLICY p ON public.t USING (user_has_pm_role(auth.uid()));').length, 1)
})

test('inline "admin anywhere" lookup fails unless scoped', () => {
  const inline = "CREATE POLICY p ON public.t USING (EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = auth.uid() AND r.role_name = 'pmo_admin'));"
  assert.equal(checkSql(inline).length, 1)
  const scoped = inline.replace('));', ') AND project_id IN (SELECT public.auth_user_accessible_project_ids()));')
  assert.equal(checkSql(scoped).length, 0)
})

test('open rules fail unless marked as a shared lookup', () => {
  assert.equal(checkSql('CREATE POLICY p ON public.t FOR SELECT TO authenticated USING (true);').length, 1)
  assert.equal(checkSql('CREATE POLICY p ON public.t FOR SELECT USING (is_deleted = false);').length, 1)
  assert.equal(checkSql("-- tenant-rls: allow shared list of countries\nCREATE POLICY p ON public.countries FOR SELECT USING (true);").length, 0)
  assert.equal(checkSql('CREATE POLICY p ON public.t FOR SELECT USING (project_id IN (SELECT public.auth_user_accessible_project_ids()));').length, 0)
})

test('an insert rule that only asks "is signed in" fails (v1661)', () => {
  assert.equal(checkSql('CREATE POLICY p ON public.projects FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);').length, 1)
  assert.equal(checkSql('CREATE POLICY p ON public.t FOR SELECT USING (auth.uid() IS NOT NULL);').length, 1)
  assert.equal(checkSql('CREATE POLICY p ON public.t FOR INSERT WITH CHECK (account_id IN (SELECT public.auth_user_account_ids()));').length, 0)
})

test('new tables need row-level security switched on', () => {
  assert.equal(checkSql('CREATE TABLE IF NOT EXISTS public.widgets (id uuid);').length, 1)
  assert.equal(checkSql('CREATE TABLE public.widgets (id uuid); ALTER TABLE public.widgets ENABLE ROW LEVEL SECURITY;').length, 0)
})

test('views need security_invoker', () => {
  assert.equal(checkSql('CREATE OR REPLACE VIEW public.v AS SELECT 1;').length, 1)
  assert.equal(checkSql('CREATE OR REPLACE VIEW public.v WITH (security_invoker = true) AS SELECT 1;').length, 0)
})

test('comments do not count', () => {
  assert.equal(checkSql('-- CREATE POLICY p ON public.t USING (true);\nSELECT 1;').length, 0)
})
