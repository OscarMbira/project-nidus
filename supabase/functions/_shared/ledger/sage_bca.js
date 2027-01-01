/**
 * v1374 — Sage Business Cloud Accounting adapter (API v3.1, plan decision 3). Amounts in the business's base
 * currency (= organisation currency, A11). List codes are Sage ids (ledger accounts, tax rates, analysis type
 * categories); their names are what people see. Tracking uses analysis type categories.
 */
import { LedgerError, request } from './http.js'

export const API = 'https://api.accounting.sage.com/v3.1'
const MAX_PAGES = 20

const call = (fetchFn, conn, path, opts = {}) =>
  request(fetchFn, path.startsWith('http') ? path : `${API}${path}`,
    { ...opts, token: conn.token, headers: conn.orgId ? { 'X-Business': conn.orgId, ...(opts.headers || {}) } : (opts.headers || {}) })

async function all(fetchFn, conn, path) {
  const out = []
  let next = path
  for (let i = 0; next && i < MAX_PAGES; i += 1) {
    const data = await call(fetchFn, conn, next)
    out.push(...(data?.$items || []))
    next = data?.$next || null
  }
  return { items: out, complete: !next }
}

export async function organisation(conn, fetchFn) {
  const businesses = await call(fetchFn, conn, '/businesses')
  const list = Array.isArray(businesses) ? businesses : businesses?.$items || []
  const biz = list.find((b) => b.is_lead) || list[0]
  if (!biz) throw new LedgerError('refused', 'No Sage business was shared with Project Nidus')
  const settings = await call(fetchFn, { ...conn, orgId: biz.id }, '/financial_settings')
  return { ledger_org_id: biz.id, ledger_org_name: biz.name || biz.displayed_as || null, base_currency: settings?.base_currency?.id || null }
}

export async function lists(conn, fetchFn) {
  const out = []
  const accounts = await all(fetchFn, conn, '/ledger_accounts?items_per_page=200&attributes=nominal_code,visible_in_sales,visible_in_journals')
  for (const a of accounts.items) out.push({ kind: 'account', code: a.id, name: a.displayed_as, extra: { nominal_code: a.nominal_code } })
  const rates = await all(fetchFn, conn, '/tax_rates?items_per_page=200')
  for (const r of rates.items) out.push({ kind: 'tax_rate', code: r.id, name: r.displayed_as })
  const types = await all(fetchFn, conn, '/analysis_types?items_per_page=200&attributes=analysis_type_categories')
  for (const t of types.items) {
    for (const c of t.analysis_type_categories || []) {
      out.push({ kind: 'tracking', code: c.id, name: `${t.displayed_as}: ${c.displayed_as}`, extra: { analysis_type_id: t.id } })
    }
  }
  return out
}

export async function findContacts(conn, name, fetchFn) {
  const data = await call(fetchFn, conn, `/contacts?contact_type_id=CUSTOMER&search=${encodeURIComponent(name)}&items_per_page=50`)
  const want = String(name).trim().toLowerCase()
  return (data?.$items || [])
    .filter((c) => String(c.displayed_as || c.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase() === want
                || String(c.name || '').trim().toLowerCase() === want)
    .map((c) => ({ id: c.id, name: c.name || c.displayed_as }))
}

export async function createContact(conn, client, fetchFn) {
  const data = await call(fetchFn, conn, '/contacts', {
    method: 'POST',
    json: { contact: { name: client.name, contact_type_ids: ['CUSTOMER'], ...(client.tax_number ? { tax_number: client.tax_number } : {}) } },
  })
  if (!data?.id) throw new LedgerError('retry', 'Sage did not return the new contact')
  return { id: data.id, name: data.name || client.name }
}

const analysisOf = (line) => (line.tracking_code ? [{ id: line.tracking_code }] : undefined)

export async function sendDocument(conn, ctxData, contactId, fetchFn) {
  const doc = ctxData.document
  if (ctxData.record_kind === 'journal') {
    const lines = []
    for (const l of doc.lines) {
      lines.push({ ledger_account_id: l.debit_code, debit: Number(l.amount), credit: 0, details: l.description })
      lines.push({ ledger_account_id: l.credit_code, debit: 0, credit: Number(l.amount), details: l.description })
    }
    const data = await call(fetchFn, conn, '/journals', {
      method: 'POST', json: { journal: { date: doc.date, reference: doc.reference, description: doc.narration || doc.reference, journal_lines: lines } },
    })
    if (!data?.id) throw new LedgerError('retry', 'Sage did not return the journal')
    return { id: data.id, number: data.reference || doc.reference }
  }
  const lines = doc.lines.map((l) => ({
    description: l.description, quantity: 1, unit_price: Number(l.amount), ledger_account_id: l.account_code,
    tax_rate_id: l.tax_code, tax_amount: Number(l.tax_amount), analysis_type_categories: analysisOf(l),
  }))
  if (ctxData.record_kind === 'credit_note') {
    const data = await call(fetchFn, conn, '/sales_credit_notes', {
      method: 'POST',
      json: { sales_credit_note: { contact_id: contactId, date: doc.date, reference: doc.reference,
                                   ...(doc.original_ledger_id ? { original_invoice_id: doc.original_ledger_id } : {}),
                                   credit_note_lines: lines } },
    })
    if (!data?.id) throw new LedgerError('retry', 'Sage did not return the credit note')
    return { id: data.id, number: data.credit_note_number || doc.reference }
  }
  const data = await call(fetchFn, conn, '/sales_invoices', {
    method: 'POST',
    json: { sales_invoice: { contact_id: contactId, date: doc.date, due_date: doc.due_date || doc.date, reference: doc.reference, invoice_lines: lines } },
  })
  if (!data?.id) throw new LedgerError('retry', 'Sage did not return the invoice')
  return { id: data.id, number: data.invoice_number || doc.reference }
}

/** Customer receipts allocated to the invoices Nidus sent (A8). */
export async function readPayments(conn, invoices, since, fetchFn) {
  const ids = new Set((invoices || []).map((i) => i.ledger_document_id).filter(Boolean))
  if (ids.size === 0) return []
  const { items } = await all(fetchFn, conn,
    `/contact_payments?transaction_type_id=CUSTOMER_RECEIPT&from_date=${String(since).slice(0, 10)}&items_per_page=200&attributes=date,reference,allocated_artefacts`)
  const out = []
  for (const p of items) {
    for (const a of p.allocated_artefacts || []) {
      const docId = a.artefact?.id
      if (!ids.has(docId) || !(Number(a.amount) > 0)) continue
      out.push({ ledger_document_id: docId, ledger_payment_id: `${p.id}:${a.id || docId}`, amount: Number(a.amount),
                 paid_on: String(p.date || '').slice(0, 10) || null, reference: p.reference || null })
    }
  }
  return out
}

/** Supplier invoices and other payments tagged with the projects' analysis categories (A7), net, base currency. */
export async function readSpend(conn, trackingCodes, since, fetchFn) {
  const wanted = new Set(trackingCodes || [])
  const items = []
  let complete = true
  const take = (doc, lines) => {
    for (const l of lines || []) {
      const tag = (l.analysis_type_categories || []).map((c) => c.id).find((id) => wanted.has(id))
      if (!tag) continue
      const net = Number(l.base_currency_net_amount ?? l.net_amount)
      if (!(net > 0)) continue
      items.push({ tracking_code: tag, ledger_item_id: `${doc.id}:${l.id}`, spent_on: String(doc.date || '').slice(0, 10) || null,
                   amount: Math.round(net * 100) / 100, account_name: l.ledger_account?.displayed_as || 'Ledger',
                   description: l.description || doc.reference || null })
    }
  }
  if (wanted.size > 0) {
    const from = String(since).slice(0, 10)
    const bills = await all(fetchFn, conn, `/purchase_invoices?from_date=${from}&items_per_page=200&attributes=date,reference,invoice_lines`)
    for (const d of bills.items) take(d, d.invoice_lines)
    const other = await all(fetchFn, conn, `/other_payments?transaction_type_id=OTHER_PAYMENT&from_date=${from}&items_per_page=200&attributes=date,reference,payment_lines`)
    for (const d of other.items) take(d, d.payment_lines)
    complete = bills.complete && other.complete
  }
  return { items, done: complete ? [...wanted] : [] }
}
