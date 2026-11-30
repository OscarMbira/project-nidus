# Tenant isolation in row-level security (v1362)

**For:** developers adding or changing tables, security rules (RLS policies) or views in the Platform, Simulator or
Planner database (`public` / `sim` schemas). Rule: `CLAUDE.md` rule 81.

## Why this exists

Project Nidus keeps every organisation's data in shared tables. Row-level security (RLS) rules decide which rows each
signed-in person can read and change. In November 2026 the production-readiness gate (v1360) found that a person who
had just signed up could read other organisations' risks, issues, mandates, stakeholders, invitations, integrations
(with their stored credentials) and more. The causes, all fixed by v1362:

| Cause | Example | Fix |
|---|---|---|
| Role checked "anywhere" | `is_pmo_admin_user()` — true for an admin of any organisation; everyone who signs up is the PMO admin of their own workspace | Organisation-scoped set helpers |
| Rule never asks who reads | `USING (is_deleted = false)` | Scope by project / organisation |
| Inline role lookup | `EXISTS (… user_roles … role_name = 'pmo_admin')` | Scoped helpers |
| View with its owner's rights | `CREATE VIEW` without `security_invoker` | `WITH (security_invoker = true)` |
| RLS switched off | 157 tables, no rules | Rules + `ENABLE ROW LEVEL SECURITY` |
| One extra open rule | a correct rule next to an older open one — Postgres allows a row if **any** permissive rule does | Check every rule on the table |

## How to write a rule

Use the set helpers, written as `column IN (SELECT helper())`. Postgres runs the helper once per query and hashes the
result, so lists across many projects stay fast. (Calling a SECURITY DEFINER function per row made risks lists take
4–6 s before v1633.)

| Helper | Returns |
|---|---|
| `public.auth_user_accessible_project_ids()` | projects the reader can access (named PM, member, project role, or PMO admin of the project's organisation) |
| `public.auth_user_account_ids()` | organisations the reader belongs to (owner, accepted invitation, project role / membership) |
| `public.auth_user_pmo_admin_project_ids()` / `public.auth_user_pmo_admin_account_ids()` | the same, for PMO / org admins only — for admin-only actions |
| `public.auth_user_colleague_ids()` | people (public.users ids) in the reader's organisations |
| `sim.auth_user_visible_practice_project_ids()` | practice projects the reader can see |
| `sim.auth_pmo_admin_practice_project_ids()` | practice projects of a PMO admin's organisation |

Typical rules:

```sql
-- a project record
CREATE POLICY widgets_read ON public.widgets FOR SELECT TO authenticated
  USING (is_deleted = false AND project_id IN (SELECT public.auth_user_accessible_project_ids()));

-- a child record: through its parent
CREATE POLICY widget_notes_read ON public.widget_notes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.widgets x
                 WHERE x.id = widget_notes.widget_id
                   AND x.project_id IN (SELECT public.auth_user_accessible_project_ids())));

-- an organisation setting with shared system rows (no organisation)
CREATE POLICY categories_read ON public.categories FOR SELECT TO authenticated
  USING (account_id IS NULL OR account_id IN (SELECT public.auth_user_account_ids()));
CREATE POLICY categories_write ON public.categories FOR ALL TO authenticated
  USING (account_id IN (SELECT public.auth_user_pmo_admin_account_ids()))
  WITH CHECK (account_id IN (SELECT public.auth_user_pmo_admin_account_ids()));

-- a genuine shared lookup
-- tenant-rls: allow shared list of countries, changed only by the Admin app
CREATE POLICY countries_read ON public.countries FOR SELECT TO authenticated USING (true);
```

Every new table: `ALTER TABLE … ENABLE ROW LEVEL SECURITY;` in the same file. A table only the server uses: no
grants to `anon` / `authenticated`. Every new view: `CREATE VIEW … WITH (security_invoker = true) AS …`.

## How it is checked

- `node scripts/check-tenant-rls.mjs` (CI workflow `tenant-rls.yml`) — fails on new SQL files from v1654 on with an
  unscoped role check, a rule that never asks who the reader is, a table without RLS, or a view without
  `security_invoker`.
- `node e2e/tools/tenant-probe.mjs [tables…]` — signs in as a user of another organisation (the e2e learner) and
  counts the rows it can read in each table (must be 0), next to the test organisation's own people. Exit code 1 on a
  leak. Run it after any SQL that touches rules.

## Undoing a change

Every v1362 stage saved the rules it changed in `public.rls_policy_backups`; `SELECT public.rls_policy_restore('<stage>');`
(owner, SQL editor) puts that stage's rules back. A table switched on in v1652 is switched back with
`ALTER TABLE … DISABLE ROW LEVEL SECURITY;`.
