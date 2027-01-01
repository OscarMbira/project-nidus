# v1374 — Accounting export: send sales to the ledger, read payments and spend back (PRD)

**Programme:** v1363 differentiator modules, module 9 · **Module code:** `accounting_export` (already in the module catalogue, SQL v1684, apps Platform and Simulator) · **Status:** Decisions agreed 2027-01-01 (A1–A15, A6a, A6b answered by the owner); awaiting owner review of this PRD · **Date:** 2027-01-01

Apps (programme D4): Platform (live connections and file) and Simulator (practice ledger and file, no outside service). Planner is not in scope. Admin holds system defaults and a health list (A12).

---

## Facts found in the codebase (not decisions)

- **Client billing (v1353, SQL v1577 on).** `client_invoices` + `client_invoice_lines`, `client_credit_notes` + `client_credit_note_lines`, `client_payments`, clients with `kind` external / internal, organisation `tax_codes` (code, label, rate, kind standard / exempt / reverse charge). Invoice flow Draft → Approved (rule 53) → Issued → Part-paid / Paid; issued invoices are locked, credit notes release lines. Invoices are in the client currency with a stored rate to the organisation currency. Simulator has the same tables in `sim`. Finance role: `finance_billing`.
- **Existing accounting file (v1353 D11).** `packages/planning/src/services/billingData.js` — `accountingBundle(projectId)`, `accountingRows`, `accountingCsv`, `ACCOUNTING_DICTIONARY`: one project at a time, one summary row per invoice / credit note / payment (internal clients as `journal`), CSV with a `#` legend. No ledger account codes, no lines, no tax code per line, and no record of what was already exported. Used by `packages/planning/src/screens/billing/BillingScreens.jsx`.
- **Costs.** `cost_actuals` (public + sim): project, `transaction_type` actual / commitment / accrual, amount, date, free-text category, notes; no currency, no source column. Supplier side: `invoices` (supplier AP, v644), `purchase_orders`, `project_expense_claims` + `expense_categories`.
- **No ledger codes anywhere.** `account_code` in SQL is the organisation's own code, not a ledger account. No live accounting connection exists in any app.
- **Plumbing to reuse.** Background-job catalogue + single tick (rule 80, v1352) with `enqueue_background_job` and handlers in `supabase/functions/background-job-worker/handlers/`; module access `module_available` / `useModuleAccess` (v1684); notifications + daily digest pattern (v1370, v1373); Edge Function secrets for provider keys.
- **Menu.** Consolidated section 9 "Money & Resources" holds Cost Management, Resources, Timesheets, Procurement (placement doc §2).

---

## a) Problem statement

Finance teams re-key every client invoice, credit note and payment from Nidus into their accounting system, and re-key actual spend from the accounting system back into project cost reports. The only help today is a per-project summary CSV without ledger codes, lines or tax codes, which does not remember what it already exported, so the same invoice can be imported twice. Project cost figures drift from the ledger, and PMOs cannot see which invoices reached the books or were paid.

## b) Solution

An **Accounting** page (organisation level, PMO admin and Finance / Billing) connects the organisation to one or more ledgers (Xero, Sage Business Cloud Accounting) through their sign-in-and-allow screen. A mapping per connection turns Nidus tax codes, line types and internal journals into ledger codes; each project picks its ledger (organisation default otherwise) and a tracking code. Issuing an invoice or creating a credit note queues it to its project's ledger automatically, converted to the organisation currency. Payments recorded in the ledger come back every 4 hours and set Part-paid / Paid; posted spend tagged with the project's tracking code comes back daily as locked "From ledger" actual costs. Organisations without a live ledger (and the Simulator) use one organisation-wide, line-level export file that remembers what was exported. The Simulator has a built-in Practice ledger that behaves like a real one without contacting anything.

## c) User stories

**Connecting and mapping**
1. As a PMO admin or Finance / Billing user, I can add a ledger connection (Xero or Sage), sign in to the provider, and see it as Connected.
2. I can add several connections (e.g. one per company) and mark one as the organisation default.
3. I can reconnect a connection that needs reconnecting, and remove one; removing it stops sending and reading but keeps the history.
4. For each connection I can map every Nidus tax code to a ledger tax code, each invoice line type (time, expense, fixed fee / milestone) to a revenue account, and internal journals to a debit and credit account, picking from the ledger's own lists.
5. Sending for a connection is blocked, with a plain list of what is missing, until its mapping is complete.
6. As a project manager, in my project's Billing settings I can choose the project's ledger (from existing connections; blank = organisation default), its tracking code, and an optional revenue-account override.
7. Changing a project's ledger or tracking code affects only records not yet sent.

**Sending (A1, A2, A4, A5, A11)**
8. When an invoice is issued, it is queued for its project's ledger without anyone clicking Send.
9. When a credit note is created for a sent invoice, it is queued to the same ledger as the invoice.
10. Invoices to internal clients are sent as journals (no tax), using the journal accounts.
11. Every amount sent is converted to the organisation currency using the rate Nidus stored on the invoice; the client currency stays on the Nidus invoice.
12. The first invoice for a client links the client to one exact-name ledger contact, or creates the contact if none exists.
13. If several ledger contacts match, the send fails with "Choose the ledger contact", and I can pick the contact on the client's page and send again.
14. A record is never sent twice to the same ledger, even if the job retries or someone clicks Send again.
15. Each record shows a ledger status — Waiting, Sent, Failed (with a plain reason) — on the invoice and on the Accounting page's Records tab.
16. As Finance, I can send a Failed record again after fixing the cause.

**Reading back (A7, A8)**
17. Payments recorded in the ledger against a sent invoice appear in Nidus (date, amount, reference, method "Ledger") within 4 hours, and set Part-paid / Paid.
18. For a sent invoice, manual payment entry is switched off, with a note that payments come from the ledger.
19. Invoices that were not sent (file-only organisations, or before connecting) keep manual payment entry.
20. Once a day, posted spend tagged with a project's tracking code appears in the project's Actual costs as "actual" rows marked From ledger (organisation currency, date, category = ledger account name, link to the ledger item).
21. From-ledger rows cannot be edited or deleted in Nidus; a change or deletion in the ledger updates or removes them on the next read.
22. Manually keyed actuals, commitments and accruals stay; a note warns when manual actuals and ledger actuals both exist for the same month.
23. I can press Refresh now to read payments and spend at once.

**File export (A9)**
24. As Finance, on the Files tab I can download one export for the whole organisation (or one project) for a date range, as CSV, Excel or JSON, each with the legend (rule 71).
25. The file has one row per invoice / credit-note line with account code, tax code, tracking code, client, invoice currency, organisation-currency amounts and rate, and internal journals as debit / credit rows.
26. Each download is kept as an export batch (who, when, filters, row count) and can be downloaded again.
27. Records in a batch are marked Exported and left out of the next file unless I tick "Include already exported".
28. Codes come from the mapping; where no connection exists I can type the codes on the Mapping tab.
29. Today's per-project summary CSV in Billing is replaced by this file.

**Alerts (A13)**
30. The PMO admin and Finance / Billing get an in-app notice when a record fails, a connection needs reconnecting or a client matches several contacts.
31. They get at most one email a day per organisation listing what needs action, with links.
32. A banner on the Accounting page shows any connection that needs reconnecting.

**Simulator (A10)**
33. As a learner, the Accounting page offers one built-in "Practice ledger" connection (no sign-in) with the same mapping, contact matching and Waiting / Sent / Failed list.
34. On the Practice ledger tab I can record a payment against a sent invoice or post spend to a project's tracking code, then see it come back on the next read or with Refresh now.
35. The Simulator has the same file export. Nothing in the Simulator contacts an outside service.

**Admin (A12)**
36. As the system owner, in Admin I can set the default hours between payment reads (4), the daily time for spend reads, and retries before Failed (5); organisations may change the read intervals within limits.
37. I can see per organisation its connections' provider, Connected / Needs reconnecting, last successful read and the number of Failed records — never tokens, clients, amounts or invoice content. Changes need a reason and are audited.

**Access**
38. The whole module is hidden and its server functions refuse when `module.accounting_export` is off or the organisation's plan does not include it.
39. Other organisations can never see my connections, mappings, statuses, batches or ledger-read rows (rule 81).

## d) Implementation decisions

| # | Decision (owner, 2027-01-01) |
|---|---|
| A1 | Platform **sends** approved records to Xero / Sage through a live connection and **reads back payments**; an improved file stays for other ledgers. Simulator: file plus a practice send (A10). |
| A2 | **Sales out + actuals in:** send client invoices, credit notes and internal-client journals; read actual spend per project back into Actual costs. Supplier invoices and expense claims stay in Nidus only. |
| A3 | **Organisation mapping + project code:** per connection, tax code → ledger tax code, line type → revenue account, internal journals → two accounts, picked from the ledger's lists (typed for the file). Each project: tracking code and optional revenue-account override. Sending is blocked until the mapping is complete. |
| A4 | **Automatic on Issue:** issuing an invoice or creating a credit note queues it via the job catalogue with retries; Records tab lists Waiting / Sent / Failed with reasons and Send again; never sent twice. |
| A5 | **Contacts: link, else find, else create.** Stored link per client; first send finds one exact name match or creates; several matches → Failed "Choose the ledger contact", picked on the client page. Later name changes are not pushed. |
| A6 | **Several connections per organisation** (e.g. group companies). |
| A6a | **Routing by project with an organisation default:** invoice → its project's ledger (default if blank); credit notes follow their invoice; actuals read from the project's ledger; mapping kept per connection; changing the ledger affects only unsent records. |
| A6b | **PMO admin and Finance / Billing** manage connections and mappings; project managers choose only their project's ledger and tracking code. Tokens server-only and encrypted; never sent to the browser. |
| A7 | **Actuals: daily, locked, beside manual.** Daily read (plus Refresh now) of posted spend with the project's tracking code → "actual" rows marked From ledger (organisation currency, category = ledger account name, ledger link); not editable; ledger changes / deletions applied on next read; manual rows stay; warning when both exist for a month. |
| A8 | **Ledger owns sent invoices' payments:** ledger payments become Nidus payments (method "Ledger") and set Part-paid / Paid; manual entry off for sent invoices; unsent invoices keep manual entry; read every 4 hours plus Refresh now. |
| A9 | **One line-level layout, organisation-wide:** replaces today's per-project CSV; one row per line with mapping codes; CSV / Excel / JSON with legend; date range and optional project; export batches kept; Exported marking with "Include already exported". |
| A10 | **Simulator practice ledger:** built-in connection, same pages and checks; learner records payments / posts spend there and sees them read back; same file export; no outside calls. |
| A11 | **Always organisation currency:** every invoice and credit note is converted with the rate Nidus stored before sending; client currency stays on the Nidus invoice and in the file. |
| A12 | **Admin: defaults + health list:** defaults for payment read hours (4), spend read time (daily), retries (5), organisations adjust intervals within limits; health per organisation (provider, status, last read, Failed count) with no tokens, clients, amounts or content; reason required, audited. |
| A13 | **Alerts: finance daily digest:** in-app notice at once; at most one email a day per organisation to PMO admin + Finance / Billing; reconnect banner; ledger status visible on each invoice to its project manager. |
| A14 | **One "Accounting" menu item** in Money & Resources (organisation level; PMO admin + Finance / Billing) with tabs Records, Files, Connections, Mapping (+ Practice ledger in Simulator). No PM menu item: project Billing settings gain a Ledger section; Actual costs show From ledger marks and Refresh now. |
| A15 | **Testing: mocks + sandboxes** (see e). |

**Carried from the programme (not re-asked):** module flag seeded off and included in all paid plans (D7); Platform + Simulator in the same change (D4); neutral names — tables, folders and components use `accounting_*` / `ledger_*`, provider brand names appear only as provider option data (programme PRD naming rule, CLAUDE.md rule 26); background work only through the job catalogue (rule 80); tenant-isolated RLS, tables with no client grants and access through SECURITY DEFINER functions (rule 81, as modules 6–8); provider client ids / secrets are Edge Function secrets; per-organisation tokens stored encrypted in a server-only table.

## e) Testing decisions

- **Provider adapters** (one per provider, host-neutral handlers): unit tests against recorded responses for send invoice / credit note / journal, contact find / create / several matches, payment read, spend read with tracking code, token refresh, currency or validation refusals, rate limiting.
- **SQL tests** (rolled back): routing (project ledger vs default, credit note follows invoice), mapping-complete check blocks sending, no double send under retry, payment read locks manual entry, From-ledger actuals update / delete, export batch marking, tenant isolation, module-off refusal.
- **UI tests** for the Accounting tabs, project Ledger section, invoice ledger status, From-ledger marks.
- **Gate AE-01** in Chromium, Firefox and Edge: full flow on the Simulator practice ledger (connect, map, issue → Sent, contact choose, payment and spend read back, file batch); Platform pages with connections to the owner's Xero demo organisation and Sage trial business (connected once by hand; the gate reuses them). Live steps are skipped with a clear note when no sandbox connection exists.
- Tenant probe lists every new table; `check-background-jobs`, `check-tenant-rls`, `check-field-help`, unreachable-code and menu audit (v1452) pass.
- **Done** = all of the above green, owner has run the SQL, sandbox pass for both providers recorded in the plan review.

## f) Out of scope

- Sending supplier invoices, purchase orders or expense claims to the ledger (A2).
- Full two-way sync: pushing Nidus edits of contacts, accounts or sent documents; pulling invoices created in the ledger (A1).
- Other live providers beyond Xero and Sage (file export covers them); ready-made per-product file layouts (A9).
- Planner edition (programme D4).
- Tax filing, general ledger, accrual / percentage-complete revenue (v1353 D14).
- Commitments or accruals read from the ledger (only posted actual spend, A7).

## g) Further notes

- **Owner actions before the gate:** register a developer app with Xero and with Sage (redirect URL to the Accounting connect callback), put their client ids / secrets in Edge Function secrets, create a Xero demo organisation and a Sage trial business, connect both once in Platform, switch `module.accounting_export` on in Admin.
- Provider terms: both providers rate-limit per connection; the adapters queue and back off through the job catalogue rather than sending in bursts.
- Because sends are converted to the organisation currency (A11), the ledger's customer balance is in the organisation currency; the file export keeps the invoice currency beside it for reconciliation.
- Rule 53 still holds: only Approved and then Issued invoices reach the ledger; Drafts never do.
- Existing accounting CSV callers (`accountingBundle`, `accountingCsv`) are replaced, not kept beside the new file (rule 78 — delete, don't orphan).
