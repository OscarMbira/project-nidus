/* global Buffer, URL */
/** v1374 — ledger adapters, sealed tokens, send / read jobs and ledger-connect (mocked ledgers, A15). */
import { describe, expect, it, vi } from 'vitest'
import { open, seal } from '../tokenBox.js'
import * as xero from '../xero.js'
import * as sage from '../sage_bca.js'
import { LedgerError, kindForStatus } from '../http.js'
import { access, readMany, sendRecord } from '../ledgerJob.js'
import { handleLedgerConnect } from '../connect.js'

const KEY = Buffer.from(new Uint8Array(32).map((_, i) => i + 1)).toString('base64')
const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, text: async () => (data === undefined ? '' : JSON.stringify(data)) })
const ENV = {
  LEDGER_TOKEN_KEY: KEY, LEDGER_REDIRECT_URL: 'https://platform.company.example/platform/billing/accounting/connected',
  XERO_CLIENT_ID: 'xid', XERO_CLIENT_SECRET: 'xsecret', SAGE_CLIENT_ID: 'sid', SAGE_CLIENT_SECRET: 'ssecret',
}
const env = (name) => ENV[name]

const DOC_CTX = {
  schema: 'public', record_id: 'rec-1', record_kind: 'invoice', source_kind: 'invoice', attempts: 0, max_retries: 5,
  connection: { id: 'conn-1', provider: 'xero', ledger_org_id: 'tenant-1' },
  document: {
    reference: 'INV-0001', date: '2027-01-05', due_date: '2027-02-04', currency: 'GBP',
    lines: [{ description: 'Consulting (10 hour at 100.00 EUR)', quantity: 1, amount: 860, tax_amount: 172, account_code: '4000', tax_code: 'OUTPUT2', tracking_code: 'Project: PRJ-1' }],
  },
  client: { id: 'c1', name: 'Example Freight Ltd', tax_number: null, link: null },
}

describe('tokenBox', () => {
  it('seals and opens, and refuses a wrong-sized key', async () => {
    const box = await seal({ access_token: 'a', refresh_token: 'r' }, KEY)
    expect(box.startsWith('v1.')).toBe(true)
    expect(box).not.toContain('refresh')
    expect(await open(box, KEY)).toEqual({ access_token: 'a', refresh_token: 'r' })
    await expect(seal({}, Buffer.from('short').toString('base64'))).rejects.toThrow('32 bytes')
    await expect(seal({}, undefined)).rejects.toThrow('LEDGER_TOKEN_KEY is not set')
  })
})

describe('http kinds', () => {
  it('maps statuses to what the job should do', () => {
    expect(kindForStatus(401)).toBe('auth')
    expect(kindForStatus(429)).toBe('retry')
    expect(kindForStatus(503)).toBe('retry')
    expect(kindForStatus(400)).toBe('refused')
  })
})

describe('xero adapter', () => {
  it('sends an invoice in organisation currency with tax, tracking and an idempotency key', async () => {
    const fetch = vi.fn(async () => reply(200, { Invoices: [{ InvoiceID: 'X-1', InvoiceNumber: 'INV-0099' }] }))
    const out = await xero.sendDocument({ token: 't', orgId: 'tenant-1' }, DOC_CTX, 'contact-1', fetch)
    expect(out).toEqual({ id: 'X-1', number: 'INV-0099' })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(`${xero.API}/Invoices`)
    expect(init.headers['xero-tenant-id']).toBe('tenant-1')
    expect(init.headers['Idempotency-Key']).toBe('rec-1')
    const inv = JSON.parse(init.body).Invoices[0]
    expect(inv).toMatchObject({ Type: 'ACCREC', CurrencyCode: 'GBP', Reference: 'INV-0001', Contact: { ContactID: 'contact-1' } })
    expect(inv.LineItems[0]).toMatchObject({ Quantity: 1, UnitAmount: 860, TaxAmount: 172, AccountCode: '4000', TaxType: 'OUTPUT2',
                                             Tracking: [{ Name: 'Project', Option: 'PRJ-1' }] })
  })

  it('sends an internal recharge as a balanced manual journal', async () => {
    const fetch = vi.fn(async () => reply(200, { ManualJournals: [{ ManualJournalID: 'J-1' }] }))
    const ctx = { ...DOC_CTX, record_kind: 'journal',
      document: { ...DOC_CTX.document, narration: 'Internal recharge', lines: [{ description: 'Recharge', amount: 360, tax_amount: 0, debit_code: '6900', credit_code: '4900', tracking_code: null }] } }
    await xero.sendDocument({ token: 't', orgId: 'x' }, ctx, undefined, fetch)
    const lines = JSON.parse(fetch.mock.calls[0][1].body).ManualJournals[0].JournalLines
    expect(lines.map((l) => [l.AccountCode, l.LineAmount])).toEqual([['6900', 360], ['4900', -360]])
  })

  it('reads payments on the sent invoices', async () => {
    const fetch = vi.fn(async () => reply(200, { Invoices: [{ InvoiceID: 'X-1', Payments: [
      { PaymentID: 'P-1', Amount: 600, Date: '/Date(1798761600000+0000)/', Reference: 'BACS' },
      { PaymentID: 'P-2', Amount: 10, Status: 'DELETED' }] }] }))
    const out = await xero.readPayments({ token: 't', orgId: 'x' }, [{ ledger_document_id: 'X-1' }], '2026-01-01', fetch)
    expect(out).toEqual([{ ledger_document_id: 'X-1', ledger_payment_id: 'P-1', amount: 600, paid_on: '2027-01-01', reference: 'BACS' }])
    expect(fetch.mock.calls[0][0]).toContain('/Invoices?IDs=X-1')
  })

  it('reads tagged spend net of tax and converted to base currency', async () => {
    const bills = { Invoices: [{ InvoiceID: 'B-1', Date: '2027-01-03T00:00:00', CurrencyRate: 2, LineAmountTypes: 'Inclusive', LineItems: [
      { LineItemID: 'L1', LineAmount: 240, TaxAmount: 40, AccountCode: '5100', Tracking: [{ Name: 'Project', Option: 'PRJ-1' }] },
      { LineItemID: 'L2', LineAmount: 99, AccountCode: '5100', Tracking: [{ Name: 'Project', Option: 'OTHER' }] }] }] }
    const fetch = vi.fn(async (url) => reply(200, url.includes('/Invoices') ? bills : { BankTransactions: [] }))
    const out = await xero.readSpend({ token: 't', orgId: 'x' }, ['Project: PRJ-1'], '2026-01-01', fetch)
    expect(out.items).toEqual([{ tracking_code: 'Project: PRJ-1', ledger_item_id: 'B-1:L1', spent_on: '2027-01-03', amount: 100,
                                 account_name: '5100', description: null }])
    expect(out.done).toEqual(['Project: PRJ-1'])
  })

  it('lists accounts, tax rates and tracking options', async () => {
    const fetch = vi.fn(async (url) => reply(200,
      url.includes('/Accounts') ? { Accounts: [{ Code: '4000', Name: 'Sales', Type: 'REVENUE' }, { Name: 'No code' }] }
      : url.includes('/TaxRates') ? { TaxRates: [{ TaxType: 'OUTPUT2', Name: '20% (VAT on Income)', Status: 'ACTIVE' }] }
      : { TrackingCategories: [{ Name: 'Project', TrackingCategoryID: 'tc', Options: [{ Name: 'PRJ-1', TrackingOptionID: 'o1', Status: 'ACTIVE' }] }] }))
    const out = await xero.lists({ token: 't', orgId: 'x' }, fetch)
    expect(out.map((l) => `${l.kind}:${l.code}`)).toEqual(['account:4000', 'tax_rate:OUTPUT2', 'tracking:Project: PRJ-1'])
  })
})

describe('sage adapter', () => {
  it('sends a sales invoice with ids from the lists', async () => {
    const fetch = vi.fn(async () => reply(201, { id: 'S-1', invoice_number: 'SI-7' }))
    const ctx = { ...DOC_CTX, connection: { ...DOC_CTX.connection, provider: 'sage_bca' },
      document: { ...DOC_CTX.document, lines: [{ ...DOC_CTX.document.lines[0], account_code: 'la-1', tax_code: 'tr-1', tracking_code: 'cat-1' }] } }
    expect(await sage.sendDocument({ token: 't', orgId: 'biz' }, ctx, 'ct-1', fetch)).toEqual({ id: 'S-1', number: 'SI-7' })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(`${sage.API}/sales_invoices`)
    expect(init.headers['X-Business']).toBe('biz')
    expect(JSON.parse(init.body).sales_invoice.invoice_lines[0]).toMatchObject({ ledger_account_id: 'la-1', tax_rate_id: 'tr-1', unit_price: 860,
                                                                                 analysis_type_categories: [{ id: 'cat-1' }] })
  })

  it('reads receipts allocated to the sent invoices only', async () => {
    const fetch = vi.fn(async () => reply(200, { $items: [{ id: 'cp-1', date: '2027-01-09', reference: 'R1', allocated_artefacts: [
      { id: 'a1', amount: 50, artefact: { id: 'S-1' } }, { id: 'a2', amount: 70, artefact: { id: 'OTHER' } }] }], $next: null }))
    const out = await sage.readPayments({ token: 't', orgId: 'biz' }, [{ ledger_document_id: 'S-1' }], '2026-01-01', fetch)
    expect(out).toEqual([{ ledger_document_id: 'S-1', ledger_payment_id: 'cp-1:a1', amount: 50, paid_on: '2027-01-09', reference: 'R1' }])
  })
})

function jobCtx({ context = DOC_CTX, final = false } = {}) {
  const calls = []
  return {
    calls,
    env,
    log: vi.fn(),
    rpc: vi.fn(async (fn, args) => {
      calls.push([fn, args])
      if (fn === 'ae_w_send_context') return { data: context, error: null }
      if (fn === 'ae_w_send_result') return { data: { ok: true, final: args.p_outcome === 'retry' ? final : true }, error: null }
      return { data: { ok: true }, error: null }
    }),
  }
}

async function contextWithToken(overrides = {}) {
  const box = await seal({ access_token: 'acc', refresh_token: 'ref', expires_at: new Date(Date.now() + 3_600_000).toISOString() }, KEY)
  return { ...DOC_CTX, token_box: box, ...overrides }
}

describe('accounting.send job', () => {
  it('finds the single matching contact, sends and records the contact link', async () => {
    const ctx = jobCtx({ context: await contextWithToken() })
    const adapters = { xero: { findContacts: vi.fn(async () => [{ id: 'C-9', name: 'Example Freight Ltd' }]), createContact: vi.fn(),
                               sendDocument: vi.fn(async () => ({ id: 'X-1', number: 'INV-1' })) } }
    const out = await sendRecord({ schema: 'public', record_id: 'rec-1' }, ctx, { adapters })
    expect(out).toEqual({ processed: 1, status: 'sent' })
    expect(adapters.xero.createContact).not.toHaveBeenCalled()
    expect(adapters.xero.sendDocument.mock.calls[0][0]).toEqual({ token: 'acc', orgId: 'tenant-1' })
    const result = ctx.calls.find(([fn]) => fn === 'ae_w_send_result')[1]
    expect(result).toMatchObject({ p_outcome: 'sent', p_ledger_id: 'X-1', p_contact: { id: 'C-9', name: 'Example Freight Ltd' } })
  })

  it('creates the contact when none matches; asks for a choice when several match', async () => {
    const ctx = jobCtx({ context: await contextWithToken() })
    const create = vi.fn(async () => ({ id: 'NEW', name: 'Example Freight Ltd' }))
    await sendRecord({ record_id: 'rec-1' }, ctx, { adapters: { xero: { findContacts: async () => [], createContact: create, sendDocument: async () => ({ id: 'X' }) } } })
    expect(create).toHaveBeenCalled()

    const ctx2 = jobCtx({ context: await contextWithToken() })
    const send = vi.fn()
    const out = await sendRecord({ record_id: 'rec-1' }, ctx2, { adapters: { xero: {
      findContacts: async () => [{ id: 'A', name: 'x' }, { id: 'B', name: 'x' }], createContact: vi.fn(), sendDocument: send } } })
    expect(out.status).toBe('failed')
    expect(send).not.toHaveBeenCalled()
    expect(ctx2.calls.find(([fn]) => fn === 'ae_w_send_result')[1]).toMatchObject({ p_code: 'contact_choice_needed', p_detail: { candidates: [{ id: 'A' }, { id: 'B' }] } })
  })

  it('a refused document fails at once; a busy ledger is retried until the last try', async () => {
    const refused = jobCtx({ context: await contextWithToken({ client: { ...DOC_CTX.client, link: { id: 'C', name: 'x' } } }) })
    const out = await sendRecord({ record_id: 'rec-1' }, refused, { adapters: { xero: { sendDocument: async () => { throw new LedgerError('refused', 'Account code 4000 is archived') } } } })
    expect(out.status).toBe('failed')
    expect(refused.calls.find(([fn]) => fn === 'ae_w_send_result')[1]).toMatchObject({ p_outcome: 'failed', p_code: 'ledger_refused' })

    const busy = jobCtx({ context: await contextWithToken({ client: { ...DOC_CTX.client, link: { id: 'C', name: 'x' } } }), final: false })
    const again = await sendRecord({ record_id: 'rec-1' }, busy, { adapters: { xero: { sendDocument: async () => { throw new LedgerError('retry', 'Rate limited') } } } })
    expect(again.error).toContain('Will try again')
    const last = jobCtx({ context: await contextWithToken({ client: { ...DOC_CTX.client, link: { id: 'C', name: 'x' } } }), final: true })
    const stop = await sendRecord({ record_id: 'rec-1' }, last, { adapters: { xero: { sendDocument: async () => { throw new LedgerError('retry', 'Rate limited') } } } })
    expect(stop).toEqual({ processed: 1, status: 'failed' })
  })

  it('skips what the database says to skip', async () => {
    const ctx = jobCtx({ context: { skip: 'not_waiting' } })
    expect(await sendRecord({ record_id: 'r' }, ctx)).toEqual({ processed: 0, skipped: 'not_waiting' })
  })
})

describe('sign-in renewal', () => {
  it('renews an expiring token and stores the new sealed box', async () => {
    const box = await seal({ access_token: 'old', refresh_token: 'ref', expires_at: new Date(Date.now() + 10_000).toISOString() }, KEY)
    const ctx = jobCtx()
    const fetch = vi.fn(async () => reply(200, { access_token: 'new', refresh_token: 'ref2', expires_in: 1800 }))
    const conn = await access(ctx, { connection: DOC_CTX.connection, token_box: box }, { fetch })
    expect(conn.token).toBe('new')
    const saved = ctx.calls.find(([fn]) => fn === 'ae_w_token_save')[1]
    expect((await open(saved.p_token_box, KEY)).refresh_token).toBe('ref2')
  })

  it('marks the connection for reconnecting when the ledger refuses the renewal', async () => {
    const box = await seal({ access_token: 'old', refresh_token: 'ref', expires_at: '2000-01-01T00:00:00Z' }, KEY)
    const ctx = jobCtx()
    const fetch = vi.fn(async () => reply(400, { error: 'invalid_grant' }))
    await expect(access(ctx, { connection: DOC_CTX.connection, token_box: box }, { fetch })).rejects.toMatchObject({ kind: 'auth' })
    expect(ctx.calls.some(([fn]) => fn === 'ae_w_connection_problem')).toBe(true)
  })
})

describe('reads', () => {
  it('reads practice ledgers in the database and keeps going after one ledger fails', async () => {
    const ctx = { env, log: vi.fn(), rpc: vi.fn(async (fn) => (fn === 'ae_w_read_context' ? { data: null, error: { message: 'boom' } } : { data: { ok: true }, error: null })) }
    const out = await readMany([{ schema: 'sim', connection_id: 'p1', provider: 'practice' }, { schema: 'public', connection_id: 'x1', provider: 'xero' }], ['payments'], ctx)
    expect(out).toEqual({ processed: 1, problems: 1 })
    expect(ctx.rpc).toHaveBeenCalledWith('ae_w_practice_read', { p_connection: 'p1' })
  })
})

describe('ledger-connect', () => {
  it('start returns the provider sign-in address with the state', async () => {
    const userRpc = vi.fn(async () => ({ data: { ok: true, state: 'xero.abc', provider: 'xero' }, error: null }))
    const out = await handleLedgerConnect({ action: 'start', connection_id: 'c1' }, { userRpc, adminRpc: vi.fn(), authUserId: 'u1', env })
    const url = new URL(out.body.url)
    expect(url.origin + url.pathname).toBe('https://login.xero.com/identity/connect/authorize')
    expect(url.searchParams.get('state')).toBe('xero.abc')
    expect(url.searchParams.get('redirect_uri')).toBe(ENV.LEDGER_REDIRECT_URL)
  })

  it('start passes the database refusal through', async () => {
    const userRpc = async () => ({ data: { ok: false, reason: 'not_allowed' }, error: null })
    const out = await handleLedgerConnect({ action: 'start', connection_id: 'c1' }, { userRpc, adminRpc: vi.fn(), authUserId: 'u1', env })
    expect(out.body).toEqual({ ok: false, reason: 'not_allowed' })
  })

  it('callback exchanges the code, stores a sealed token for the same person and saves the lists', async () => {
    const fetch = vi.fn(async (url) => {
      if (url.includes('/connect/token')) return reply(200, { access_token: 'acc', refresh_token: 'ref', expires_in: 1800 })
      if (url === 'https://api.xero.com/connections') return reply(200, [{ tenantId: 't1', tenantName: 'Example Ledger Org', tenantType: 'ORGANISATION' }])
      if (url.endsWith('/Organisation')) return reply(200, { Organisations: [{ Name: 'Example Ledger Org', BaseCurrency: 'GBP' }] })
      if (url.includes('/Accounts')) return reply(200, { Accounts: [{ Code: '4000', Name: 'Sales' }] })
      if (url.includes('/TaxRates')) return reply(200, { TaxRates: [] })
      return reply(200, { TrackingCategories: [] })
    })
    const adminRpc = vi.fn(async (fn) => (fn === 'ae_connect_complete'
      ? { data: { ok: true, connection_id: 'c1', reference: 'LCON-0001', requeued: 2 }, error: null }
      : { data: { ok: true, saved: 1 }, error: null }))
    const out = await handleLedgerConnect({ action: 'callback', code: 'code-1', state: 'xero.abc' }, { userRpc: vi.fn(), adminRpc, authUserId: 'u1', env, fetch })
    expect(out.body).toMatchObject({ ok: true, connection_id: 'c1', requeued: 2, lists: 1, base_currency: 'GBP' })
    const complete = adminRpc.mock.calls.find(([fn]) => fn === 'ae_connect_complete')[1]
    expect(complete).toMatchObject({ p_state: 'xero.abc', p_auth: 'u1', p_ledger_org_id: 't1', p_base_currency: 'GBP' })
    expect((await open(complete.p_token_box, KEY)).access_token).toBe('acc')
  })

  it('callback refuses an unknown provider in the state', async () => {
    const out = await handleLedgerConnect({ action: 'callback', code: 'x', state: 'quickbooks.abc' }, { userRpc: vi.fn(), adminRpc: vi.fn(), authUserId: 'u1', env })
    expect(out.body.reason).toBe('state_invalid')
  })
})
