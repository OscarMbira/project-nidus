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
Original description: creates the pure text
function `public.rls_scope_inline_admin_checks(expr, scoped)` (bracket-matching; replaces an inline "admin role
anywhere" EXISTS check only when it tests admin roles only and is not tied to a project; looks inside other EXISTS
blocks) and lists every rule's current / proposed text with action rewrite / partly / manual. (The earlier
`CSV Files/inline_role_check_rules.csv` was overwritten with v1633's result; the preview recomputes from the live
database.)
