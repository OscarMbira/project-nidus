# v1374 — Accounting export: implementation plan

PRD: `projectprd/v1374_accounting_export_PRD.md` (A1–A15, A6a, A6b agreed 2027-01-01) · Programme: v1363 module 9 · Module code `accounting_export` (Platform + Simulator)

Status: **Draft for owner approval 2027-01-01.**

---

## 1. Approach

- **One permission path.** New tables have RLS on and no client grants (`GRANT ALL … TO service_role` in the same file — lesson from v1749). Every read and write goes through `public.ae_*` / `sim.ae_*` SECURITY DEFINER functions that check `module_available('accounting_export', app)`, the caller's organisation (rule 81 set helpers) and role (PMO admin or `finance_billing` for connections / mapping / records / files; project manager for the project Ledger section), and return `pe_fail`-style answers.
- **Neutral core, thin providers.** Tables, functions, folders and components use `accounting_*` / `ledger_*` names. Provider brand names appear only as data (`provider` = `xero` / `sage_bca` / `practice`). Each provider is one adapter file in `supabase/functions/_shared/ledger/` with the same five calls: `listLists` (accounts, tax rates, tracking options), `findOrCreateContact`, `sendDocument` (invoice / credit note / journal), `readPayments(since)`, `readSpend(tracking, since)`, plus `refreshToken`. Handlers stay host-neutral (rule 80); only the adapter talks HTTP.
- **Connecting (A6, A6b).** New Edge Function `ledger-connect`: `start` returns the provider's sign-in URL with a signed one-time `state`; `callback` swaps the code for tokens, encrypts them (AES-GCM, key = Edge Function secret `LEDGER_TOKEN_KEY`, new helper `_shared/ledger/tokenBox.ts`) and stores them through a service-role-only SQL function. Tokens never leave the server; SQL only ever sees ciphertext. It also serves `lists` (refresh the ledger's account / tax / tracking lists, cached in SQL for the mapping pickers).
- **Sending (A4, A11, A5).** `issue_client_invoice` and `credit_client_invoice` (and the sim copies) call one new function `ae_queue_record(kind, id)` that resolves the ledger (project → organisation default, credit note → its invoice's ledger), snapshots the organisation-currency amounts using the stored rate, inserts an `accounting_records` row (status `waiting`, unique per ledger + record → never twice) and enqueues `accounting.send` with a dedupe key. No ledger connected → nothing queued (file only). Mapping incomplete → row saved as `failed` with reason `mapping_incomplete`.
- **Reading back (A7, A8).** `accounting.read_payments` (every N hours, organisation time basis) and `accounting.read_spend` (daily) jobs, one batch per connection; results applied by SQL functions `ae_apply_payment` (creates `client_payments` with method `ledger`, idempotent on ledger payment id; sets Part-paid / Paid) and `ae_apply_spend` (upserts `cost_actuals` rows with `source = 'ledger'`, deletes ones gone from the ledger). `record_client_payment` refuses for invoices with a Sent ledger record; cost-actual update / delete refuses for `source = 'ledger'` rows.
- **Practice ledger (A10).** Provider `practice` has no HTTP: its adapter writes to `sim.ae_practice_*` tables. Simulator connections are always `practice` (one per organisation, created on first visit); Platform never offers it.
- **File (A9).** One SQL function `ae_export_rows(from, to, project, include_exported)` returns line-level rows with mapping codes and records an `accounting_export_batches` row + batch items; the browser builds CSV / Excel / JSON with the shared export helpers and the legend (rule 71). `accountingBundle` / `accountingRows` / `accountingCsv` / `ACCOUNTING_DICTIONARY` in `billingData.js` and their Billing-screen button are removed (rule 78).
- **Alerts (A13).** In-app notices through the existing notification helper; `accounting.digest` daily job (organisation time basis) emails PMO admins + finance once a day if anything needs action (existing email handler).
- **Platform + Simulator together (D4).** Shared UI in `packages/ui/src/accounting/`, shared service in `packages/shared/src/accounting/`, schema picked by `useAppConfig().db`.

## 2. Data model (public, with sim copies unless noted)

| Table | Purpose / key columns |
|---|---|
| `accounting_settings` | System defaults row (`account_id IS NULL`): `payment_read_hours` 4 (org may set 1–24), `spend_read_hour` 2 (org local time), `max_retries` 5. Org rows hold only the read values. Admin-only writes for the system row. Public only (sim reads the public defaults). |
| `ledger_connections` | organisation, `connection_reference` (display ID `LCON`), name, provider, status `connected` / `needs_reconnect` / `removed`, `is_default` (one per org), ledger organisation name + id, last read times, audit, soft delete. |
| `ledger_connection_tokens` | connection (PK), `token_box` (ciphertext), `expires_at`. Server only — no functions return it except to the service role. Public only. |
| `ledger_lists` | connection, list kind `account` / `tax_rate` / `tracking`, code, name, extra JSONB, fetched_at. |
| `ledger_mappings` | connection, kind `tax_code` / `line_type` / `journal_debit` / `journal_credit`, Nidus key (tax code id or line type), ledger code. Unique (connection, kind, key). |
| `project_ledger_settings` | project (PK), connection (nullable = default), `tracking_code`, `revenue_account_override`. |
| `client_ledger_links` | client, connection, ledger contact id + name. Unique (client, connection). |
| `accounting_records` | organisation, connection, record kind `invoice` / `credit_note` / `journal`, record id, `record_reference` (invoice / credit display ID), status `waiting` / `sent` / `failed` / `exported`, attempts, `failure_code` + plain message, ledger document id, org-currency amounts snapshot, sent_at. Unique (connection, kind, record id). |
| `accounting_export_batches` + `accounting_export_batch_items` | who, when, filters, format, row count; items = record ids in the batch (marks Exported). `batch_reference` display ID `AEXB`. |
| `cost_actuals` (+cols) | `source` `manual` / `ledger` (default manual), `ledger_connection_id`, `ledger_item_id` (unique with connection), `ledger_account_name`. |
| `client_payments` (+cols) | `source` `manual` / `ledger`, `ledger_payment_id` (unique with connection). Method gains `ledger`. |
| `sim.ae_practice_documents` / `sim.ae_practice_payments` / `sim.ae_practice_spend` | Practice ledger contents per organisation (Simulator only). |

All new tables: RLS on, no client grants, service_role granted, `database_tables` rows, display-ID triggers + Admin ID rules (`LCON`, `AEXB`, public and sim), Planner wall re-run (`v1251`) for public tables, companion seed with blank references (rule 18.2).

## 3. Slices and to-do list

### Slice 1 — Tracer bullet: Simulator practice ledger, issue → Sent (A4, A6a, A10)
- [x] SQL foundation: tables above, RLS, grants, registry rows, triggers, module checks
- [x] `ae_queue_record` + hook into `issue_client_invoice` (public + sim); routing rule; never-twice unique key
- [x] Worker handler `accounting.send` + `practice` adapter; job registered (rule 80)
- [x] Accounting page shell (routed, tabs via `DetailAuditTabList` `tabs`), Records tab (Table default, sort, `#`, search, export, Send again), invoice ledger status chip
- [x] Tests first: SQL routing / never-twice / module-off; handler unit test; Records tab UI test

### Slice 2 — Mapping and project Ledger section (A3, A6a)
- [x] `ledger_mappings` functions, completeness check (list of what is missing), `mapping_incomplete` failure
- [x] Mapping tab (pickers from `ledger_lists`, searchable `SelectField`; typed codes for file-only)
- [x] Project Billing settings → Ledger section (connection, tracking code, revenue override), PM role
- [x] Tests: completeness, override precedence, unsent-only change

### Slice 3 — Contacts and credit notes / journals (A5, A2)
- [x] `client_ledger_links`; find-exact / create / several → `contact_choice_needed`; client page "Ledger contact" picker
- [x] `credit_client_invoice` hook (follows invoice ledger), internal-client journals with journal accounts, no tax
- [x] Org-currency conversion snapshot (A11)
- [x] Tests: contact paths, credit follows invoice, journal lines balance, conversion rounding

### Slice 4 — Payments and spend read back (A7, A8)
- [x] Jobs `accounting.read_payments` / `accounting.read_spend`; `ae_apply_payment`, `ae_apply_spend`; Refresh now
- [x] `record_client_payment` refuses for sent invoices; cost-actual edit / delete refuses ledger rows; From ledger marks + month warning on Actual costs (both apps)
- [x] Practice ledger tab: record a payment, post spend
- [x] Tests: idempotent apply, update / delete from ledger, lock rules, warning

### Slice 5 — File export (A9)
- [x] `ae_export_rows` + batches; Files tab (date range, project, include exported, CSV / Excel / JSON with legend, past batches re-download)
- [x] Remove old `accountingBundle` / `accountingCsv` / dictionary and its Billing button; update billing tests
- [x] Tests: line rows, journal debit / credit, Exported marking, include-exported

### Slice 6 — Live providers: connect, lists, Xero and Sage adapters (A1, A6, A6b)
- [x] `ledger-connect` Edge Function (start / callback / lists), `tokenBox.ts` (AES-GCM), token refresh in the adapters, `needs_reconnect` on refresh failure
- [x] `xero` and `sage_bca` adapters (send, contacts, payments, spend, lists) with rate-limit back-off
- [x] Connections tab (add, name, default, reconnect, remove) — Platform only offers live providers
- [x] Tests: adapter unit tests against recorded responses; tokenBox round trip; callback state check

### Slice 7 — Alerts and digest (A13)
- [x] In-app notices on Failed / needs reconnect / contact choice; `accounting.digest` daily job; reconnect banner
- [x] Tests: one email per day per organisation, nothing when nothing to do

### Slice 8 — Admin (A12) — Admin repo
- [x] Admin SQL: `public.admin_accounting_defaults|set_defaults|health` (reason, audit, `system.accounting_export.view` / `.edit`); ID rules `LCON` / `AEXB` (public + sim)
- [x] Admin page System › Accounting export (defaults form, health list — no tokens, clients, amounts)
- [x] CLAUDE.md 34.5 narrow-exception entry (both repos)

### Slice 9 — Help, menus, seed, docs, gate
- [x] Field help rows (rule 76) for every new field, public + sim aliases; regional dates (rule 79)
- [x] Menu: catalogue + placement + taxonomy (rule 70) + placement doc (rule 75)
- [x] Seed (sample connection on the practice ledger, mapping, project ledger settings — blank references)
- [x] Rolled-back SQL tests file; tenant probe list; guide `Documentation/Accounting_Export_Guide_v1374.md`
- [x] Gate `AE-01` (three browsers): Simulator full flow; Platform live steps against the owner's sandboxes, skipped with a note when absent
- [x] Review section (§7)

## 4. Menus and placement (proposed)

| Menu code | Label | Route | Placement |
|---|---|---|---|
| `plat_accounting` | Accounting | `/platform/accounting` (tabs `?tab=records|files|connections|mapping`) | 9 Money & Resources, `pmo_oversight` + `pm` placement keys; granted to PMO admin and `finance_billing`; `module_code = accounting_export` |
| `sim_accounting` | Accounting | `/simulator/practice-accounting` (+ `practice` tab) | Same section in the Simulator, all Simulator roles (learners practise as finance); module-gated |

Project Ledger section and Actual costs changes have no menu item. Connect callback route `/platform/accounting/connected` has no menu item.

## 5. Owner decisions on the plan (2027-01-01)

1. **Token key — agreed: one key, owner keeps a copy.** Edge Function secret `LEDGER_TOKEN_KEY` (32 random bytes, base64). Losing or changing it means every connection is reconnected; no rotation support.
2. **Simulator menu — agreed: all Simulator roles** see "Accounting" (learners practise as finance), module-gated.
3. **Sage product — agreed: Sage Business Cloud Accounting** (public API, trial businesses). Sage 50 / 200 desktop and Sage Intacct use the file export.

## 6. Run order (numbers fixed at build: monorepo next free after v1749, Admin after v291)

| # | Repo | File | Notes |
|---|---|---|---|
| 1 | monorepo | foundation (tables, RLS, grants, registry, triggers) | |
| 2 | monorepo | functions (`ae_*` public + sim, billing hooks, locks) | |
| 3 | monorepo | jobs (send, reads, digest, messages) | |
| 4 | monorepo | menus + placements | |
| 5 | monorepo | field help | |
| 6 | Admin | defaults / health / ID rules | before the seed |
| 7 | monorepo | `v1251_planner_table_wall.sql` re-run | |
| 8 | monorepo | seed | |
| 9 | monorepo | tests (rolled back) | |
| 10 | — | Secrets `LEDGER_TOKEN_KEY`, Xero + Sage client ids / secrets; deploy `ledger-connect` and `background-job-worker` | Owner |
| 11 | — | Xero demo organisation + Sage trial business connected once in Platform; switch `module.accounting_export` on | Owner |
| 12 | — | Tenant probe; v1452 menu audit; AE-01 in Chromium, Firefox and Edge | |

## 7. Review

**Built 2027-01-01. All nine slices are in place. No SQL has been run yet (the owner runs it).**

### What was built
| Area | Files |
|---|---|
| SQL (monorepo) | `SQL/v1750_accounting_export_foundation.sql` (23 tables public + sim, RLS, no client grants, registry, display-ID triggers), `v1751_accounting_export_functions.sql` (`ae_*` page functions, `ae_w_*` worker functions, billing / cost-actual guards, practice ledger), `v1752_accounting_export_jobs.sql` (send, read payments every 4 h, read spend daily, refresh, digest), `v1753_accounting_export_menus.sql`, `v1754_accounting_export_field_help.sql`, `v1755_accounting_export_seed.sql`, `v1756_accounting_export_tests.sql` (T1–T16, rolled back) |
| SQL (Admin) | `E:\project-nidus-admin\SQL\v292_accounting_export_admin.sql` (defaults, health, ID rules, nav, help) |
| Edge / worker | `supabase/functions/_shared/ledger/*` (token box, OAuth, Xero, Sage Business Cloud Accounting, job helpers), `supabase/functions/ledger-connect/`, handlers `accounting.send|read_payments|read_spend|refresh` |
| Shared | `packages/shared/src/accounting/accountingService.js` (calls, labels, mapping helpers, file export with legend) |
| UI | `packages/ui/src/accounting/` — `AccountingPage.jsx` (Records, Files, Connections, Mapping, Settings), `PracticeLedgerTab.jsx`, `LedgerSections.jsx` (project Ledger section, invoice status, client contact, Actual costs note and From ledger mark), `ConnectedPage.jsx` |
| Existing pages | `BillingScreens.jsx` (old accounting CSV removed; ledger sections; manual payment hidden when the ledger owns payments), `billingData.js` (old accounting export removed), Actual costs list / detail in both apps (From ledger mark, no edit) |
| Admin | `packages/shared/src/accountingExportAdminServices.js`, `modules/system/src/pages/AccountingExportPage.jsx` (Health / Defaults / Audit details) |
| Docs | `Documentation/Accounting_Export_Guide_v1374.md`, taxonomy §37, placement proposal rows, CLAUDE.md 34.5 bullet (both repos) |
| Gate | `e2e/scenarios/AE-01-accounting-export.spec.js`, added to the 3 browser projects; 23 tables added to the tenant probe |

### Differences from the plan
- **Tabs:** the Accounting page uses the shared `TabBar` with `?tab=` (as the v1371–v1373 pages do), not `DetailAuditTabList`; it is a list page, not a single-record form.
- **Simulator ID abbreviations:** `SLCN` / `SAEB` for `sim.ledger_connections` / `sim.accounting_export_batches`, so they do not share a sequence with Platform's `LCON` / `AEXB` (v289 convention).
- **Adding a connection** is an inline form on the Connections tab (name, provider, default); a connection has no separate page or Audit tab. The Records list links to each invoice / credit note, which already has its own page.
- **Guard fix found while building:** the payment and cost-actual ledger guards first blocked cascade deletes (deleting an invoice, project or organisation) and the gate clean-up. They now allow deletes that cascade from a parent row or come from the service role; T8 checks a plain delete is still refused.
- **UI tests:** the accounting service (12) and billing screens (11, incl. 2 new ledger tests) are unit-tested; the Accounting page itself is covered by the AE-01 gate rather than a component test.

### Checks run
| Check | Result |
|---|---|
| SQL harness v1750–v1756 on a local Postgres | all tests passed |
| Vitest: accounting service 12, billing screens 11, ledger adapters 20, Admin service 3 | all passed |
| ESLint on the new files | no errors (2 errors remain in untouched code: Simulator `CostActualsListPage` hooks after an early return, billing `setMayIssue` effect) |
| `check-field-help` | 0 keys used without help; the 3 flagged files belong to other work |
| `check-background-jobs`, `check-native-date-inputs` | passed |
| `check-tenant-rls` | only the earlier `v1696_help_centre_foundation.sql` problem |
| `find-unreachable-app-files` | Planner clean; Platform / Simulator flag the old `services/helpService.js` (not this change) |
| Builds: Platform, Simulator, Planner, Admin system module | all succeeded |

### Still to do (owner)
1. Run SQL: v1750 → v1751 → v1752 → v1753 → v1754 → Admin v292 → re-run v1251 → v1755 → v1756.
2. Secrets: `LEDGER_TOKEN_KEY`, `LEDGER_REDIRECT_URL`, `XERO_CLIENT_ID` / `XERO_CLIENT_SECRET`, `SAGE_CLIENT_ID` / `SAGE_CLIENT_SECRET`; deploy `ledger-connect` and `background-job-worker`.
3. Connect a Xero demo organisation and a Sage trial business once; switch `module.accounting_export` on for the gate organisation and learner.
4. Tenant probe, v1452 menu audit, AE-01 in Chromium, Firefox and Edge.

### Gate result (2027-01-01)
All SQL run (v1750–v1756, Admin v292, v1251 re-run), secrets set, `ledger-connect` and `background-job-worker` deployed, `module.accounting_export` switched on with early-access overrides for the two gate organisations (both are on plans that do not include the module: Platform trial, Simulator free). Tenant probe clean (all 23 new tables refuse outsiders). Menu rows, placements, grants and 27 help rows checked in the database. **AE-01 passed in Chromium (4.1 min), Firefox (10.0 min) and Edge (4.1 min)** (dev servers, `E2E_SERVE=dev`, perf mode warn).

Found and fixed during the gate:
| # | Problem | Fix |
|---|---|---|
| G1 | Service key refused on `sim.practice_projects` (gate setup) | `SQL/v1757_accounting_export_gate_grant.sql` (read only) |
| G2 | Simulator "New practice project" never worked for anyone (only seeded projects existed): looked up a non-existent `sim.users`, wrote a missing `created_by`, sent '' for numbers / dates, and the v242 row rule wanted the `public.users` id while the column and v1622 want the sign-in id | `practiceProjectService.js` (sign-in id, no `created_by`, blanks → null; also fixes edit / delete / change stage); `SQL/v1758_fix_sim_practice_project_owner_rule.sql`; service test rewritten |
| G3 | Practice codes (and run / certificate / scenario codes) repeated: the code generator ran under the learner's row rules and saw no other rows | `SQL/v1759_fix_sim_code_generator_sees_all_rows.sql` (SECURITY DEFINER, four fixed tables, returns a number only) |
| G4 | Mapping tab kept saying "N rows to map" after a successful save | `AccountingPage.jsx` reloads the mapping after saving |
| G5 | Date fields in Files / practice payment / practice spend read `e.target.value`, but `RegionalDateInput` passes the value — changing a date would have emptied it | handlers take the value |
| G6 | Two buttons named "Export" on the Files tab | the form button is now **Export file** |
| G7 | Gate: short lists are plain dropdowns (rule 69), amount box swaps "500.00" → "500" on focus, project created on the real page when the learner has none, page errors reported instead of time-outs, Platform step in the main window; Edge closes the whole browser a few seconds after a window that downloaded a file is closed, so the gate reads the export file as the page hands it over (checks the data dictionary and the gate client) instead of downloading it | `AE-01-accounting-export.spec.js` |

Noticed, not fixed (not this module): DR-01 in Edge now stops on a React duplicate-key console warning in `packages/ui/src/donorReporting/common.jsx` `MiniTable`.
