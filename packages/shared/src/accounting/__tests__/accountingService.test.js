/** v1374 — Accounting export: service calls and pure helpers. */
import { describe, expect, it, vi } from 'vitest'
import {
  REASON_TEXT, unwrap, ledgerGuardText, getRecords, retryRecord, saveProjectLedger, createExport, startSignIn,
  mappingRows, mappingOptions, mappingChanges, exportCsv, exportJson, FILE_COLUMNS, accountingPath, providerLabel, isLive,
  exportFileName,
} from '../accountingService.js'

const dbWith = (data, error = null) => ({ rpc: vi.fn(async () => ({ data, error })) })

describe('accountingService — calls', () => {
  it('unwraps ok:false into a plain message with the reason', async () => {
    await expect(retryRecord(dbWith({ ok: false, reason: 'not_failed' }), 'r1')).rejects.toMatchObject({ reason: 'not_failed', message: REASON_TEXT.not_failed })
    expect(unwrap({ ok: true, a: 1 })).toEqual({ ok: true, a: 1 })
  })

  it('passes a blank status as null', async () => {
    const db = dbWith({ ok: true, records: [] })
    await getRecords(db, '')
    expect(db.rpc).toHaveBeenCalledWith('ae_records', { p_status: null })
  })

  it('sends blank project ledger values as null', async () => {
    const db = dbWith({ ok: true })
    await saveProjectLedger(db, 'p1', { connectionId: '', trackingCode: 'Project: P-1', revenueOverride: '' })
    expect(db.rpc).toHaveBeenCalledWith('ae_project_ledger_save', { p_project: 'p1', p_connection: null, p_tracking: 'Project: P-1', p_override: null })
  })

  it('creates an export with the chosen options', async () => {
    const db = dbWith({ ok: true, id: 'b1', rows: [] })
    await createExport(db, { from: '2027-01-01', to: '2027-01-31', format: 'csv', includeExported: 1 })
    expect(db.rpc).toHaveBeenCalledWith('ae_export', { p_from: '2027-01-01', p_to: '2027-01-31', p_project: null, p_include_exported: true, p_format: 'csv' })
  })

  it('shows the plain sentence of a ledger guard error', async () => {
    const db = dbWith(null, { message: 'BILLING_LEDGER: This payment comes from the ledger. Change it there.' })
    await expect(retryRecord(db, 'r1')).rejects.toThrow('This payment comes from the ledger. Change it there.')
    expect(ledgerGuardText({ message: 'COST_LEDGER: Change it in the ledger.' })).toBe('Change it in the ledger.')
    expect(ledgerGuardText({ message: 'other' })).toBeNull()
  })

  it('calls ledger-connect to start signing in and maps its reasons', async () => {
    const db = { functions: { invoke: vi.fn(async () => ({ data: { ok: true, url: 'https://ledger.example/auth' }, error: null })) } }
    expect(await startSignIn(db, 'c1')).toEqual({ ok: true, url: 'https://ledger.example/auth' })
    expect(db.functions.invoke).toHaveBeenCalledWith('ledger-connect', { body: { action: 'start', connection_id: 'c1' } })
    const bad = { functions: { invoke: vi.fn(async () => ({ data: null, error: { message: 'x', context: { json: async () => ({ reason: 'state_invalid' }) } } })) } }
    await expect(startSignIn(bad, 'c1')).rejects.toMatchObject({ reason: 'state_invalid' })
  })
})

describe('accountingService — mapping helpers', () => {
  const mapping = {
    tax_codes: [{ id: 't1', code: 'VAT20', label: 'Standard' }],
    has_internal: true,
    mappings: [{ kind: 'line_type', key: 'time', code: '4000' }],
    lists: [{ kind: 'account', code: '4000', name: 'Sales' }, { kind: 'tax_rate', code: 'OUTPUT2', name: 'OUTPUT2' }],
  }

  it('lists every row to map, with saved codes', () => {
    const rows = mappingRows(mapping)
    expect(rows.map((r) => `${r.kind}:${r.key}`)).toEqual([
      'tax_code:t1', 'tax_code:none', 'line_type:time', 'line_type:expense', 'line_type:schedule', 'line_type:manual',
      'journal_debit:journal', 'journal_credit:journal',
    ])
    expect(rows.find((r) => r.key === 'time').code).toBe('4000')
    expect(mappingRows({ ...mapping, has_internal: false }).some((r) => r.kind === 'journal_debit')).toBe(false)
  })

  it('offers tax rates for tax codes and accounts for the rest', () => {
    expect(mappingOptions(mapping, 'tax_code')).toEqual([{ value: 'OUTPUT2', label: 'OUTPUT2' }])
    expect(mappingOptions(mapping, 'line_type')).toEqual([{ value: '4000', label: '4000 — Sales' }])
  })

  it('sends only changed rows', () => {
    const before = mappingRows(mapping)
    const after = before.map((r) => (r.key === 'expense' ? { ...r, code: ' 4010 ' } : r.key === 'time' ? { ...r, code: '' } : r))
    expect(mappingChanges(before, after)).toEqual([
      { kind: 'line_type', key: 'time', code: '' },
      { kind: 'line_type', key: 'expense', code: '4010' },
    ])
  })
})

describe('accountingService — file export', () => {
  const rows = [{ row_type: 'invoice_line', document_reference: 'INV-1', client: 'Example Freight Ltd, London', net: 100, description: '#1 "review"' }]

  it('writes a CSV with the data dictionary first, then the header', () => {
    const lines = exportCsv(rows).split('\n')
    expect(lines[0]).toBe('# DATA DICTIONARY')
    expect(lines.filter((l) => l.startsWith('#')).length).toBe(FILE_COLUMNS.length + 2)
    const header = lines[FILE_COLUMNS.length + 2]
    expect(header.split(',')[0]).toBe('row_type')
    const data = lines[FILE_COLUMNS.length + 3]
    expect(data).toContain('"Example Freight Ltd, London"')
    expect(data).toContain('"#1 ""review"""')
  })

  it('writes JSON with the dictionary and every column', () => {
    const out = JSON.parse(exportJson(rows, { reference: 'AEXB-0001' }))
    expect(out.DATA_DICTIONARY).toHaveLength(FILE_COLUMNS.length)
    expect(out.reference).toBe('AEXB-0001')
    expect(Object.keys(out.rows[0])).toHaveLength(FILE_COLUMNS.length)
    expect(out.rows[0].tax).toBeNull()
  })

  it('labels and paths', () => {
    expect(accountingPath('simulator', 'records')).toBe('/simulator/billing/accounting?tab=records')
    expect(accountingPath('platform')).toBe('/platform/billing/accounting')
    expect(providerLabel('sage_bca')).toBe('Sage Business Cloud Accounting')
    expect(isLive('file')).toBe(false)
    expect(exportFileName('AEXB-0001', 'xlsx')).toBe('accounting-AEXB-0001.xlsx')
  })
})
