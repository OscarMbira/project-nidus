/**
 * v1374 — Accounting export pieces shown on existing pages. Each one renders nothing when the module is off for the
 * organisation (or the person may not see it), so the billing and cost pages look as before.
 *   ProjectLedgerSection  Project billing › Ledger: connection, tracking code, revenue override (A3, A6a)
 *   InvoiceLedgerStatus   Invoice page: Waiting / Sent / Failed and the ledger number; tells the page when payments
 *                         come from the ledger so it hides manual payment entry (A8)
 *   ClientLedgerContacts  Client page: the linked ledger contact per connection and the "choose the contact" step (A5)
 *   ActualsLedgerNote     Actual costs: when spend was last read, Refresh now, and months that also have manual rows (A7)
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import * as api from '@nidus/shared/accounting/accountingService.js'
import SelectField from '../SelectField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import { ErrorLine, RecordChip, inputClass, muted, panel, primaryBtn, smallBtn, useAccountingLoad, useHelpSchema } from './common.jsx'

const quiet = (reason) => ['module_off', 'not_allowed', 'not_found', 'not_signed_in', 'no_organisation'].includes(reason)
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'not yet')

// ── Project billing › Ledger ─────────────────────────────────────────────────
export function ProjectLedgerSection({ projectId }) {
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const { data, error, reason, reload } = useAccountingLoad((d) => (projectId ? api.getProjectLedger(d, projectId) : Promise.resolve(null)), [projectId])
  const [form, setForm] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  useUnsavedChangesGuard(dirty)
  const [formFrom, setFormFrom] = useState(null)
  if (data && formFrom !== data) {
    setFormFrom(data)
    setForm({ connectionId: data.connection_id || '', trackingCode: data.tracking_code || '', revenueOverride: data.revenue_account_override || '' })
  }
  if (!projectId || quiet(reason) || !data || !form) return error ? <ErrorLine message={error} /> : null

  const chosen = form.connectionId || data.effective?.id || ''
  const tracking = (data.tracking || []).filter((t) => t.connection_id === chosen)
  const accounts = (data.accounts || []).filter((a) => a.connection_id === chosen)
  const change = (patch) => { setForm({ ...form, ...patch }); setDirty(true) }
  async function save() {
    setBusy(true); setActionError('')
    try {
      const res = await api.saveProjectLedger(db, projectId, form)
      setDirty(false); reload()
      showSuccess({ recordId: res.reference, operation: 'updated', message: 'The project ledger has been saved. It applies to records not yet sent.' })
    } catch (e) { setActionError(e.message) } finally { setBusy(false) }
  }
  const key = (c) => `${schema}.project_ledger_settings.${c}`
  const disabled = !data.can_edit
  return (
    <FieldHelpScope helpKeys={['connection_id', 'tracking_code', 'revenue_account_override'].map(key)} formKey="project-ledger">
      <div className={`${panel} p-4 space-y-3 max-w-xl mt-4`}>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">Ledger</h2>
        <p className={`text-sm ${muted}`}>
          {data.effective ? `Invoices of this project go to ${data.effective.name}${!data.connection_id ? ' (the organisation default)' : ''}.` : 'No ledger is set up yet.'}
          {data.waiting > 0 && ` ${data.waiting} record${data.waiting === 1 ? ' is' : 's are'} waiting or failed — `}
          {data.waiting > 0 && <Link className="text-blue-600 dark:text-blue-400 underline" to={api.accountingPath(app, 'records')}>see Accounting</Link>}
        </p>
        <fieldset disabled={disabled} className="space-y-3">
          <div>
            <FieldLabelWithHelp helpKey={key('connection_id')} htmlFor="pl-conn" className="block text-sm font-medium mb-1" listOptions={false}>Ledger connection</FieldLabelWithHelp>
            <SelectField id="pl-conn" forceNative options={[{ value: '', label: 'Organisation default' }, ...(data.connections || []).map((c) => ({ value: c.id, label: `${c.name} (${api.providerLabel(c.provider)})` }))]} value={form.connectionId} onChange={(v) => change({ connectionId: v })} />
          </div>
          <div>
            <FieldLabelWithHelp helpKey={key('tracking_code')} htmlFor="pl-track" className="block text-sm font-medium mb-1" listOptions={false}>Tracking code</FieldLabelWithHelp>
            {tracking.length > 0
              ? <SelectField id="pl-track" options={[{ value: '', label: 'None' }, ...tracking.map((t) => ({ value: t.code, label: t.name }))]} value={form.trackingCode} onChange={(v) => change({ trackingCode: v })} />
              : <input id="pl-track" className={inputClass} maxLength={200} value={form.trackingCode} onChange={(e) => change({ trackingCode: e.target.value })} />}
          </div>
          <div>
            <FieldLabelWithHelp helpKey={key('revenue_account_override')} htmlFor="pl-rev" className="block text-sm font-medium mb-1" listOptions={false}>Revenue account for this project</FieldLabelWithHelp>
            {accounts.length > 0
              ? <SelectField id="pl-rev" options={[{ value: '', label: 'Use the mapping' }, ...accounts.map((a) => ({ value: a.code, label: a.name && a.name !== a.code ? `${a.code} — ${a.name}` : a.code }))]} value={form.revenueOverride} onChange={(v) => change({ revenueOverride: v })} />
              : <input id="pl-rev" className={inputClass} maxLength={120} value={form.revenueOverride} onChange={(e) => change({ revenueOverride: e.target.value })} />}
          </div>
        </fieldset>
        {disabled && <p className={`text-xs ${muted}`}>Only the project manager or Finance can change these.</p>}
        <ErrorLine message={actionError} />
        {!disabled && <button type="button" className={primaryBtn} disabled={busy || !dirty} onClick={save}>Save ledger</button>}
        {modal}
      </div>
    </FieldHelpScope>
  )
}

// ── Invoice page ─────────────────────────────────────────────────────────────
export function InvoiceLedgerStatus({ invoiceId, refreshKey, onInfo }) {
  const { app } = useAppConfig()
  const { data, reason } = useAccountingLoad((d) => (invoiceId ? api.getInvoiceLedger(d, invoiceId) : Promise.resolve(null)), [invoiceId, refreshKey])
  useEffect(() => { onInfo?.(data && !quiet(reason) ? data : null) }, [data, reason, onInfo])
  if (!data || quiet(reason) || !data.record) return null
  const r = data.record
  return (
    <div className={`${panel} p-3 text-sm space-y-1`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-gray-900 dark:text-white">Ledger</span>
        <RecordChip status={r.status} />
        <span className="text-gray-700 dark:text-gray-300">{r.connection}{r.ledger_number ? ` · ${r.ledger_number}` : ''}</span>
      </div>
      {r.status === 'failed' && <p className="text-red-700 dark:text-red-300">{r.failure_message} <Link className="underline" to={api.accountingPath(app, 'records')}>Open Accounting</Link></p>}
      {data.payments_from_ledger && <p className={muted}>Payments for this invoice are read from the ledger. Record them there.</p>}
      {(data.credit_notes || []).map((c) => (
        <p key={c.reference} className="text-gray-700 dark:text-gray-300">Credit note {c.reference}: {api.RECORD_STATUS[c.status] || c.status}{c.ledger_number ? ` · ${c.ledger_number}` : ''}</p>
      ))}
    </div>
  )
}

// ── Client page ──────────────────────────────────────────────────────────────
export function ClientLedgerContacts({ clientId }) {
  const { db } = useAppConfig()
  const schema = useHelpSchema()
  const { data, reason, reload } = useAccountingLoad((d) => (clientId ? api.getClientLedger(d, clientId) : Promise.resolve(null)), [clientId])
  const [choice, setChoice] = useState({})
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  if (!data || quiet(reason) || (!data.links?.length && !data.choices?.length)) return null

  async function link(c) {
    const picked = (c.candidates || []).find((x) => String(x.id) === String(choice[c.record_id]))
    if (!picked) return
    setActionError('')
    try {
      const res = await api.linkClientContact(db, clientId, c.connection_id, String(picked.id), picked.name)
      reload()
      showSuccess({ recordId: res.reference, operation: 'updated', message: `The ledger contact has been linked. ${res.requeued} waiting record${res.requeued === 1 ? ' is' : 's are'} being sent again.` })
    } catch (e) { setActionError(e.message) }
  }
  const helpKey = `${schema}.client_ledger_links.ledger_contact_id`
  return (
    <FieldHelpScope helpKeys={[helpKey]} formKey="client-ledger">
      <div className={`${panel} p-4 space-y-3 mt-4`}>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">Ledger contacts</h2>
        {(data.links || []).map((l) => (
          <p key={l.connection_id} className="text-sm text-gray-700 dark:text-gray-300">{l.connection}: {l.contact_name || l.contact_id}</p>
        ))}
        {(data.choices || []).map((c) => (
          <div key={c.record_id} className="space-y-2">
            <p className="text-sm text-amber-800 dark:text-amber-200">{c.reference} is waiting: {c.connection} has several contacts with this client's name. Choose the right one.</p>
            <FieldLabelWithHelp helpKey={helpKey} htmlFor={`cl-${c.record_id}`} className="block text-sm font-medium" listOptions={false}>Ledger contact</FieldLabelWithHelp>
            <div className="flex flex-wrap gap-2 items-center">
              <div className="min-w-[14rem]">
                <SelectField id={`cl-${c.record_id}`} forceNative options={[{ value: '', label: 'Choose' }, ...(c.candidates || []).map((x, i) => ({ value: String(x.id), label: `${x.name} (${i + 1})` }))]} value={choice[c.record_id] || ''} onChange={(v) => setChoice({ ...choice, [c.record_id]: v })} />
              </div>
              <button type="button" className={smallBtn} disabled={!choice[c.record_id]} onClick={() => link(c)}>Link and send</button>
            </div>
          </div>
        ))}
        <ErrorLine message={actionError} />
        {modal}
      </div>
    </FieldHelpScope>
  )
}

// ── Actual costs ─────────────────────────────────────────────────────────────
export function ActualsLedgerNote({ projectId, onRefreshed }) {
  const { db } = useAppConfig()
  const { data, reason, reload } = useAccountingLoad((d) => (projectId ? api.getActualsInfo(d, projectId) : Promise.resolve(null)), [projectId])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  if (!data || quiet(reason) || (!data.connected && !data.ledger_rows)) return null
  async function refresh() {
    setBusy(true); setMessage('')
    try {
      const res = await api.refreshProject(db, projectId)
      setMessage(res.queued ? 'Spend will be read in the next few minutes.' : 'Spend has been read from the ledger.')
      reload(); onRefreshed?.()
    } catch (e) { setMessage(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/30 p-3 text-sm text-blue-900 dark:text-blue-100 space-y-1 mb-4">
      <div className="flex flex-wrap items-center gap-2">
        <span>Spend from {data.connection || 'the ledger'}{data.tracking_code ? ` (${data.tracking_code})` : ''} was last read {when(data.last_read_at)}. Rows marked From ledger are changed in the ledger, not here.</span>
        {data.connected && <button type="button" className={smallBtn} disabled={busy} onClick={refresh}>Refresh now</button>}
      </div>
      {data.overlap_months?.length > 0 && (
        <p className="text-amber-800 dark:text-amber-200">These months have both ledger and manual actual costs — check they are not counted twice: {data.overlap_months.join(', ')}.</p>
      )}
      {message && <p>{message}</p>}
    </div>
  )
}

/** Small label for a cost-actual row that came from the ledger. */
export function FromLedgerBadge() {
  return <span className="inline-block rounded-full px-2 py-0.5 text-xs font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">From ledger</span>
}
