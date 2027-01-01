/**
 * v1374 — Accounting export: server calls (SQL v1751) and pure helpers, shared by Platform and Simulator.
 * Every call takes the app's database client (useAppConfig().db): platformDb calls public.ae_*, simDb calls sim.ae_*.
 * The functions answer { ok: false, reason } instead of raising; `unwrap` turns that into an Error with a plain message.
 * The file export (A9) is built here: one line per invoice / credit-note line, with a legend in every format (rule 71).
 */
import { withTimeout } from '../utils/asyncUtils.js'

const RPC_TIMEOUT_MS = 30000
export const MODULE_CODE = 'accounting_export'

export const REASON_TEXT = {
  not_signed_in: 'Please sign in again.',
  no_organisation: 'Join or create an organisation first.',
  module_off: 'Accounting export is not switched on for your organisation.',
  not_allowed: 'Only a PMO admin or Finance can manage accounting.',
  not_allowed_project: 'Only the project manager or Finance can change the project ledger.',
  not_found: 'This item could not be found, or you cannot see it.',
  name_invalid: 'Enter a name of up to 120 characters.',
  name_taken: 'Another connection already has this name.',
  provider_invalid: 'Choose Xero, Sage or File export.',
  provider_no_sign_in: 'This connection does not sign in to a ledger.',
  practice_fixed: 'The practice ledger cannot be removed.',
  connection_unknown: 'Choose one of your ledger connections.',
  connection_removed: 'This ledger connection was removed.',
  connection_needs_reconnect: 'The ledger connection needs reconnecting. Reconnect it on the Connections tab.',
  mapping_incomplete: 'The mapping for this ledger is not complete. Finish it on the Mapping tab first.',
  not_failed: 'Only failed records can be sent again.',
  value_invalid: 'Check the values entered.',
  tax_code_unknown: 'Choose one of your tax codes.',
  code_too_long: 'Keep the code to 120 characters.',
  code_not_in_ledger: 'This code is not in the ledger. Refresh the ledger lists or choose another.',
  tracking_too_long: 'Keep the tracking code to 200 characters.',
  tracking_unknown: 'Choose a tracking code from the practice ledger.',
  contact_required: 'Choose the ledger contact.',
  file_no_reads: 'A file export connection does not read from a ledger.',
  no_ledger: 'This project has no ledger connection.',
  dates_invalid: 'Check the dates: the end cannot be before the start.',
  range_too_long: 'Choose a range of two years or less.',
  format_invalid: 'Choose CSV, Excel or JSON.',
  project_unknown: 'Choose one of your projects.',
  nothing_to_export: 'There is nothing new to export for these dates. Tick "Include already exported" to export them again.',
  hours_invalid: 'Payments can be read every 1 to 24 hours.',
  hour_invalid: 'Choose an hour between 0 and 23.',
  not_an_invoice: 'Payments can be recorded against invoices only.',
  amount_invalid: 'Enter an amount above zero.',
  amount_too_high: 'The payment is more than what is still owed.',
  account_required: 'Choose the cost account.',
  description_too_long: 'Keep the description to 500 characters.',
  state_invalid: 'The sign-in link is not valid any more. Start again from Connections.',
  token_missing: 'The ledger did not return a sign-in. Start again from Connections.',
  ledger_refused_sign_in: 'The ledger refused the sign-in. Reconnect it on the Connections tab.',
  ledger_unavailable: 'The ledger is not answering just now. Try again in a few minutes.',
  ledger_refused: 'The ledger refused the request.',
}

export function reasonText(reason) {
  return REASON_TEXT[reason] || 'Something went wrong. Please try again.'
}

/** Throws a plain Error for { ok: false } answers; returns the answer otherwise. */
export function unwrap(result) {
  if (result && result.ok === false) {
    throw Object.assign(new Error(reasonText(result.reason)), { reason: result.reason, result })
  }
  return result
}

/**
 * Database guards on ledger-owned payments and actual costs raise "BILLING_LEDGER: …" / "COST_LEDGER: …".
 * Answers the plain sentence after the prefix, or null for any other error.
 */
export function ledgerGuardText(error) {
  const text = String(error?.message || error || '')
  const m = text.match(/(?:BILLING_LEDGER|COST_LEDGER):\s*(.+)$/s)
  return m ? m[1].trim() : null
}

async function rpc(db, fn, args = {}) {
  const { data, error } = await withTimeout(db.rpc(fn, args), RPC_TIMEOUT_MS, `${fn} took too long`)
  if (error) throw Object.assign(new Error(ledgerGuardText(error) || error.message || 'Request failed'), { code: error.code, details: error })
  return unwrap(data)
}

// ── Accounting page ──────────────────────────────────────────────────────────
export const getOverview = (db) => rpc(db, 'ae_overview')
export const getRecords = (db, status = null) => rpc(db, 'ae_records', { p_status: status || null })
export const retryRecord = (db, id) => rpc(db, 'ae_record_retry', { p_record: id })
export const removeConnection = (db, id) => rpc(db, 'ae_connection_remove', { p_connection: id })
export const saveConnection = (db, { id = null, name, provider = null, isDefault = null }) =>
  rpc(db, 'ae_connection_save', { p_id: id, p_name: name, p_provider: provider, p_is_default: isDefault })
export const refreshNow = (db, id) => rpc(db, 'ae_refresh_now', { p_connection: id })
export const saveSettings = (db, paymentReadHours, spendReadHour) =>
  rpc(db, 'ae_settings_save', { p_payment_read_hours: Number(paymentReadHours), p_spend_read_hour: Number(spendReadHour) })

// Mapping (A3)
export const getMapping = (db, connectionId) => rpc(db, 'ae_mapping_get', { p_connection: connectionId })
export const saveMapping = (db, connectionId, items) => rpc(db, 'ae_mapping_save', { p_connection: connectionId, p_items: items })

// Project ledger section (A3, A6a)
export const getProjectLedger = (db, projectId) => rpc(db, 'ae_project_ledger_get', { p_project: projectId })
export const saveProjectLedger = (db, projectId, { connectionId, trackingCode, revenueOverride }) =>
  rpc(db, 'ae_project_ledger_save', {
    p_project: projectId, p_connection: connectionId || null, p_tracking: trackingCode || null, p_override: revenueOverride || null,
  })
export const refreshProject = (db, projectId) => rpc(db, 'ae_project_refresh', { p_project: projectId })
export const getActualsInfo = (db, projectId) => rpc(db, 'ae_project_actuals_info', { p_project: projectId })

// Client ledger contact (A5)
export const getClientLedger = (db, clientId) => rpc(db, 'ae_client_ledger_get', { p_client: clientId })
export const linkClientContact = (db, clientId, connectionId, contactId, contactName) =>
  rpc(db, 'ae_client_ledger_link', { p_client: clientId, p_connection: connectionId, p_contact_id: contactId, p_contact_name: contactName || null })

// Invoice ledger status (A8)
export const getInvoiceLedger = (db, invoiceId) => rpc(db, 'ae_invoice_ledger', { p_invoice: invoiceId })

// File export (A9)
export const createExport = (db, { from, to, projectId = null, includeExported = false, format }) =>
  rpc(db, 'ae_export', { p_from: from, p_to: to, p_project: projectId || null, p_include_exported: !!includeExported, p_format: format })
export const getExportBatches = (db) => rpc(db, 'ae_export_batches')
export const getExportBatchRows = (db, id) => rpc(db, 'ae_export_batch_rows', { p_batch: id })

// Simulator practice ledger (A10)
export const getPractice = (db) => rpc(db, 'ae_practice_overview')
export const addPracticeContact = (db, name) => rpc(db, 'ae_practice_contact_add', { p_name: name })
export const payPractice = (db, documentId, amount, date, reference) =>
  rpc(db, 'ae_practice_pay', { p_document: documentId, p_amount: Number(amount), p_date: date || null, p_reference: reference || null })
export const addPracticeSpend = (db, { trackingCode, account, date, amount, description }) =>
  rpc(db, 'ae_practice_spend_add', {
    p_tracking: trackingCode, p_account: account, p_date: date || null, p_amount: Number(amount), p_description: description || null,
  })
export const removePracticeSpend = (db, id) => rpc(db, 'ae_practice_spend_remove', { p_id: id })

// Live ledger sign-in (Platform): the ledger-connect Edge Function.
async function connectCall(db, body) {
  const { data, error } = await withTimeout(db.functions.invoke('ledger-connect', { body }), RPC_TIMEOUT_MS, 'ledger-connect took too long')
  if (error) {
    // The function answers 4xx with { reason } in its body; supabase-js keeps the response on error.context.
    let payload = null
    try { payload = await error.context?.json?.() } catch { payload = null }
    if (payload?.reason) unwrap({ ok: false, reason: payload.reason })
    throw new Error(error.message || 'Request failed')
  }
  return unwrap(data)
}
export const startSignIn = (db, connectionId) => connectCall(db, { action: 'start', connection_id: connectionId })
export const finishSignIn = (db, code, state) => connectCall(db, { action: 'callback', code, state })
export const refreshLists = (db, connectionId) => connectCall(db, { action: 'lists', connection_id: connectionId })

// ── Labels ───────────────────────────────────────────────────────────────────
export const PROVIDER_LABELS = { xero: 'Xero', sage_bca: 'Sage Business Cloud Accounting', file: 'File export', practice: 'Practice ledger' }
export const CONNECTION_STATUS = { pending: 'Not signed in yet', connected: 'Connected', needs_reconnect: 'Needs reconnecting', removed: 'Removed' }
export const CONNECTION_TONES = { pending: 'amber', connected: 'green', needs_reconnect: 'red', removed: 'grey' }
export const RECORD_STATUS = { waiting: 'Waiting', sent: 'Sent', failed: 'Failed' }
export const RECORD_TONES = { waiting: 'amber', sent: 'green', failed: 'red' }
export const RECORD_KINDS = { invoice: 'Invoice', credit_note: 'Credit note', journal: 'Journal' }
export const LIVE_PROVIDERS = ['xero', 'sage_bca']

export const providerLabel = (p) => PROVIDER_LABELS[p] || p || '—'
export const isLive = (p) => LIVE_PROVIDERS.includes(p)

/** Accounting page path per app, with an optional tab. */
export function accountingPath(app, tab) {
  const base = app === 'simulator' ? '/simulator/billing/accounting' : '/platform/billing/accounting'
  return tab ? `${base}?tab=${encodeURIComponent(tab)}` : base
}

/** Groups the mapping page's server answer into the rows the form shows: [{ kind, key, label, code }]. */
export function mappingRows(mapping) {
  if (!mapping) return []
  const saved = new Map((mapping.mappings || []).map((m) => [`${m.kind}|${m.key}`, m.code]))
  const rows = []
  for (const t of mapping.tax_codes || []) {
    rows.push({ kind: 'tax_code', key: t.id, label: `Tax code ${t.code} — ${t.label}` })
  }
  rows.push({ kind: 'tax_code', key: 'none', label: 'Lines without a tax code' })
  for (const [key, label] of [['time', 'Time lines'], ['expense', 'Expense lines'], ['schedule', 'Fixed fee and milestone lines'], ['manual', 'Manual lines']]) {
    rows.push({ kind: 'line_type', key, label })
  }
  if (mapping.has_internal) {
    rows.push({ kind: 'journal_debit', key: 'journal', label: 'Internal recharges — account to debit' })
    rows.push({ kind: 'journal_credit', key: 'journal', label: 'Internal recharges — account to credit' })
  }
  return rows.map((r) => ({ ...r, code: saved.get(`${r.kind}|${r.key}`) || '' }))
}

/** The ledger list a mapping row picks from: tax rates for tax codes, accounts for the rest. */
export function mappingOptions(mapping, kind) {
  const listKind = kind === 'tax_code' ? 'tax_rate' : 'account'
  return (mapping?.lists || []).filter((l) => l.list_kind === listKind || l.kind === listKind)
    .map((l) => ({ value: l.code, label: l.name && l.name !== l.code ? `${l.code} — ${l.name}` : l.code }))
}

/** Only the rows whose code changed: [{ kind, key, code }] (empty code clears). */
export function mappingChanges(before, after) {
  const old = new Map(before.map((r) => [`${r.kind}|${r.key}`, r.code || '']))
  return after.filter((r) => (old.get(`${r.kind}|${r.key}`) ?? '') !== (r.code || '').trim())
    .map((r) => ({ kind: r.kind, key: r.key, code: (r.code || '').trim() }))
}

// ── File export (A9, rule 71) ────────────────────────────────────────────────
export const FILE_COLUMNS = [
  { field: 'row_type', required: 'Yes', type: 'text', max: '20', allowed: 'invoice_line, credit_line, journal_line', notes: 'journal_line is an internal recharge' },
  { field: 'document_type', required: 'Yes', type: 'text', max: '20', allowed: 'invoice, credit_note, journal', notes: '' },
  { field: 'document_reference', required: 'Yes', type: 'text', max: '40', allowed: '', notes: 'The invoice or credit note number in Nidus' },
  { field: 'document_date', required: 'Yes', type: 'date', max: '10', allowed: 'YYYY-MM-DD', notes: '' },
  { field: 'due_date', required: 'No', type: 'date', max: '10', allowed: 'YYYY-MM-DD', notes: 'Invoices only' },
  { field: 'client', required: 'Yes', type: 'text', max: '200', allowed: '', notes: 'The ledger contact name' },
  { field: 'client_reference', required: 'No', type: 'text', max: '40', allowed: '', notes: 'The client id in Nidus' },
  { field: 'project_code', required: 'No', type: 'text', max: '40', allowed: '', notes: '' },
  { field: 'tracking_code', required: 'No', type: 'text', max: '200', allowed: '', notes: 'The project tracking code set in Project billing' },
  { field: 'description', required: 'No', type: 'text', max: '500', allowed: '', notes: '' },
  { field: 'line_type', required: 'Yes', type: 'text', max: '20', allowed: 'time, expense, schedule, manual', notes: '' },
  { field: 'quantity', required: 'No', type: 'number', max: '18,4', allowed: '', notes: '' },
  { field: 'unit', required: 'No', type: 'text', max: '20', allowed: '', notes: '' },
  { field: 'unit_price', required: 'No', type: 'number', max: '18,4', allowed: '', notes: 'In the invoice currency' },
  { field: 'debit_credit', required: 'No', type: 'text', max: '6', allowed: 'debit, credit', notes: 'Journal lines only' },
  { field: 'account_code', required: 'No', type: 'text', max: '120', allowed: '', notes: 'From the mapping; blank when not mapped' },
  { field: 'tax_code', required: 'No', type: 'text', max: '20', allowed: '', notes: 'The Nidus tax code' },
  { field: 'ledger_tax_code', required: 'No', type: 'text', max: '120', allowed: '', notes: 'From the mapping' },
  { field: 'currency', required: 'Yes', type: 'text', max: '3', allowed: 'ISO code', notes: 'Invoice currency' },
  { field: 'net', required: 'Yes', type: 'number', max: '18,2', allowed: '', notes: 'Negative for credit notes' },
  { field: 'tax', required: 'Yes', type: 'number', max: '18,2', allowed: '', notes: 'Zero for journal lines' },
  { field: 'gross', required: 'Yes', type: 'number', max: '18,2', allowed: '', notes: '' },
  { field: 'exchange_rate', required: 'Yes', type: 'number', max: '18,6', allowed: '', notes: 'Stored on the invoice when it was issued' },
  { field: 'org_currency', required: 'Yes', type: 'text', max: '3', allowed: 'ISO code', notes: 'Organisation currency' },
  { field: 'net_org', required: 'Yes', type: 'number', max: '18,2', allowed: '', notes: 'In the organisation currency' },
  { field: 'tax_org', required: 'Yes', type: 'number', max: '18,2', allowed: '', notes: 'In the organisation currency' },
  { field: 'gross_org', required: 'Yes', type: 'number', max: '18,2', allowed: '', notes: 'In the organisation currency' },
]
const FIELDS = FILE_COLUMNS.map((c) => c.field)

function csvCell(v) {
  const s = v == null ? '' : String(v)
  return /[",\n\r]/.test(s) || s.startsWith('#') ? `"${s.replace(/"/g, '""')}"` : s
}

export function exportCsv(rows) {
  const legend = ['# DATA DICTIONARY', ...FILE_COLUMNS.map((d) => `# ${d.field} | required ${d.required} | ${d.type} | max ${d.max} | ${d.allowed} | ${d.notes}`), '#']
  const body = (rows || []).map((r) => FIELDS.map((f) => csvCell(r[f])).join(','))
  return [...legend, FIELDS.join(','), ...body].join('\n')
}

export function exportJson(rows, meta = {}) {
  return JSON.stringify({ ...meta, DATA_DICTIONARY: FILE_COLUMNS, rows: (rows || []).map((r) => Object.fromEntries(FIELDS.map((f) => [f, r[f] ?? null]))) }, null, 2)
}

export const EXPORT_INSTRUCTIONS = [
  'One row per invoice or credit-note line. Internal recharges are journal lines: a debit and a credit row per line.',
  'Credit notes have negative amounts. Journal lines carry no tax.',
  'Amounts are in the invoice currency; the _org columns are in the organisation currency at the stored rate.',
  'Account and tax codes come from the Mapping tab; they are blank when the mapping is not set.',
]

/** Builds the export file as a Blob. xlsx is loaded only when Excel is chosen. */
export async function buildExportBlob(format, rows, meta = {}) {
  if (format === 'csv') return new Blob([exportCsv(rows)], { type: 'text/csv' })
  if (format === 'json') return new Blob([exportJson(rows, meta)], { type: 'application/json' })
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Instructions'], ...EXPORT_INSTRUCTIONS.map((t) => [t])]), 'Instructions')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(FILE_COLUMNS), 'Legend')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((rows || []).map((r) => Object.fromEntries(FIELDS.map((f) => [f, r[f] ?? '']))), { header: FIELDS }), 'Data')
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

export const EXPORT_EXTENSIONS = { csv: 'csv', xlsx: 'xlsx', json: 'json' }
export const exportFileName = (reference, format) => `accounting-${reference || 'export'}.${EXPORT_EXTENSIONS[format] || format}`
