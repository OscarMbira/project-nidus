# v1362 — Tenant isolation: close cross-organisation access in RLS rules (PRD)

**Status:** Decisions agreed (Q1–Q6, 2026-11-30) — plan `projectplan/v1362_tenant_isolation_rls_remediation_plan.md` awaiting approval
**Systems:** Platform (`public`), Simulator (`sim`), Planner (`public`, Planner wall unchanged). Admin is out of scope (own `admin` schema, own rules).
**Found by:** v1360 production-readiness gate, findings F25, F27, F28, F30, F31 (`projectplan/v1360_production_readiness_e2e_gate_plan.md`).

## a) Problem statement

Project Nidus is multi-tenant: each organisation (`public.accounts`) must see and change only its own records. The database enforces this with row-level security (RLS) rules. The v1360 crawler and follow-up audits showed that many rules do not limit rows to the reader's organisation:

1. **Unscoped PMO admin checks.** `public.is_pmo_admin_user()` / `public.is_user_pmo_admin(auth.uid())` are true for a PMO / org / system admin of *any* organisation — the role (`user_roles`) has no organisation. Every person who signs up and creates a workspace is its PMO admin. 461 live rules on 224 tables use these checks.
2. **Open rules.** About 60 read rules on organisation / project tables never ask who the reader is (`USING (true)`, `USING (is_deleted = false)`, `auth.role() = 'authenticated'`). One lets anonymous visitors read every organisation's stakeholders; five Simulator rules (`FOR ALL … true`) let anyone signed in change any organisation's rows.
3. **Role-only rules (v837).** `user_has_pmo_role(auth.uid())` / `user_has_pm_role(auth.uid())` — a PMO or Project Manager of any organisation reads (and, with the right permission flag, writes) every organisation's mandates, briefs, benefits review plans and management strategies (26 rules).

**Evidence (probe 2026-11-30):** a test user who belongs to no Platform organisation (the v1360 Simulator learner, PMO admin of their own workspace) read 1,319 risks, 658 issues, 57 issue registers, 56 benefits review plans, 11 mandates and 33 mandate deliverables of other organisations.

Already fixed during v1360 (run 2026-11-30): v1618 (project memberships), v1619 (product descriptions), v1621 / v1622 (Simulator recursion), v1623 (Simulator practice records — PMO own organisation), v1624 (`auth_user_can_access_project` — PMO own organisation), v1626 (unified approvals / governance views run with the reader's rights).

## b) Solution

Every rule on a table that holds an organisation's records limits rows to the reader's own organisation, through a small set of SECURITY DEFINER helpers that read without RLS (the v1016 pattern, no recursion):

| Helper | True when |
|---|---|
| `public.auth_user_is_pmo_admin_of_project(project_id)` (v1618) | PMO / org / system admin who belongs to the project's organisation |
| `public.auth_user_is_pmo_admin_of_account(account_id)` (new) | PMO / org / system admin who belongs to that organisation |
| `sim.auth_is_pmo_admin_of_practice_project(practice_project_id)` (new) | PMO admin who shares an organisation with the practice project's owner (v1623 rule) |
| `public.auth_user_can_access_project(project_id)` (v1624) | anyone on the project, or a PMO admin of its organisation |

"Belongs to an organisation" = organisation owner, accepted organisation invitation, or a project role / membership in one of its projects (v1618 definition).

Delivered in four stages, each one versioned SQL file the owner runs, followed by a cross-organisation probe:

1. **Stage 1 — worst first:** anonymous stakeholder read; the five Simulator `FOR ALL … true` rules; the 350 mechanical PMO rewrites (v1627 preview); Simulator practice change table grants (F31).
2. **Stage 2 — open read rules** (~60): history / archive, stakeholder, workstream, stage gate, portfolio / programme links, strategic reports, catalogue tables.
3. **Stage 3 — role-only rules** (26, v837 governance documents).
4. **Stage 4 — the 111 individual PMO cases** (no project / organisation column).

## c) User stories

1. As an organisation, no person outside my organisation can read my projects' risks, issues, registers, plans, mandates or documents.
2. As an organisation, no person outside my organisation can create, change or delete my records.
3. As a PMO admin, I keep full access to my own organisation's records.
4. As a Project Manager or team member, my access to my own projects is unchanged.
5. As an anonymous visitor, I cannot read any organisation's records.
6. As a Simulator learner, I see only my own practice work and what my organisation shares with me.
7. As the owner, each stage can be reviewed (preview) before it changes anything, and checked afterwards.
8. As the owner, a regression test fails if any organisation can read another's rows again.
9. As the owner, shared system content (system roles, system catalogue rows) stays readable where the product needs it.

## d) Implementation decisions

- Owner decision 2026-11-30: a PMO admin sees only their own organisation's records (F25 / F27).
- Owner decision 2026-11-30: separate PRD / plan, staged delivery (this document).
- Helpers are SECURITY DEFINER, STABLE, `SET row_security = off`, `REVOKE ALL … FROM PUBLIC`, granted to `authenticated`.
- Mechanical rewrites use `ALTER POLICY … USING / WITH CHECK` (same policy names), in one transaction per stage, tables locked first in a fixed order (deadlock lesson from v1621).
- Each stage has a read-only preview (v1627 style) and a check query; nothing is applied without the owner running it.
- Catalogues, missing organisation columns, anonymous access, history / governance documents, regression checks and rollout: decided in the interview log below (Q1–Q6).

## e) Testing decisions

- Cross-organisation probe after every stage: the outsider persona (the v1360 learner — PMO admin of a different organisation, no Platform membership) must read 0 rows of the Platform test organisation's tables; owner, PMO, PM and member personas keep their access.
- e2e tenant-isolation test + `scripts/check-tenant-rls.mjs` CI check (Q5).
- Unit tests for any code that must now set `account_id` on insert (Q2).
- "Done" = outsider reads 0 rows and cannot write on every organisation table; owner / PMO / PM / member crawls show no new 401 / 403 / empty pages compared with before the stage.

## f) Out of scope

- Admin app rules (`admin` schema).
- Planner wall rules (restrictive, v1239 / v1251) — unchanged.
- Field-level change history, new features.

## g) Further notes

- Audit inputs: `SQL/v1625`, `SQL/v1627`, `SQL/v1628`; CSVs `CSV Files/pmo_admin_scope_rewrite_preview.csv`, `CSV Files/open_tenant_policies_audit.csv`.

## Decision interview log

| # | Question | Decision |
|---|---|---|
| Q1 | Catalogue tables with `account_id` (budget categories, funding sources, skill catalogue, portfolio categories, form / lifecycle templates, template / expense categories…) | **Defaults shared, own rows private.** Rows with no organisation are system defaults: every signed-in user reads them, only the Admin app changes them. Rows with an organisation: only that organisation reads them; only its PMO admins change them. |
| Q2 | Records with no organisation column and possibly no project (mandates before a project exists, RFP attachments / line items, OKR check-ins, timesheet approvals, …) | **Add an organisation column.** Each such table gets `account_id` (FK `public.accounts`), back-filled from its parent row or creator, set on every insert (code + a BEFORE INSERT default from the parent / creator where the code does not set it), indexed; rules then check `account_id` like any other organisation table. |
| Q3 | Anonymous (not signed-in) access | **Only system lookups.** No anonymous read on any organisation's rows (stakeholders included). Anonymous read stays only on system rows public pages need before sign-in (system roles with no organisation, countries and similar lookups). |
| Q4 | History / archive tables and v837 governance documents | **Same as the live record.** History / archive rows: read by whoever can read the project (`auth_user_can_access_project`), written only by the system (triggers / SECURITY DEFINER). Governance documents (mandates, briefs, benefits review plans, risk / quality / communication / configuration strategies): v837's PM / PMO permission flags stay, but only for people on that project or PMO admins of its organisation. |
| Q5 | Preventing regressions | **Probe test + CI rule check.** (1) e2e tenant-isolation test in the v1360 gate: the outsider persona reads every organisation table of the test organisation and gets 0 rows, and cannot insert / update. (2) `scripts/check-tenant-rls.mjs` in CI fails on any new SQL file with an unscoped PMO check, `USING (true)` / `is_deleted = false`-only on an organisation table, or a role-only check; new CLAUDE.md rule. |
| Q6 | Releasing stage 1 (350 rewrites) | **Run, then verify at once, with a saved copy.** Each stage first saves every rule it changes (old USING / WITH CHECK text) in `public.rls_policy_backups` (system table, RLS on, no client policies) so one restore function puts any rule back. Right after running: cross-organisation probe, then Platform + Simulator crawls with owner, PMO, PM, member and learner. No feature flag. |
