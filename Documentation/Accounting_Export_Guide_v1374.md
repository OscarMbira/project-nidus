# Accounting export (v1374)

Add-on module 9 of the differentiator programme (v1363), module code `accounting_export`.
PRD: `projectprd/v1374_accounting_export_PRD.md`. Plan: `projectplan/v1374_accounting_export_plan.md`.

## What it does

- **Send:** when a client invoice or credit note is issued, Nidus queues it for the organisation's ledger (Xero or Sage Business Cloud Accounting). Invoices to internal clients go as journals, with no tax. Each record is sent once only. If sending fails, the record is tried again with growing waits; after the last try it is marked **Failed** so someone can look at it.
- **Read back:** every few hours Nidus reads the client payments for invoices it sent and adds them to the invoice. Once a day it reads project spend (bills and spend money) by tracking code into **Actual costs**. These rows are marked **From ledger** and can only be changed in the ledger.
- **Export a file:** one organisation-wide file (Excel, CSV or JSON) with one row per invoice or credit-note line, and a legend. Past files can be downloaded again. "Include already exported" repeats documents already in an earlier file.
- **Simulator:** a practice ledger inside the Simulator. Invoices arrive in it at once. The learner records payments, posts project spend and uses Refresh now to read them back. Nothing leaves the Simulator.

## Who uses it

| Who | What |
|---|---|
| PMO admin, Finance / Billing, Finance, account owner | The **Accounting** page (Money & Resources): connections, mapping, records, files, read times |
| Project manager | Project billing › **Ledger**: which ledger the project uses, its tracking code, an optional revenue account |
| Anyone on the project | The invoice's ledger status (Waiting / Sent / Failed, ledger number) |
| Simulator learner | The Accounting page, including the Practice ledger tab |
| Admin (super / system admin) | System › **Accounting Export**: system defaults and a health list |

## Setting up (Platform)

1. **Accounting › Connections › Add a connection.** Give it a name and choose Xero, Sage or File export. For Xero or Sage you are sent to the ledger to sign in and come back to Nidus. The first connection becomes the organisation default.
2. **Read ledger lists** (done automatically after signing in) fetches the ledger's accounts, tax rates and tracking codes.
3. **Accounting › Mapping.** Map every tax code, each line type (time, expenses, fixed fees and milestones, manual lines) and, when you have internal clients, the journal debit and credit accounts. **Nothing is sent until the mapping is complete.** A File export connection takes typed codes.
4. **Project billing › Ledger** on each project: choose a ledger (or leave the organisation default) and the project's tracking code. The tracking code is also how spend is read back into Actual costs.
5. Optional: **Accounting › Settings** changes how often payments are read (1–24 hours) and the hour spend is read each day (organisation time zone).

## Day to day

- **Records tab:** the cards show Failed, Waiting and Sent; select one to filter. A failed record shows what went wrong. Select **Send again** after fixing the cause.
- **Several ledger contacts with the client's name:** the record waits. Open the client's page and choose the right ledger contact under **Ledger contacts**; the record is sent again.
- **Reconnect banner:** when a ledger sign-in expires, a banner shows on the Accounting page and the managers get a notice. Use **Reconnect** on the Connections tab; records that failed for this reason are sent again.
- **Payments:** once an invoice is sent to a ledger, record its payments in the ledger. Manual payment entry is hidden on that invoice.
- **Actual costs:** the note at the top says when spend was last read and offers **Refresh now**. It warns when a month has both ledger and manual actual costs, so they are not counted twice.
- **Email digest:** at most one email a day to the people who manage accounting, only when something failed or needs reconnecting.

## Admin

System › Accounting Export (Admin SQL v292): the system defaults (payment read hours, spend read hour, tries before a record fails) and a health list of organisations with a ledger (connections by ledger, reconnect and not-signed-in counts, failed and waiting records, last reads). Ledger sign-ins, clients and amounts are never shown. Every change asks for a reason and is audited.

## Owner set-up (one time)

| Item | Where |
|---|---|
| `LEDGER_TOKEN_KEY` — 32 random bytes, base64. Keep a copy; tokens sealed with it cannot be read without it | Edge Function secret |
| `LEDGER_REDIRECT_URL` — `https://<platform host>/platform/billing/accounting/connected` | Edge Function secret; also the redirect URL in the Xero and Sage developer apps |
| `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET` (optional `XERO_SCOPES`) | Edge Function secrets, from the Xero developer app |
| `SAGE_CLIENT_ID`, `SAGE_CLIENT_SECRET` | Edge Function secrets, from the Sage developer app |
| Deploy `ledger-connect` and `background-job-worker` | Supabase Edge Functions |
| Switch the module on for an organisation | Admin › System › Modules (`accounting_export`) |

## SQL run order

Monorepo `SQL/v1750` → `v1751` → `v1752` → `v1753` → `v1754`, then Admin `SQL/v292_accounting_export_admin.sql`, then monorepo `v1755` (seed) and `v1756` (rolled-back tests). Then re-run `SQL/v1251_planner_table_wall.sql`, run the `v1452` menu audit query and `node e2e/tools/tenant-probe.mjs`.

## Technical notes

- Tables: `accounting_settings`, `ledger_connections`, `ledger_connection_tokens` (sealed tokens, service role only), `ledger_connect_states`, `ledger_lists`, `ledger_mappings`, `project_ledger_settings`, `client_ledger_links`, `accounting_records`, `accounting_export_batches` / `_batch_items`, plus `sim.ae_practice_*`. No client grants; pages use the `ae_*` SECURITY DEFINER functions, the worker only `public.ae_w_*`.
- Jobs (rule 80): `accounting.send` (queued on issue), `accounting.read_payments` and `accounting.read_spend` (hourly ticks that pick the connections due), `accounting.refresh` (Refresh now), `accounting.digest` (daily, organisation time).
- Sending never blocks issuing: a problem queueing a record is logged as a warning, and the invoice is still issued.
- Amounts in the file and the ledger use the rate stored on the invoice when it was issued; the `_org` columns are in the organisation currency.
- Code: `packages/shared/src/accounting/accountingService.js`, `packages/ui/src/accounting/*`, `supabase/functions/_shared/ledger/*`, `supabase/functions/ledger-connect/`, `supabase/functions/background-job-worker/handlers/accounting.*.js`.
