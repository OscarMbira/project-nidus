/**
 * v1374 — Accounting (A14): one page for PMO admin and Finance (the learner in the Simulator).
 * /platform/billing/accounting?tab=records|files|connections|mapping|settings
 * /simulator/billing/accounting?tab=records|files|practice|mapping
 * Records: what was sent to the ledger (Waiting / Sent / Failed, Send again). Files: the organisation-wide line file
 * (CSV / Excel / JSON with a legend) and past batches. Connections: Xero, Sage and File export (Platform) or the
 * practice ledger (Simulator). Mapping: tax codes, line types and journal accounts per connection.
 */
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { formatRegionalCurrency, formatRegionalDate } from '@nidus/shared/utils/formatRegionalSettings'
import { downloadBlob } from '@nidus/shared/bulkImport/templateBuilder.js'
import * as api from '@nidus/shared/accounting/accountingService.js'
import SimpleRecordList from '../SimpleRecordList'
import SelectField from '../SelectField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import RegionalDateInput from '../RegionalDateInput.jsx'
import DashboardStatCard from '../DashboardStatCard.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import PracticeLedgerTab from './PracticeLedgerTab.jsx'
import {
  ConnectionChip, ErrorLine, ModuleOff, NotAllowed, PageTitle, RecordChip, TabBar, inputClass, muted, panel,
  primaryBtn, secondaryBtn, smallBtn, useAccountingLoad, useHelpSchema,
} from './common.jsx'

function useMoney() {
  const settings = useRegionalFormatSettings()
  return {
    money: (v, currency) => formatRegionalCurrency(v, { ...(settings || {}), ...(currency ? { currency_code: currency } : {}) }),
    date: (v) => formatRegionalDate(v, settings) || '—',
  }
}

// ── Records ──────────────────────────────────────────────────────────────────
function RecordsTab({ overview, onChanged }) {
  const { db } = useAppConfig()
  const [params, setParams] = useSearchParams()
  const status = params.get('status') || ''
  const { data, error, loading, reload } = useAccountingLoad((d) => api.getRecords(d), [])
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const { money, date } = useMoney()
  const counts = overview?.counts || {}
  const rows = (data?.records || []).filter((r) => !status || r.status === status)

  function setStatus(value) {
    const next = new URLSearchParams(params)
    if (value) next.set('status', value); else next.delete('status')
    setParams(next, { replace: true })
  }
  async function retry(r) {
    setBusy(r.id); setActionError('')
    try {
      const res = await api.retryRecord(db, r.id)
      showSuccess({ recordId: r.reference, operation: 'updated', message: res.status === 'sent' ? 'The record was sent to the ledger.' : 'The record will be sent again shortly.' })
      reload(); onChanged()
    } catch (e) { setActionError(e.message) } finally { setBusy('') }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <DashboardStatCard label="Failed" value={counts.failed ?? 0} onClick={() => setStatus('failed')} />
        <DashboardStatCard label="Waiting" value={counts.waiting ?? 0} onClick={() => setStatus('waiting')} />
        <DashboardStatCard label="Sent" value={counts.sent ?? 0} onClick={() => setStatus('sent')} />
        <DashboardStatCard label="All" value={(counts.failed ?? 0) + (counts.waiting ?? 0) + (counts.sent ?? 0)} onClick={() => setStatus('')} />
      </div>
      {status && (
        <p className="text-sm text-gray-700 dark:text-gray-200">
          Showing {api.RECORD_STATUS[status]?.toLowerCase()} records.{' '}
          <button type="button" className="text-blue-600 dark:text-blue-400 underline" onClick={() => setStatus('')}>Show all</button>
        </p>
      )}
      <ErrorLine message={actionError} />
      <SimpleRecordList
        pageId="accounting-records"
        loading={loading}
        error={error}
        rows={rows}
        emptyText="Nothing has been sent yet. Issued invoices and credit notes appear here."
        searchPlaceholder="Search records"
        exportBaseName="accounting-records"
        columns={[
          { key: 'reference', label: 'Record', primary: true, render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.reference}</span> },
          { key: 'record_kind', label: 'Type', render: (r) => api.RECORD_KINDS[r.record_kind] || r.record_kind, sortValue: (r) => api.RECORD_KINDS[r.record_kind] },
          { key: 'client', label: 'Client' },
          { key: 'project_code', label: 'Project' },
          { key: 'connection', label: 'Ledger' },
          { key: 'gross_org', label: 'Total', render: (r) => money(r.gross_org, r.org_currency), sortValue: (r) => Number(r.gross_org) },
          { key: 'status', label: 'Status', render: (r) => <RecordChip status={r.status} />, sortValue: (r) => api.RECORD_STATUS[r.status] },
          { key: 'ledger_number', label: 'Ledger number' },
          { key: 'queued_at', label: 'Queued', render: (r) => date(r.queued_at), sortValue: (r) => r.queued_at },
          {
            key: 'failure_message', label: 'Problem',
            render: (r) => (r.status === 'failed' ? (
              <div className="space-y-1">
                <p className="text-sm text-red-700 dark:text-red-300">{r.failure_message || 'The ledger did not accept this record.'}</p>
                {r.failure_code !== 'contact_choice_needed' && (
                  <button type="button" className={smallBtn} disabled={busy === r.id} onClick={() => retry(r)}>Send again</button>
                )}
              </div>
            ) : '—'),
          },
        ]}
      />
      {modal}
    </div>
  )
}

// ── Files ────────────────────────────────────────────────────────────────────
function monthStart() { const d = new Date(); return `${d.toISOString().slice(0, 8)}01` }
function todayIso() { return new Date().toISOString().slice(0, 10) }

function FilesTab() {
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const { data, error, loading, reload } = useAccountingLoad((d) => api.getExportBatches(d), [])
  const [projects, setProjects] = useState([])
  const [form, setForm] = useState({ from: monthStart(), to: todayIso(), projectId: '', includeExported: false, format: 'xlsx' })
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const { date } = useMoney()

  useEffect(() => {
    const table = app === 'simulator' ? 'practice_projects' : 'projects'
    db.from(table).select('id, project_name, project_code').order('project_name')
      .then(({ data: rows }) => setProjects(rows || []))
  }, [db, app])

  async function run() {
    setBusy(true); setActionError('')
    try {
      const res = await api.createExport(db, form)
      const blob = await api.buildExportBlob(form.format, res.rows, { reference: res.reference })
      downloadBlob(api.exportFileName(res.reference, form.format), blob)
      showSuccess({ recordId: res.reference, operation: 'created', message: `The file has ${res.rows.length} line${res.rows.length === 1 ? '' : 's'} from ${res.documents} document${res.documents === 1 ? '' : 's'}.` })
      reload()
    } catch (e) { setActionError(e.message) } finally { setBusy(false) }
  }
  async function again(b) {
    setActionError('')
    try {
      const res = await api.getExportBatchRows(db, b.id)
      const blob = await api.buildExportBlob(res.format, res.rows, { reference: res.reference })
      downloadBlob(api.exportFileName(res.reference, res.format), blob)
    } catch (e) { setActionError(e.message) }
  }

  const key = (c) => `${schema}.accounting_export_batches.${c}`
  return (
    <div className="space-y-4">
      <FieldHelpScope helpKeys={['date_from', 'date_to', 'project_id', 'include_exported', 'file_format'].map(key)} formKey="accounting-export">
        <div className={`${panel} p-4 space-y-3 max-w-3xl`}>
          <p className={`text-sm ${muted}`}>One file for the whole organisation: one row per invoice or credit-note line, with a legend.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <FieldLabelWithHelp helpKey={key('date_from')} htmlFor="ae-from" className="block text-sm font-medium mb-1" required>From</FieldLabelWithHelp>
              <RegionalDateInput id="ae-from" value={form.from} onChange={(v) => setForm({ ...form, from: v })} className={inputClass} required />
            </div>
            <div>
              <FieldLabelWithHelp helpKey={key('date_to')} htmlFor="ae-to" className="block text-sm font-medium mb-1" required>To</FieldLabelWithHelp>
              <RegionalDateInput id="ae-to" value={form.to} onChange={(v) => setForm({ ...form, to: v })} className={inputClass} required />
            </div>
            <div>
              <FieldLabelWithHelp helpKey={key('project_id')} htmlFor="ae-project" className="block text-sm font-medium mb-1" listOptions={false}>Project</FieldLabelWithHelp>
              <SelectField id="ae-project" forceSearchable options={[{ value: '', label: 'All projects' }, ...projects.map((p) => ({ value: p.id, label: p.project_code ? `${p.project_code} — ${p.project_name}` : p.project_name }))]} value={form.projectId} onChange={(v) => setForm({ ...form, projectId: v })} />
            </div>
            <div>
              <FieldLabelWithHelp helpKey={key('file_format')} htmlFor="ae-format" className="block text-sm font-medium mb-1" required>File</FieldLabelWithHelp>
              <SelectField id="ae-format" forceNative options={[{ value: 'xlsx', label: 'Excel' }, { value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }]} value={form.format} onChange={(v) => setForm({ ...form, format: v })} />
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <input id="ae-include" type="checkbox" checked={form.includeExported} onChange={(e) => setForm({ ...form, includeExported: e.target.checked })} />
            <FieldLabelWithHelp helpKey={key('include_exported')} htmlFor="ae-include">Include already exported</FieldLabelWithHelp>
          </div>
          <ErrorLine message={actionError} />
          <button type="button" className={primaryBtn} disabled={busy} onClick={run}>{busy ? 'Preparing…' : 'Export file'}</button>
        </div>
      </FieldHelpScope>
      <h2 className="text-base font-semibold text-gray-900 dark:text-white">Past files</h2>
      <SimpleRecordList
        pageId="accounting-batches"
        loading={loading}
        error={error}
        rows={data?.batches || []}
        emptyText="No files yet."
        searchPlaceholder="Search files"
        exportBaseName="accounting-files"
        columns={[
          { key: 'reference', label: 'File', primary: true, render: (b) => <span className="font-mono text-blue-600 dark:text-blue-400">{b.reference}</span> },
          { key: 'date_from', label: 'Dates', render: (b) => `${date(b.date_from)} – ${date(b.date_to)}`, sortValue: (b) => b.date_from },
          { key: 'project_code', label: 'Project', render: (b) => b.project_code || 'All projects' },
          { key: 'format', label: 'Format', render: (b) => ({ xlsx: 'Excel', csv: 'CSV', json: 'JSON' }[b.format] || b.format) },
          { key: 'documents', label: 'Documents' },
          { key: 'rows', label: 'Lines' },
          { key: 'created_by', label: 'Made by' },
          { key: 'created_at', label: 'Made', render: (b) => date(b.created_at), sortValue: (b) => b.created_at },
          { key: 'download', label: 'Download', render: (b) => <button type="button" className={smallBtn} onClick={() => again(b)}>Download again</button> },
        ]}
      />
      {modal}
    </div>
  )
}

// ── Connections ──────────────────────────────────────────────────────────────
function ConnectionsTab({ overview, reloadOverview }) {
  const { db, app } = useAppConfig()
  const sim = app === 'simulator'
  const [form, setForm] = useState({ name: '', provider: 'xero', isDefault: false })
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const { date } = useMoney()
  const connections = overview?.connections || []

  async function act(id, fn) {
    setBusy(id); setActionError('')
    try { await fn() } catch (e) { setActionError(e.message) } finally { setBusy('') }
  }
  const add = () => act('new', async () => {
    const res = await api.saveConnection(db, { name: form.name, provider: form.provider, isDefault: form.isDefault })
    setForm({ name: '', provider: 'xero', isDefault: false })
    reloadOverview()
    if (res.needs_sign_in) {
      const start = await api.startSignIn(db, res.id)
      window.location.assign(start.url)
      return
    }
    showSuccess({ recordId: res.reference, operation: 'created', message: 'The connection has been added. Finish its mapping before sending.' })
  })
  const rename = (c) => act(c.id, async () => {
    const res = await api.saveConnection(db, { id: c.id, name: editing.name })
    setEditing(null); reloadOverview()
    showSuccess({ recordId: res.reference, operation: 'updated', message: 'The connection has been renamed.' })
  })
  const makeDefault = (c) => act(c.id, async () => {
    const res = await api.saveConnection(db, { id: c.id, name: c.name, isDefault: true })
    reloadOverview()
    showSuccess({ recordId: res.reference, operation: 'updated', message: `${c.name} is now the default ledger.` })
  })
  const signIn = (c) => act(c.id, async () => { const start = await api.startSignIn(db, c.id); window.location.assign(start.url) })
  const lists = (c) => act(c.id, async () => {
    const res = await api.refreshLists(db, c.id)
    reloadOverview()
    showSuccess({ recordId: c.reference, operation: 'updated', message: `${res.saved} accounts, tax rates and tracking codes read from the ledger.` })
  })
  const refresh = (c) => act(c.id, async () => {
    const res = await api.refreshNow(db, c.id)
    reloadOverview()
    showSuccess({ recordId: c.reference, operation: 'updated', message: res.queued ? 'Payments and spend will be read in the next few minutes.' : 'Payments and spend have been read.' })
  })
  const remove = async (c) => {
    const ok = await confirm({ title: `Remove ${c.name}?`, message: 'Nidus stops sending to and reading from this ledger. Records already sent stay as they are; waiting ones are marked failed.', confirmLabel: 'Remove', danger: true })
    if (!ok) return
    act(c.id, async () => {
      const res = await api.removeConnection(db, c.id)
      reloadOverview()
      showSuccess({ recordId: res.reference, operation: 'deleted', message: 'The connection has been removed.' })
    })
  }

  return (
    <div className="space-y-4">
      {!sim && (
        <FieldHelpScope helpKeys={['name', 'provider', 'is_default'].map((c) => `public.ledger_connections.${c}`)} formKey="accounting-connection">
          <div className={`${panel} p-4 space-y-3 max-w-3xl`}>
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">Add a connection</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <FieldLabelWithHelp helpKey="public.ledger_connections.name" htmlFor="ae-c-name" className="block text-sm font-medium mb-1" required>Name</FieldLabelWithHelp>
                <input id="ae-c-name" className={inputClass} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey="public.ledger_connections.provider" htmlFor="ae-c-provider" className="block text-sm font-medium mb-1" required>Ledger</FieldLabelWithHelp>
                <SelectField id="ae-c-provider" forceNative options={(overview?.providers || []).map((p) => ({ value: p, label: api.providerLabel(p) }))} value={form.provider} onChange={(v) => setForm({ ...form, provider: v })} />
              </div>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <input id="ae-c-default" type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />
              <FieldLabelWithHelp helpKey="public.ledger_connections.is_default" htmlFor="ae-c-default">Default ledger for projects without their own</FieldLabelWithHelp>
            </div>
            {api.isLive(form.provider) && <p className={`text-sm ${muted}`}>After adding, you sign in to {api.providerLabel(form.provider)} and come back here.</p>}
            <button type="button" className={primaryBtn} disabled={busy === 'new' || !form.name.trim()} onClick={add}>Add connection</button>
          </div>
        </FieldHelpScope>
      )}
      <ErrorLine message={actionError} />
      {connections.length === 0 && <p className={`text-sm ${muted}`}>No connections yet.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {connections.map((c) => (
          <div key={c.id} className={`${panel} p-4 space-y-2`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                {editing?.id === c.id ? (
                  <div className="flex gap-2">
                    <input aria-label="Connection name" data-help="exempt" className={inputClass} maxLength={120} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                    <button type="button" className={smallBtn} disabled={!editing.name.trim()} onClick={() => rename(c)}>Save</button>
                    <button type="button" className={smallBtn} onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                ) : (
                  <p className="font-medium text-gray-900 dark:text-white break-words">{c.name}{c.is_default && <span className={`ml-2 text-xs ${muted}`}>Default</span>}</p>
                )}
                <p className={`text-xs ${muted}`}><span className="font-mono">{c.reference}</span> · {api.providerLabel(c.provider)}{c.ledger_org_name && c.provider !== 'practice' ? ` · ${c.ledger_org_name}` : ''}</p>
              </div>
              <ConnectionChip status={c.status} />
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-gray-700 dark:text-gray-300">
              <dt className={muted}>Mapping</dt><dd>{c.missing ? `${c.missing} to finish` : 'Complete'}</dd>
              <dt className={muted}>Failed records</dt><dd>{c.failed}</dd>
              <dt className={muted}>Projects using it</dt><dd>{c.projects}</dd>
              {c.provider !== 'file' && <><dt className={muted}>Payments read</dt><dd>{c.last_payment_read_at ? date(c.last_payment_read_at) : '—'}</dd></>}
              {c.provider !== 'file' && <><dt className={muted}>Spend read</dt><dd>{c.last_spend_read_at ? date(c.last_spend_read_at) : '—'}</dd></>}
            </dl>
            {c.last_error && <p className="text-xs text-red-700 dark:text-red-300">{c.last_error}</p>}
            <div className="flex flex-wrap gap-2">
              {api.isLive(c.provider) && c.status !== 'connected' && <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => signIn(c)}>{c.status === 'pending' ? 'Sign in' : 'Reconnect'}</button>}
              {api.isLive(c.provider) && c.status === 'connected' && <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => lists(c)}>Read ledger lists</button>}
              {c.provider !== 'file' && c.status === 'connected' && <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => refresh(c)}>Refresh now</button>}
              {!c.is_default && c.status !== 'removed' && <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => makeDefault(c)}>Make default</button>}
              {c.provider !== 'practice' && <button type="button" className={smallBtn} onClick={() => setEditing({ id: c.id, name: c.name })}>Rename</button>}
              {c.provider !== 'practice' && <button type="button" className={`${smallBtn} text-red-700 dark:text-red-300`} disabled={busy === c.id} onClick={() => remove(c)}>Remove</button>}
            </div>
          </div>
        ))}
      </div>
      {dialog}
      {modal}
    </div>
  )
}

// ── Mapping ──────────────────────────────────────────────────────────────────
function MappingTab({ overview, reloadOverview }) {
  const { db } = useAppConfig()
  const schema = useHelpSchema()
  const [params, setParams] = useSearchParams()
  const connections = (overview?.connections || []).filter((c) => c.status !== 'removed')
  const connectionId = params.get('connection') || connections.find((c) => c.is_default)?.id || connections[0]?.id || ''
  const { data, error, loading, reload } = useAccountingLoad((d) => (connectionId ? api.getMapping(d, connectionId) : Promise.resolve(null)), [connectionId])
  const initial = useMemo(() => api.mappingRows(data), [data])
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const [rowsFrom, setRowsFrom] = useState(null)
  if (rowsFrom !== initial) { setRowsFrom(initial); setRows(initial) }

  function choose(id) {
    const next = new URLSearchParams(params)
    next.set('connection', id)
    setParams(next, { replace: true })
  }
  async function save() {
    setBusy(true); setActionError('')
    try {
      const res = await api.saveMapping(db, connectionId, api.mappingChanges(initial, rows))
      reload()
      reloadOverview()
      showSuccess({ recordId: res.reference, operation: 'updated', message: res.missing?.length ? `Saved. ${res.missing.length} still to map before sending.` : 'The mapping is complete.' })
    } catch (e) { setActionError(e.message) } finally { setBusy(false) }
  }

  if (!connections.length) return <p className={`text-sm ${muted}`}>Add a connection first.</p>
  const hasLists = (kind) => api.mappingOptions(data, kind).length > 0
  return (
    <FieldHelpScope helpKeys={['tax_code', 'line_type', 'journal_debit', 'journal_credit'].map((c) => `${schema}.ledger_mappings.${c}`)} formKey="accounting-mapping">
      <div className="space-y-4 max-w-4xl">
        <div className="max-w-sm">
          <label htmlFor="ae-m-conn" data-help="exempt" className="block text-sm font-medium mb-1 text-gray-800 dark:text-gray-200">Ledger</label>
          <SelectField id="ae-m-conn" forceNative options={connections.map((c) => ({ value: c.id, label: c.name }))} value={connectionId} onChange={choose} />
        </div>
        <ErrorLine message={error || actionError} />
        {loading ? <p className={`text-sm ${muted}`}>Loading…</p> : data && (
          <div className={`${panel} p-4 space-y-3`}>
            {data.missing?.length > 0
              ? <p className="text-sm text-amber-800 dark:text-amber-200">{data.missing.length} row{data.missing.length === 1 ? '' : 's'} to map. Nothing is sent to this ledger until all are mapped.</p>
              : <p className="text-sm text-green-800 dark:text-green-200">The mapping is complete.</p>}
            {data.connection?.provider !== 'file' && !hasLists('line_type') && (
              <p className={`text-sm ${muted}`}>The ledger's lists have not been read yet. Use Read ledger lists on the Connections tab.</p>
            )}
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {rows.map((r, i) => {
                const id = `ae-map-${i}`
                const options = api.mappingOptions(data, r.kind)
                return (
                  <div key={`${r.kind}-${r.key}`} className="grid sm:grid-cols-2 gap-2 py-2 items-center">
                    <FieldLabelWithHelp helpKey={`${schema}.ledger_mappings.${r.kind}`} htmlFor={id} className="text-sm text-gray-800 dark:text-gray-200">{r.label}</FieldLabelWithHelp>
                    {options.length > 0 ? (
                      <SelectField id={id} forceSearchable options={[{ value: '', label: 'Not mapped' }, ...options]} value={r.code} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, code: v } : x)))} />
                    ) : (
                      <input id={id} className={inputClass} maxLength={120} value={r.code} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} placeholder="Ledger code" />
                    )}
                  </div>
                )
              })}
            </div>
            <button type="button" className={primaryBtn} disabled={busy} onClick={save}>Save mapping</button>
          </div>
        )}
        {modal}
      </div>
    </FieldHelpScope>
  )
}

// ── Settings (Platform) ──────────────────────────────────────────────────────
function SettingsTab({ overview, reloadOverview }) {
  const { db } = useAppConfig()
  const s = overview?.settings || {}
  const [form, setForm] = useState({ hours: s.payment_read_hours ?? 4, hour: s.spend_read_hour ?? 2 })
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const savedKey = `${s.payment_read_hours ?? 4}|${s.spend_read_hour ?? 2}`
  const [formFrom, setFormFrom] = useState(savedKey)
  if (formFrom !== savedKey) { setFormFrom(savedKey); setForm({ hours: s.payment_read_hours ?? 4, hour: s.spend_read_hour ?? 2 }) }
  async function save() {
    setBusy(true); setActionError('')
    try {
      await api.saveSettings(db, form.hours, form.hour)
      reloadOverview()
      showSuccess({ recordId: 'Accounting settings', operation: 'updated', message: 'The read times have been saved.' })
    } catch (e) { setActionError(e.message) } finally { setBusy(false) }
  }
  return (
    <FieldHelpScope helpKeys={['payment_read_hours', 'spend_read_hour'].map((c) => `public.accounting_settings.${c}`)} formKey="accounting-settings">
      <div className={`${panel} p-4 space-y-3 max-w-xl`}>
        <div>
          <FieldLabelWithHelp helpKey="public.accounting_settings.payment_read_hours" htmlFor="ae-s-hours" className="block text-sm font-medium mb-1" required>Read payments every (hours)</FieldLabelWithHelp>
          <input id="ae-s-hours" type="number" min={1} max={24} className={inputClass} value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} />
        </div>
        <div>
          <FieldLabelWithHelp helpKey="public.accounting_settings.spend_read_hour" htmlFor="ae-s-hour" className="block text-sm font-medium mb-1" required>Read spend daily at (hour, organisation time)</FieldLabelWithHelp>
          <input id="ae-s-hour" type="number" min={0} max={23} className={inputClass} value={form.hour} onChange={(e) => setForm({ ...form, hour: e.target.value })} />
        </div>
        <p className={`text-xs ${muted}`}>System defaults: every {s.system_payment_read_hours} hours; at {s.system_spend_read_hour}:00. A failed send is tried {s.max_retries} times.</p>
        <ErrorLine message={actionError} />
        <button type="button" className={primaryBtn} disabled={busy} onClick={save}>Save</button>
        {modal}
      </div>
    </FieldHelpScope>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function AccountingPage() {
  const { app } = useAppConfig()
  const sim = app === 'simulator'
  const [params, setParams] = useSearchParams()
  const overview = useAccountingLoad((d) => api.getOverview(d), [])
  const tabs = sim
    ? [{ value: 'records', label: 'Records' }, { value: 'practice', label: 'Practice ledger' }, { value: 'mapping', label: 'Mapping' }, { value: 'files', label: 'Files' }]
    : [{ value: 'records', label: 'Records' }, { value: 'files', label: 'Files' }, { value: 'connections', label: 'Connections' }, { value: 'mapping', label: 'Mapping' }, { value: 'settings', label: 'Settings' }]
  const tab = tabs.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'records'
  const setTab = (value) => setParams({ tab: value }, { replace: true })
  const data = overview.data
  const needsReconnect = (data?.connections || []).filter((c) => c.status === 'needs_reconnect')

  return (
    <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6 space-y-4 text-gray-900 dark:text-gray-100">
      <PageTitle
        title="Accounting"
        subtitle={sim
          ? 'Practice sending invoices to a ledger and reading payments and spend back. Nothing leaves the Simulator.'
          : 'Send issued invoices and credit notes to your ledger, read payments and spend back, and export files.'}
      />
      {overview.reason === 'module_off' ? <ModuleOff /> : overview.reason === 'not_allowed' ? <NotAllowed /> : (
        <>
          <ErrorLine message={overview.error} />
          {needsReconnect.length > 0 && (
            <div role="alert" className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/30 p-3 text-sm text-red-800 dark:text-red-200 flex flex-wrap items-center gap-2">
              <span>{needsReconnect.map((c) => c.name).join(', ')} {needsReconnect.length === 1 ? 'needs' : 'need'} reconnecting. Nothing is sent or read until then.</span>
              <button type="button" className={secondaryBtn} onClick={() => setTab('connections')}>Open Connections</button>
            </div>
          )}
          <TabBar tabs={tabs} value={tab} onChange={setTab} label="Accounting" />
          {overview.loading && !data ? <p className={`text-sm ${muted}`}>Loading…</p> : (
            <>
              {tab === 'records' && <RecordsTab overview={data} onChanged={overview.reload} />}
              {tab === 'files' && <FilesTab />}
              {tab === 'connections' && <ConnectionsTab overview={data} reloadOverview={overview.reload} />}
              {tab === 'mapping' && <MappingTab overview={data} reloadOverview={overview.reload} />}
              {tab === 'settings' && <SettingsTab overview={data} reloadOverview={overview.reload} />}
              {tab === 'practice' && <PracticeLedgerTab onChanged={overview.reload} />}
            </>
          )}
        </>
      )}
    </div>
  )
}

