/**
 * v1374 — Xero adapter (Accounting API 2.0). Amounts are sent in the organisation currency (A11): one line per
 * Nidus line, quantity 1, exclusive of tax, with the tax worked out by Nidus. Tracking codes are stored as
 * "<category>: <option>" so a line can carry Xero's Tracking [{ Name, Option }].
 * Xero's Idempotency-Key header (the record id) stops a retried send creating a second document.
 */
import { LedgerError, request } from './http.js'

export const API = 'https://api.xero.com/api.xro/2.0'
const PAGE = 100
const MAX_PAGES = 50

const call = (fetchFn, conn, path, opts = {}) =>
  request(fetchFn, `${API}${path}`, { ...opts, token: conn.token, headers: { 'xero-tenant-id': conn.orgId, ...(opts.headers || {}) } })

export function splitTracking(code) {
  const text = String(code || '')
  const at = text.indexOf(': ')
  return at > 0 ? { Name: text.slice(0, at), Option: text.slice(at + 2) } : null
}

/** "/Date(1767225600000+0000)/" or "2027-01-01T00:00:00" → "2027-01-01". */
export function xeroDate(value) {
  const text = String(value || '')
  const ms = text.match(/\/Date\((-?\d+)/)
  if (ms) return new Date(Number(ms[1])).toISOString().slice(0, 10)
  return text.slice(0, 10) || null
}

const quote = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')

export async function organisation(conn, fetchFn) {
  const tenants = await request(fetchFn, 'https://api.xero.com/connections', { token: conn.token })
  const tenant = (Array.isArray(tenants) ? tenants : []).find((t) => t.tenantType === 'ORGANISATION') || (tenants || [])[0]
  if (!tenant) throw new LedgerError('refused', 'No Xero organisation was shared with Project Nidus')
  const org = await call(fetchFn, { ...conn, orgId: tenant.tenantId }, '/Organisation')
  return {
    ledger_org_id: tenant.tenantId,
    ledger_org_name: org?.Organisations?.[0]?.Name || tenant.tenantName || null,
    base_currency: org?.Organisations?.[0]?.BaseCurrency || null,
  }
}

export async function lists(conn, fetchFn) {
  const out = []
  const accounts = await call(fetchFn, conn, '/Accounts?where=Status=="ACTIVE"')
  for (const a of accounts?.Accounts || []) {
    if (a.Code) out.push({ kind: 'account', code: a.Code, name: `${a.Code} ${a.Name}`, extra: { type: a.Type, class: a.Class } })
  }
  const rates = await call(fetchFn, conn, '/TaxRates')
  for (const r of rates?.TaxRates || []) {
    if (r.Status === 'ACTIVE' || !r.Status) out.push({ kind: 'tax_rate', code: r.TaxType, name: r.Name, extra: { rate: r.EffectiveRate } })
  }
  const tracking = await call(fetchFn, conn, '/TrackingCategories')
  for (const c of tracking?.TrackingCategories || []) {
    for (const o of c.Options || []) {
      if (o.Status && o.Status !== 'ACTIVE') continue
      const code = `${c.Name}: ${o.Name}`
      out.push({ kind: 'tracking', code, name: code, extra: { category_id: c.TrackingCategoryID, option_id: o.TrackingOptionID } })
    }
  }
  return out
}

export async function findContacts(conn, name, fetchFn) {
  const data = await call(fetchFn, conn, `/Contacts?where=${encodeURIComponent(`Name=="${quote(name)}"`)}`)
  const want = String(name).trim().toLowerCase()
  return (data?.Contacts || [])
    .filter((c) => c.ContactStatus !== 'ARCHIVED' && String(c.Name || '').trim().toLowerCase() === want)
    .map((c) => ({ id: c.ContactID, name: c.Name }))
}

export async function createContact(conn, client, fetchFn) {
  const body = { Contacts: [{ Name: client.name, ...(client.tax_number ? { TaxNumber: client.tax_number } : {}) }] }
  const data = await call(fetchFn, conn, '/Contacts', { method: 'POST', json: body })
  const c = data?.Contacts?.[0]
  if (!c?.ContactID) throw new LedgerError('retry', 'Xero did not return the new contact')
  return { id: c.ContactID, name: c.Name }
}

const trackingOf = (line) => {
  const t = splitTracking(line.tracking_code)
  return t ? [t] : undefined
}

export async function sendDocument(conn, ctxData, contactId, fetchFn) {
  const doc = ctxData.document
  const headers = { 'Idempotency-Key': ctxData.record_id }
  if (ctxData.record_kind === 'journal') {
    const lines = []
    for (const l of doc.lines) {
      const tracking = trackingOf(l)
      lines.push({ LineAmount: Number(l.amount), AccountCode: l.debit_code, Description: l.description, Tracking: tracking })
      lines.push({ LineAmount: -Number(l.amount), AccountCode: l.credit_code, Description: l.description, Tracking: tracking })
    }
    const data = await call(fetchFn, conn, '/ManualJournals', {
      method: 'POST', headers,
      json: { ManualJournals: [{ Narration: doc.narration || doc.reference, Date: doc.date, Status: 'POSTED', LineAmountTypes: 'NoTax', JournalLines: lines }] },
    })
    const j = data?.ManualJournals?.[0]
    if (!j?.ManualJournalID) throw new LedgerError('retry', 'Xero did not return the journal')
    return { id: j.ManualJournalID, number: doc.reference }
  }
  const lineItems = doc.lines.map((l) => ({
    Description: l.description, Quantity: 1, UnitAmount: Number(l.amount), TaxAmount: Number(l.tax_amount),
    AccountCode: l.account_code, TaxType: l.tax_code, Tracking: trackingOf(l),
  }))
  if (ctxData.record_kind === 'credit_note') {
    const data = await call(fetchFn, conn, '/CreditNotes', {
      method: 'POST', headers,
      json: { CreditNotes: [{ Type: 'ACCRECCREDIT', Contact: { ContactID: contactId }, Date: doc.date, CurrencyCode: doc.currency,
                              Reference: doc.reference, LineAmountTypes: 'Exclusive', Status: 'AUTHORISED', LineItems: lineItems }] },
    })
    const c = data?.CreditNotes?.[0]
    if (!c?.CreditNoteID) throw new LedgerError('retry', 'Xero did not return the credit note')
    return { id: c.CreditNoteID, number: c.CreditNoteNumber || doc.reference }
  }
  const data = await call(fetchFn, conn, '/Invoices', {
    method: 'POST', headers,
    json: { Invoices: [{ Type: 'ACCREC', Contact: { ContactID: contactId }, Date: doc.date, DueDate: doc.due_date || doc.date,
                         CurrencyCode: doc.currency, Reference: doc.reference, LineAmountTypes: 'Exclusive', Status: 'AUTHORISED',
                         LineItems: lineItems }] },
  })
  const inv = data?.Invoices?.[0]
  if (!inv?.InvoiceID) throw new LedgerError('retry', 'Xero did not return the invoice')
  return { id: inv.InvoiceID, number: inv.InvoiceNumber || doc.reference }
}

/** Payments on the invoices Nidus sent (A8), in the invoice currency (= organisation currency). */
export async function readPayments(conn, invoices, _since, fetchFn) {
  const ids = [...new Set((invoices || []).map((i) => i.ledger_document_id).filter(Boolean))]
  const out = []
  for (let i = 0; i < ids.length; i += 40) {
    const data = await call(fetchFn, conn, `/Invoices?IDs=${ids.slice(i, i + 40).join(',')}`)
    for (const inv of data?.Invoices || []) {
      for (const p of inv.Payments || []) {
        if (p.Status === 'DELETED' || !(Number(p.Amount) > 0)) continue
        out.push({ ledger_document_id: inv.InvoiceID, ledger_payment_id: p.PaymentID, amount: Number(p.Amount),
                   paid_on: xeroDate(p.Date), reference: p.Reference || null })
      }
    }
  }
  return out
}

const sinceFilter = (since) => {
  const [y, m, d] = String(since).slice(0, 10).split('-').map(Number)
  return `Date>=DateTime(${y},${m},${d})`
}

/** Spend tagged with the projects' tracking codes (A7): supplier bills and spend money, lines net of tax. */
export async function readSpend(conn, trackingCodes, since, fetchFn) {
  const wanted = new Set(trackingCodes || [])
  const items = []
  let complete = true
  const take = (doc, lines, idField, lineType) => {
    const rate = Number(doc.CurrencyRate) > 0 ? Number(doc.CurrencyRate) : 1
    for (const l of lines || []) {
      const tag = (l.Tracking || []).map((t) => `${t.Name}: ${t.Option}`).find((c) => wanted.has(c))
      if (!tag) continue
      const net = lineType === 'Inclusive' ? Number(l.LineAmount) - Number(l.TaxAmount || 0) : Number(l.LineAmount)
      if (!(net > 0)) continue
      items.push({ tracking_code: tag, ledger_item_id: `${doc[idField]}:${l.LineItemID}`, spent_on: xeroDate(doc.Date),
                   amount: Math.round((net / rate) * 100) / 100, account_name: l.AccountCode || 'Ledger',
                   description: l.Description || doc.Reference || null })
    }
  }
  const walk = async (path, key, idField) => {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const data = await call(fetchFn, conn, `${path}&page=${page}`)
      const docs = data?.[key] || []
      for (const d of docs) take(d, d.LineItems, idField, d.LineAmountTypes)
      if (docs.length < PAGE) return
    }
    complete = false
  }
  if (wanted.size > 0) {
    const where = encodeURIComponent(`Type=="ACCPAY" AND Status!="DRAFT" AND Status!="DELETED" AND Status!="VOIDED" AND ${sinceFilter(since)}`)
    await walk(`/Invoices?where=${where}`, 'Invoices', 'InvoiceID')
    const bank = encodeURIComponent(`Type=="SPEND" AND Status=="AUTHORISED" AND ${sinceFilter(since)}`)
    await walk(`/BankTransactions?where=${bank}`, 'BankTransactions', 'BankTransactionID')
  }
  return { items, done: complete ? [...wanted] : [] }
}
