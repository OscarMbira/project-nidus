# v1362 — Tenant isolation: RLS remediation (implementation plan)

**PRD:** `projectprd/v1362_tenant_isolation_rls_remediation_PRD.md` (decisions Q1–Q6, 2026-11-30)
**Status:** Approved 2026-11-30 — stages 0 and 1 written (SQL v1629, v1630), owner to run
**Systems:** Platform (`public`), Simulator (`sim`); Planner covered through `public`. Admin out of scope.
**SQL:** versioned files in `SQL/` (next free number at the time each file is written, rule 18.0). The owner runs
every SQL file; nothing is applied from code.

## Working method (every stage)

1. Read-only **preview** of exactly what will change (old → new rule text) — owner runs, exports CSV, I review.
2. **Apply** file: one transaction; `SET LOCAL lock_timeout = '15s'`; lock affected tables first in name order
   (deadlock lesson, v1621); save each changed rule's old text to `public.rls_policy_backups`; `ALTER POLICY` (same
   names) / `CREATE POLICY`; check query at the end.
3. **Verify** right after: cross-organisation probe (outsider = v1360 learner, PMO admin of another organisation;
   insiders = owner, PMO, PM, member), then Platform + Simulator crawls for the insiders.
4. Record the result in this plan's review section and in the v1360 plan.

## Stage 0 — foundations

- [ ] `public.rls_policy_backups` (system table: schema, table, policy, command, old USING / WITH CHECK, stage,
      saved_at; RLS on, no client policies; `database_tables` row, system table) and
      `public.rls_policy_restore(p_stage text)` (SECURITY DEFINER, service role only) that puts a stage's rules back.
- [ ] Helpers (SECURITY DEFINER, STABLE, row_security off, REVOKE PUBLIC, GRANT authenticated):
      `public.auth_user_belongs_to_account(account_id)` (owner / accepted invitation / project role or membership —
      the v1618 definition, extracted),
      `public.auth_user_is_pmo_admin_of_account(account_id)`,
      `sim.auth_is_pmo_admin_of_practice_project(practice_project_id)` (owner's organisation, v1623 rule).
- [ ] Probe script `e2e/tools/tenant-probe.mjs`: for a list of tables, outsider row count must be 0 and an insert /
      update attempt must be refused; insider counts printed for comparison (replaces the scratchpad probes).

## Stage 1 — worst first

- [ ] Remove anonymous read of organisation rows: `stakeholders_anon_select`; anonymous `roles` read limited to
      system roles (no organisation) (Q3).
- [ ] Simulator `FOR ALL … true` rules → own organisation: `pmo_legacy_document_templates`,
      `pmo_legacy_structured_lists`, `record_authorisers`, `record_lifecycle_config`, `record_archive_config`.
- [ ] The 350 mechanical PMO rewrites from the v1627 preview (unscoped check → `_of_project` / `_of_account` /
      `_of_practice_project` helpers).
- [ ] F31: grants on the seven v794 Simulator practice change tables (own-row rules already exist).
- [ ] Preview → apply → probe (risks, issues, issue registers, benefits review plans, mandates must be 0 for the
      outsider) → crawls.

## Stage 2 — open read rules (~60)

- [ ] History / archive tables (risks, issues, tasks, defects, change requests): read via
      `auth_user_can_access_project(project_id)`; no client writes (Q4).
- [ ] Project-linked tables open today (alignment scores, portfolio / programme project links, project objective
      mappings, stakeholder tables, strategic contributions / reports, stage-gate reviews, workstream plans,
      `user_roles` read-all, Simulator practice stakeholder tables, `sim.rfp_documents`): project / practice-project
      access.
- [ ] Catalogue tables with `account_id` (Q1): `account_id IS NULL` → readable by all signed-in, changed only by
      Admin; own rows → own organisation read, PMO admin of that organisation writes.
- [ ] Preview → apply → probe → crawls.

## Stage 3 — role-only governance documents (26 rules, v837)

- [ ] Mandates, briefs, benefits review plans, risk / quality / communication / configuration management strategies:
      keep PM / PMO permission flags, add "on this project or PMO admin of its organisation" (Q4).
- [ ] Remove v162 `policy_project_mandates_auth_select` (open) — covered by the scoped rules.
- [ ] Preview → apply → probe → crawls.

## Stage 4 — tables without an organisation column (111 rules) (Q2)

- [ ] Schema: add `account_id` (FK, index) to the tables in the v1627 "manual review" set that hold an
      organisation's rows (mandates for project-less use, RFP attachments / line items, OKR check-ins, timesheet
      approvals, member training records, skill endorsements, record authorisation / lifecycle tables, template
      copy / notification tables, …); back-fill from parent or creator; BEFORE INSERT default from parent / creator.
- [ ] Code: services that insert into those tables set `account_id` (Platform + Simulator parity, rule 34.1);
      unit tests.
- [ ] Rules rewritten to `account_id`; truly global catalogues (integration catalogue, notification preference
      templates, template categories) follow Q1 (system rows read by all, changed only by Admin).
- [ ] Rules already limited through a parent row (custom field options / screen maps, expense claim items) — keep,
      only swap the inner unscoped PMO check for the account helper.
- [ ] Preview → apply → probe → crawls.

## Stage 5 — keep it fixed (Q5)

- [ ] e2e `tenant-isolation.spec.js` in the v1360 gate (every organisation table: outsider 0 rows, writes refused).
- [ ] `scripts/check-tenant-rls.mjs` + `.github/workflows/tenant-rls.yml`: fail on new SQL with unscoped PMO checks,
      open `USING` on organisation tables, role-only checks, views without `security_invoker`.
- [ ] CLAUDE.md rule (tenant isolation) and `Documentation/Tenant_Isolation_RLS_v1362_Guide.md`.
- [ ] Remaining owner-rights views from v1626 check 2: switch to `security_invoker` or justify.

## Risks

- A helper mistake hides an organisation's own rows → mitigated by the insider crawls right after each stage and the
  one-call restore.
- Lock waits while a stage runs → stage files are short transactions with a lock timeout; run outside busy hours.
- Rules created after the audit → stage 5 CI check; each preview is recomputed from the live database, not the CSV.

## Review

**Stage 0 (written 2026-11-30):** `SQL/v1629_tenant_isolation_stage0_foundations.sql` — `public.rls_policy_backups`,
`public.rls_policy_restore(stage)`, `auth_user_belongs_to_account`, `auth_user_is_pmo_admin_of_account`,
`sim.auth_is_pmo_admin_of_practice_project`. `e2e/tools/tenant-probe.mjs` (outsider vs insider row counts; exit 1 on
a leak). After running v1629 re-run `SQL/v1251_planner_table_wall.sql` (new `public` table, CLAUDE.md rule 6).

**Before stage 1 (probe 2026-11-30, outsider / owner / PMO / PM / member):** risks 1319/1319/1319/0/0, issues
658/658/658/0/0, issue registers 57, issue actions 1, benefits review plans 56 (PM 56 via v837 role rule),
mandates 11 and deliverables 33 (everyone), stakeholders 74 (everyone), project memberships 28 (everyone),
unified approvals 1, unified governance actions 1. The five Simulator `FOR ALL … true` tables are not granted to
signed-in users (403), so not reachable through the API today; stage 1 still limits their rules.

**Stage 1 (written 2026-11-30):** `SQL/v1630_tenant_isolation_stage1_apply.sql`. The preview showed 10 Simulator RFP
rewrites would have produced `sim.public.…` (the Simulator's own `sim.is_pmo_admin_user()`); the apply pattern
swallows a `public.` / `sim.` prefix. Restore: `SELECT public.rls_policy_restore('v1630');`
First run failed (PL/pgSQL variable `t` clashed with a column `t`; nothing applied) — variable renamed.
**v1629, v1251 and v1630 run 2026-11-30.** Probe after: unchanged for risks / issues / issue registers / issue actions /
mandates / stakeholders / memberships — `auth_user_can_access_project` answers false for the leaked projects, so a
different permissive rule grants the read. Read-only listing `SQL/v1631_leaking_tables_policy_listing_query.sql`
to find it. `sim.unified_approvals_v` now readable (F31 grants) and empty for the outsider.
**v1631 result:** a fourth kind of leak the audits missed — older permissive rules with an *inline* "holds pmo_admin /
System Admin anywhere" subquery on `user_roles` (risks, issues, issue registers, issue actions, benefits review plans,
mandate approvals), plus open rules on mandates (`is_deleted = false`), stakeholders and project memberships (any
active membership). **Stage 1b written:** `SQL/v1632_tenant_isolation_stage1b_leaking_tables.sql` (backup + fix per
rule; mandates with no project scoped to the creator's organisation until stage 4; final query lists every other rule
with the inline role check). Restore: `SELECT public.rls_policy_restore('v1632');`
**v1632 run 2026-11-30:** probe — no table readable by the outsider (issues, mandates, deliverables, approvals,
stakeholders, issue actions, benefits review plans 0; the test organisation now sees only its own issue register and
3 memberships instead of 57 / 28). Its final list: **394 more rules on 204 tables use the inline role check**
(`CSV Files/inline_role_check_rules.csv`) — added to stage 2.
**Regression found:** risks without a project filter: 50 rows in 4–6 s, full count times out (57014), every persona;
issues 2–3 s. One project stays fast (≈0.3 s). Cause: per-row SECURITY DEFINER helpers (never inlined), made heavier
by v1624 (`auth_user_can_access_project` now starts with `auth_user_is_pmo_admin_of_project`).
**Stage 1c written:** `SQL/v1633_tenant_isolation_set_based_access.sql` — set-returning helpers
(`auth_user_accessible_project_ids`, `auth_user_pmo_admin_project_ids`, `auth_user_pmo_admin_account_ids`,
`auth_user_account_ids`, `sim.auth_pmo_admin_practice_project_ids`) and a mechanical rewrite of every rule from
`helper(col)` to `(col IN (SELECT helper_ids()))` — computed once per query, same access. Restore:
`SELECT public.rls_policy_restore('v1633');`
**v1633 run 2026-11-30:** 539 rules rewritten (public 381, sim 158). Risks without a filter: 50 rows in ≈0.5 s (was
4–6 s), full counts complete; probe — no table readable by the outsider. `unified_governance_actions_v` 1.3 s once the
background crawl was stopped (its earlier timeouts were load). **Stage 1 complete.** Insider crawl (owner, PM, member,
learner) restarted on the final rules.

**Planner wall:** a full re-run of `SQL/v1251_planner_table_wall.sql` timed out (it re-creates the wall on every
public table). `SQL/v1637_planner_wall_v1362_tables.sql` applies v1251's non-allow-listed rule (`planner_wall`,
restrictive) to just `rls_policy_backups` and `rls_rewrite_preview`; later v1362 tables do the same in their own file.
The database was overloaded for a while on 2026-11-30 (simple reads 10–34 s) — leftover preview queries plus the
crawl; it recovered once they ended. Preview / audit files now set `statement_timeout = '60s'`.

**Stage 2 preview (v1634 timed out in the SQL editor — the `pg_policies` view deparses every rule in the database;
deleted, never applied) → split into `SQL/v1635_tenant_isolation_stage2_preview_prepare.sql` (finds candidates on
`pg_policy`'s stored form — only rules referencing `user_roles` are deparsed — into the staging table
`public.rls_rewrite_preview`) and `SQL/v1636_tenant_isolation_stage2_preview_show.sql` (proposed text + listing).**
**v1635, v1637, v1636 run 2026-11-30** (`CSV Files/stage2_inline_role_preview.csv`): 452 rules on 228 tables —
rewrite 132, partly 13, manual (not safe: other roles mixed in) 25, manual (no project / organisation column) 282 on
151 tables. Those 151: child records (BRP / business case / end-stage / exception / issue report children, issue
actions / decisions / links, mandate / plan / stage-plan children, quality activities, daily log, test steps, portfolio /
programme children), personal records (preferences, MFA), logs (audit, security, session), system tables
(countries, currencies, help, permissions…) and **PMO configuration lists that customers edit but that have no
organisation column** (project statuses / types, assignment roles, expense categories, timesheet lists, team
functional roles — one organisation's edits change every organisation's list) → stage 4 (Q2).
`SQL/v1638_tenant_isolation_stage2_preview_children.sql` scopes the 282 through foreign keys (parent row, or the
person via new `auth_user_pmo_admin_colleague_ids` / `_auth_ids`), sets system tables to Admin-app-only (Q1), and
re-shows the full proposal (`CSV Files/stage2_preview_full.csv`).
**v1638 run 2026-11-30 — review:** "via parent" (138) mostly right (stage plan milestones / products took an optional
work-package link; plan revision history took change_requests); "via person" (77) wrong — any person column
(deleted_by, assigned_to, approver_id, created_by), and system tables / PMO configuration lists were scoped that way
because the foreign-key pass ran before the Admin-only rule. `SQL/v1639_tenant_isolation_stage2_preview_rescope.sql`
recomputes: Admin-only first; stage 4 lists left manual; parent / grandparent with required keys preferred (never
`users`); person only on personal tables through a user_id-type column. Output `CSV Files/stage2_preview_final.csv`.
v1639 hit the editor's upstream timeout while the database was again slow (API schema-cache reloads after each
function-creating file are heavy on this schema): narrowed to the staged tables' keys and their parents only, and split —
`SQL/v1639…` (reset, Admin-only, parent / grandparent) then `SQL/v1640_tenant_isolation_stage2_preview_rescope_show.sql`
(personal tables, proposed text, listing). Neither creates a function.
The API then stayed down (PGRST002 "could not query the database for the schema cache") with the database idle — the
schema-cache query had slowed after ≈1,200 rule rewrites; **owner restarted the project and ran ANALYZE on the catalogue
tables (2026-11-30); API healthy again (≈0.3 s).** v1639 / v1640 then ran: rewrite 132, partly 16, via parent 141, via
grandparent 11 (daily log children → entry → daily log → project), via person 11 (personal tables through user_id),
Admin app only 45; manual 96 (stage 4 configuration lists; quality activity records / actions, plan approvals /
distribution, audit trails, session logs, workflows, GDPR registry, sim scenarios / stakeholder roles; 37 mixed-role).
**Stage 2 apply written:** `SQL/v1641_tenant_isolation_stage2_apply.sql` — applies the staged rewrites (≈356), one
subtransaction per rule (a refused rule is recorded, not fatal). Restore: `SELECT public.rls_policy_restore('v1641');`
First run: deadlock (40P01) — locking ≈200 tables up front in one transaction cycled with an app request reading two of
them in the other order (name-order locking cannot prevent that). Nothing applied. **Rewritten: one rule per short
transaction** (COMMIT inside the DO block; never more than one table lock held; 5 s lock timeout per rule; applied rows
marked `applied:` so a re-run continues). Results: `SQL/v1642_tenant_isolation_stage2_apply_check.sql` (read-only).
**v1641 run 2026-11-30: all 356 applied, 0 refused** (rewrite 132, partly 16, via parent 141, via grandparent 11, via
person 11, Admin app only 45); catalogue ANALYZE re-run. Probe after: API healthy, no table readable by the outsider;
risks / issues without a filter ≈0.25–0.3 s. Left: 96 manual rules (59 no link incl. stage 4 lists; 37 mixed-role).
Insider crawl (owner, PM, member, learner) started on the final stage 2 rules.
Committed and pushed `ef3c696f` (2026-11-30).

**Stage 2b (open read rules) written:** `SQL/v1643_tenant_isolation_stage2b_open_rules_prepare.sql` (set helpers
`auth_user_colleague_ids`, `auth_user_portfolio_ids`, `auth_user_programme_ids`; stages 46 SELECT rules with an added
scope — project access (Q4), portfolio / programme in own organisation, catalogue system rows shared / own rows private
(Q1, Q3), user_roles own / accessible project / colleagues, Simulator practice project visible) and
`SQL/v1644_tenant_isolation_stage2b_open_rules_apply.sql` (one rule per transaction). Before (outsider): user_roles 33,
portfolio / programme links 28 / 28, stage gate reviews 10, form templates 201, budget categories 12, funding sources
13, skill catalogue 6, org menu bundles 1.
**v1643 / v1644 run 2026-11-30:** 44 applied, 2 lock timeouts (portfolio / programme links) applied on re-run. Probe:
stage gates, budget categories, funding sources, skills, menu bundles, portfolio / programme links → 0 for the outsider;
user_roles (15 other-organisation rows) and form_templates (67; the other 134 visible are system templates, correct
under Q1) still leaked through extra permissive rules (v1645 listing: `policy_form_templates_select_authenticated`
"is_active = true OR …"; `policy_user_roles_select_own`, `user_roles_select`). `SQL/v1646_…remaining_read_rules.sql`
adds the same scope to those three.
**v1646 run 2026-11-30 — stage 2 complete.** Outsider: form_templates 134 = system templates only (0 other
organisations); user_roles 2 = their own organisation-level roles; full probe: no table readable by the outsider.
`e2e/tools/tenant-probe.mjs` default list extended with the stage 2b tables.
Still open after stage 2: 96 staged inline-check rules (59 without an organisation link — stage 4 configuration lists
and a few tables; 37 mixed-role checks) → stages 3 / 4.

**Stage 3 written:** `SQL/v1647_tenant_isolation_stage3_role_only_rules.sql` — v837 role-only rules on project briefs
and risk / quality / communication / configuration management strategies keep their PM / PMO flags and get "on this
project" (briefs without a project: creator / creator's organisation). Before (outsider / owner / PMO / PM / member):
briefs 12 for everyone; risk 54, quality 55, communication 54, configuration 3 strategies for every PM / PMO role.
**v1647 run:** the four strategies tables → 0 for the outsider. Briefs still 12: v1648 (all permissive rules on
project_briefs) changed nothing either — **row-level security is OFF on public.project_briefs** (relrowsecurity =
false), so its rules are ignored. v1648's skip test also fixed (it skipped a rule that mentioned project access but had
a wider branch). `SQL/v1649_tenant_isolation_rls_off_tables.sql`: switch RLS on for project_briefs (after re-running
v1648) and list every other client-reachable public / sim table with RLS off. Probe tool: user_roles counts leave out
the reader's own rows.
**v1648 (re-run) + v1649 run 2026-11-30:** RLS on for project_briefs → outsider 0. v1649's list (`CSV Files/
rls_off_tables.csv`): **156 more tables (130 public, 26 sim) with RLS OFF and NO rules, readable and writable by every
signed-in user** (none by anonymous) — task assignments / dependencies / comments / attachments, resources and resource
assignments / calendar / capacity, sprints / backlogs / user stories / kanban, project boards, stage approvals,
end-project reports, quality register / reviews, KPIs, lessons, issue comments / history / attachments,
organisation_invitations, integrations / webhooks, sim api_keys / sso_configurations, roles_backup /
user_roles_backup. **Preview written:** `SQL/v1650_tenant_isolation_rls_off_preview.sql` — set helper
`sim.auth_user_visible_practice_project_ids()`; per table one rule `tenant_scope_v1362` (member access: own project /
practice project / organisation with shared system rows (Q1) / via parent or grandparent / own person;
organisation_invitations: organisation or invited person; backups + migration log: no client access); manual otherwise.
Apply (v1651) will create the rule, add the Planner wall (v1251 rule) and switch RLS on, one table per transaction.
**v1650 run — review (`CSV Files/rls_off_preview.csv`):** own project 62, via parent 43, via grandparent 6, own person 19,
invitations 1, no client access 3, manual 22. Problems: `organization_id` (US spelling) not recognised (resources were
routed through teams — every resource without a team would vanish); KPI / report definitions / quality criteria
templates owner-only; Simulator mandates via a run's practice project; integrations hold `connection_config`
(credentials) readable by everyone. `SQL/v1651_tenant_isolation_rls_off_preview_adjust.sql` fixes those (resources by
organisation / team project / own resource, children via resource; KPI definitions system-shared / owner's organisation;
integrations and analytics dashboards by creator's organisation until stage 4, children via parent; Simulator mandates
via own run; tables no app page uses → no client access). `SQL/v1652_tenant_isolation_rls_off_apply.sql`: per table
read + change rules, Planner wall (v1251 rule), RLS on — one table per transaction; restore drops the rules
(`rls_policy_restore('v1652')`), `ALTER TABLE … DISABLE ROW LEVEL SECURITY` switches a table back.
**v1651 / v1652 run 2026-11-30: all 156 tables applied, 0 refused, 0 left manual** (own project 62, via parent 40, own
person 13, no client access 23, via resource 4, via integration 3, others 11). Probe: no table readable by the outsider
(task assignments / dependencies / comments, resources, resource assignments, invitations, integrations, sprints, boards,
end-project reports, quality register, lessons, KPI values, analytics dashboards, Simulator mandates); the test
organisation still sees its 6 invitations. API reloaded its schema once (revoked grants), recovered by itself.
**Side effect found (code, fixed):** empty-state rows on 15 list pages (Platform + Simulator: budget categories,
funding sources, project statuses / types, portfolio categories, lifecycle templates, field definitions / groups,
Simulator PMO oversight risk / issue / lessons registers) carried a row-number cell using `index`, which only exists
inside the list loop — "index is not defined" crash. They never showed before because every organisation's rows were
visible; with isolation the test organisation's lists are empty. Cell removed, message colSpan + 1. Analytics dashboard
table widget had the same bug on its placeholder row. Insider crawl restarted on the final rules + fixes.

**Mixed-role rules (37) written:** `SQL/v1653_tenant_isolation_mixed_role_rules.sql` — system tables (countries,
currencies, languages ×2, email templates, platform subscriptions) → customer admin rule false (Q1); email_logs (the app
logs every email it sends) → sent by the reader or their organisation; project planning tables (activity list /
dependencies, milestones, schedule / scope plans, scope statements, calendars / exceptions, requirements, WBS,
decisions, stage plans, product descriptions, project industry plan) → AND project the reader can access (Q4); legacy
PMO template tables → system rows readable, own organisation's rows; support tickets → own tickets (support staff use
the Admin app), comments / attachments via ticket. Simulator template copy / OPA customisation inserts left (already
limited by organisation access + run ownership).
**v1653 run 2026-11-30:** 35 rules changed (37 − the 2 Simulator ones left on purpose); probe: planning tables, support
tickets, email logs, legacy PMO templates → 0 for the outsider; `countries` readable by all (shared lookup — correct).

**Stage 5 (guards) written:** `scripts/check-tenant-rls.mjs` + `scripts/__tests__/check-tenant-rls.test.mjs` (8 tests
pass) + `.github/workflows/tenant-rls.yml` — fails on new SQL (v1654 on) with an unscoped admin / role check (named
helpers or inline user_roles lookup), a rule that never asks who the reader is (unless marked
`-- tenant-rls: allow <reason>`), a public / sim table without RLS, a view without security_invoker. CLAUDE.md rule 81;
`Documentation/Tenant_Isolation_RLS_v1362_Guide.md`. Gate test: `e2e/security/tenant-isolation.spec.js` (Playwright
project `tenant-isolation`, after setup-provision) — the learner must read 0 rows of every table in the probe's list;
`e2e/tools/tenant-probe.mjs` exports its list / counter and runs main only when called directly.

**Stage 4a written:** `SQL/v1654_tenant_isolation_stage4a_organisation_columns.sql` (first file under the CI check —
passes) — `account_id` on project statuses / types, assignment roles, expense categories (public + sim), timesheet work
categories / overtime types / approve + reject reasons, constraint categories (public + sim), integrations, analytics
dashboards. Existing list rows stay shared system rows (no organisation loses a row; Admin app changes them, Q1);
integrations / dashboards backfilled from the creator's organisation. BEFORE INSERT trigger
`trg_set_account_id_v1362` fills the signed-in user's organisation (no app change needed). Unique codes per
organisation (`(account_id, code) NULLS NOT DISTINCT`). Rules replaced by tenant_read / tenant_write (lists: system +
own read, PMO admin writes; integrations: own, PMO admin writes; dashboards: own, members write). Simulator uses the
public status / type tables (platformDb). **Code follow-up:** hide Edit / Delete on system rows in the PMO configuration
pages (editing one is now refused).
**v1654 run 2026-11-30:** 12 of 13 tables done; every persona sees the shared system rows (statuses 9, types 10,
assignment roles 18, expense categories 8, overtime types 5, constraint categories 17), integrations / dashboards 0.
`timesheet_work_categories` rolled back: `project_work_plans.work_category` (v1183) has a foreign key to its `code`, so
the global unique key cannot be dropped. `SQL/v1655_…timesheet_work_categories.sql` applies the rest and keeps codes
globally unique (known limit: two organisations cannot both create a custom work category with the same code; making
it per organisation needs project_work_plans to reference the category id). **v1655 run:** 14 shared system rows visible
to every persona — stage 4a complete.
**Code follow-up done:** `@nidus/shared/utils/sharedSystemRow` (`isSharedSystemRow`, message; 2 tests) — Edit / Delete
on a shared system row (account_id null) on the 6 PMO configuration pages × Platform + Simulator (project statuses /
types, assignment roles, expense categories, timesheet overtime types / work categories) now explains "shared default
used by all organisations" instead of a database refusal. Pushed `2622db85`.

**Stage 4b written — system_settings:** `SQL/v1656_tenant_isolation_system_settings_per_organisation.sql`.
`policy_system_settings_admin_all` let anyone holding system_admin / System Admin / super_admin in ANY organisation
change EVERY platform setting → false (Admin app only, Q1); public settings readable for platform defaults only; the PM
concurrent-assignment limit becomes per organisation (account_id, unique (account_id, setting_key), trigger fills the
organisation; members read, PMO admins insert / update their own row). Code (Platform + Simulator
`managerAssignmentService`): read prefers the organisation's value over the default; save updates / creates the
organisation's own row; tests updated (12 pass in each app). **Order: run v1656 before deploying this code** (before
it, a first save would insert a duplicate key).
**v1656 run 2026-11-30:** 6 rule changes; every persona reads the default limit (5) and the 45 public settings; the
owner's attempt to change the platform default changed 0 rows (refused). **Bug found by the write test:** the owner's
own limit row was refused — duplicate key `idx_system_settings_key_unique`. v1654 / v1656 compared `pg_index.indkey`
(0-based int2vector) with a 1-based array, so standalone unique INDEXES were never dropped (constraints were): the old
global code indexes still exist on project statuses / types, assignment roles, expense categories and the timesheet
lists too. `SQL/v1657_tenant_isolation_drop_global_code_indexes.sql` drops them (compares `indkey[0]`; keeps
timesheet_work_categories). **v1657 run:** the owner's own limit row saves (organisation filled by the trigger), the
member sees it, the outsider does not; the default still cannot be changed by a customer — stage 4b complete.

**Insider crawl (owner, final rules):** 62 pages — no permission-denied, no crash; only API schema-reload 503s (SQL
run during the crawl) and one contrast issue (PMO Users "Transfer ownership" text — fixed, Platform only).

**Stage 4c written:** `SQL/v1658_tenant_isolation_remaining_admin_anywhere_rules.sql` — the manual-list rules that DO
grant access: `accounts_methodology_update_admin_only` (an admin anywhere could UPDATE ANY organisation's accounts row
→ own organisations as PMO admin); GDPR export registries (platform list; any PMO admin could change it → Admin app
only); plan approvals / distribution (→ plan on an accessible project, own approval / distribution kept); quality
activity actions / records (→ review / inspection project accessible, own assigned / created kept). Not changed: rules
comparing `user_roles.user_id = auth.uid()` (scenarios, stakeholder roles, PMO industry templates, audit trails, session
logs, workflows) — never match (user_roles.user_id is the public.users id): broken, not open — follow-up.
**v1658 run 2026-11-30:** 16 rules changed. Probe: the outsider cannot see or update the test organisation's accounts
row (0 rows); the owner updates their own (1 row, same value written back); plan approvals / distribution and quality
actions / records 0 for the outsider; GDPR export registry readable by all (platform list, no personal data — now
read-only for customers). **Stage 4c complete.** Pushed `b751963b`.
**Follow-up written:** `SQL/v1659_tenant_isolation_dead_admin_rules_explicit.sql` — the never-matching admin-anywhere
rules (sim scenarios / stakeholder roles, PMO industry templates + 6 children, audit trails, session logs, workflows)
become explicit false (Admin app only, Q1) so a later id-type fix cannot open them; no change for users today.
**v1659 run 2026-11-30:** all 19 rules changed.
Remaining stage 4: project-less mandates / briefs (interim creator scope works),
system_settings (per-organisation setting stored globally — needs code), quality activity records / actions, plan
approvals / distribution, audit trails, session logs, workflows, GDPR registry, sim scenarios / stakeholder roles.
Original description: creates the pure text
function `public.rls_scope_inline_admin_checks(expr, scoped)` (bracket-matching; replaces an inline "admin role
anywhere" EXISTS check only when it tests admin roles only and is not tied to a project; looks inside other EXISTS
blocks) and lists every rule's current / proposed text with action rewrite / partly / manual. (The earlier
`CSV Files/inline_role_check_rules.csv` was overwritten with v1633's result; the preview recomputes from the live
database.)

### Stage 5 — write rules (insert / update / delete), 2026-11-30

Earlier stages fixed read rules; write rules had not been audited.
- **v1660 run:** Project Managers and PMO admins create projects in their own organisation (F32, owner decision).
- **v1661 run:** dropped `projects_insert_authenticated` (anyone signed in could create a project in any organisation);
  probe after: PM 201, Team Member 403, outsider 403. Audit → `CSV Files/open_write_rules_audit.csv`, 121 rules:
  - **open** (`true`, `is_deleted = false`, "signed in"): ~70 rules on stakeholders, milestones, stage gates,
    workstreams, business cases, portfolio / programme links, strategy tables, notifications, activity log,
    invitations, subscriptions, resources, practice stakeholder tables, **user_roles**;
  - **admin / permission held anywhere:** benefits approve, two mandate rules, Testing Centre permission (public
    runs, sim cases / suites), template-copy insert (`is_pmo_admin_user()` inside), local registers ('pmo' /
    'organisation' scope);
  - **own row only** (`user_id = me`): drafts, Gantt settings, imports / exports, timesheets, messages — low risk,
    but an insert can attach a row to another organisation's project;
  - scoped helpers (billing, risk catalogue, delays, work authorisations, portfolio roles) — fine.
- **v1662 (urgent, written):** `user_roles` insert `true` let an outsider give themselves a role on our project and
  then read it (probe: 0 → 201 → 1 row; removed). New insert / update rule: project roles by a PMO admin of the
  organisation or the project's manager / owner; organisation roles by a PMO admin for people in their
  organisations, or self-assigned only when owning an organisation (account_owner / pmo_admin) or accepting an
  invitation to that role (`auth_user_self_assignable_role_ids()`).
- **Next:** staged preview / apply for the remaining open write rules (same pattern as v1643 / v1644).
- **Found, to size next:** `auth_user_pmo_admin_account_ids()` uses `is_user_pmo_admin()` (admin role held
  anywhere), so a PMO admin of one organisation who is a member of another is treated as admin of both. Needs a
  read-only impact preview before any change (real admins could lose rights).
- **v1662 run** → every user_roles write failed with "infinite recursion" (the rule read projects / users under
  their own rules). **v1663 run:** rule rebuilt on row-rule-free helpers (`auth_user_managed_project_ids()`,
  `auth_internal_user_id()`), and the old `user_roles_insert` / `user_roles_update` ("any role row about myself")
  dropped. Probe: outsider self-grant 403; owner assigns a project role 201. Read probe still clean.
- **v1664 / v1665 run:** 78 write rules on 37 tables staged and applied (0 failed). Probe: outsider insert into the
  test project refused by the row rule on stakeholders, milestones, stage gates, workstreams, business cases,
  strategic reports, alignment scores, activity log; PM passes the row rule on all of them (activity log only
  without read-back — the app never inserts it from the browser).

### Stage 6 — "PMO admin of an organisation" = admin of THAT organisation, 2026-11-30

- **v1666 (read-only) run:** 7 (person, organisation) pairs treated as PMO admin; all have direct evidence
  (owner or invited as admin) — none would lose rights.
- **v1667 run:** `auth_user_pmo_admin_account_ids()` now counts an organisation only when the reader owns it, was
  invited to it as admin, is admin on one of its projects, or was granted an organisation-level admin role by its
  owner / an invited admin (before: every organisation the reader belonged to, once admin anywhere).
  Checks after: admin organisations per persona unchanged (owner 1, pmo 1, pm 0, member 0, learner 1); project
  create PM 201 / member 403 / outsider 403; user_roles outsider 403 / owner 201; read probe clean.
- **Left:** sim.local_registers write rules (learner registers have no organisation); own-row update / delete rules
  (low risk); project-less mandates / briefs organisation column (stage 4).
- **v1668 run:** local register insert / update rules (public + sim) — a 'pmo' register needs an organisation the
  reader is PMO admin of (`has_local_register_scope_access` 'pmo' = admin anywhere); sim registers only into the
  reader's organisations. Probe: other organisation's PMO admin refused (public + sim); test PMO passes the rule.
