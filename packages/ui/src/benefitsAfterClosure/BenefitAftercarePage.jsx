/**
 * v1368 — one benefit after closure (B3, B4, B5).
 * Details · Measurements · History · Audit details (rule 63.1). Actions by access:
 *   owner / PMO   Record a measurement (own routed page, rule 65), End tracking (outcome + closing note),
 *                 Extend tracking (later review-by date + reason)
 *   PMO           Confirm / Send back a proposed end (comment required, rule 53), Change owner
 *   viewer        read only
 * The URL carries the benefit's display ID (rule 16.1). Record export (rule 38 / 38.1).
 * Platform /platform/benefits/my-benefits/:benefitRef · Simulator /simulator/benefits/my-benefits/:benefitRef.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CheckCircle2, ClipboardPlus, Flag, CalendarPlus, UserCog } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { formatRegionalDate, formatRegionalNumber } from '@nidus/shared/utils/formatRegionalSettings'
import { formatRegionalDateTime } from '@nidus/shared/utils/registerDateTime'
import {
  END_STATUSES,
  benefitPath,
  benefitStatusLabel,
  dataQualityLabel,
  decideEnd,
  eventLabel,
  extendTracking,
  frequencyLabel,
  getBenefit,
  proposeEnd,
  reassignOwner,
  validateDecision,
  validateExtend,
  validateProposeEnd,
} from '@nidus/shared/services/benefitsAfterClosureService'
import SimpleRecordList from '../SimpleRecordList'
import DetailAuditTabList from '../DetailAuditTabList'
import AuditDetailsPanel from '../AuditDetailsPanel'
import AuditCard from '../AuditCard'
import AuditField from '../AuditField'
import FieldLabelWithHelp from '../FieldLabelWithHelp'
import RegionalDateInput from '../RegionalDateInput'
import SelectField from '../SelectField'
import Modal from '../Modal'
import ExportRecordMenu from '../ExportRecordMenu'
import { BackButton, DueBadge, ModuleOff, dangerBtn, inputClass, localToday, muted, panel, primaryBtn, secondaryBtn } from './common.jsx'

function Fact({ label, children }) {
  return (
    <div className="py-2 border-b border-gray-100 dark:border-gray-800 grid grid-cols-3 gap-2 text-sm">
      <dt className={muted}>{label}</dt>
      <dd className="col-span-2 text-gray-900 dark:text-gray-100">{children ?? '—'}</dd>
    </div>
  )
}

const OUTCOME_OPTIONS = END_STATUSES.map((s) => ({ value: s, label: benefitStatusLabel(s) }))

export default function BenefitAftercarePage() {
  const { db, app } = useAppConfig()
  const { benefitRef } = useParams()
  const navigate = useNavigate()
  const { available, loading: accessLoading } = useModuleAccess('benefits_after_closure')
  const fmt = useRegionalFormatSettings(null)
  const { showSuccess, modal } = useSuccessModal()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('details')
  const [dialog, setDialog] = useState(null) // 'end' | 'extend' | 'decide' | 'owner'
  const [form, setForm] = useState({})
  const [dialogError, setDialogError] = useState('')
  const [busy, setBusy] = useState(false)
  const schema = app === 'simulator' ? 'sim' : 'public'

  const load = useCallback(async () => {
    if (!available || !benefitRef) return
    try {
      setData(await getBenefit(db, benefitRef))
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [db, benefitRef, available])

  useEffect(() => {
    // Load after the effect returns (state is set in the callback, not in the effect body).
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const b = data?.benefit || {}
  const ac = data?.aftercare || {}
  const access = data?.access
  const canRecord = access === 'record' || access === 'manage'
  const canManage = access === 'manage'
  const tracking = ac.state === 'tracking'
  const date = (v) => (v ? formatRegionalDate(v, fmt) : '—')
  const dateTime = (v) => (v ? formatRegionalDateTime(v, fmt) : '—')
  const num = (n) => (n === null || n === undefined || n === '' ? '—' : formatRegionalNumber(Number(n), fmt))
  const ref = b.benefit_ref || benefitRef

  const measurementColumns = useMemo(() => [
    { key: 'measurement_date', label: 'Measured on', primary: true, sortValue: (r) => r.measurement_date, render: (r) => date(r.measurement_date) },
    { key: 'measurement_value', label: 'Value', sortValue: (r) => Number(r.measurement_value) || 0, render: (r) => num(r.measurement_value) },
    { key: 'data_quality', label: 'Data quality', render: (r) => dataQualityLabel(r.data_quality) },
    { key: 'notes', label: 'Notes', render: (r) => r.notes || '—' },
    { key: 'recorded_by', label: 'Recorded by', render: (r) => r.recorded_by || '—' },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [fmt])

  const historyColumns = useMemo(() => [
    { key: 'created_at', label: 'When', primary: true, sortValue: (r) => r.created_at, render: (r) => dateTime(r.created_at) },
    { key: 'event_type', label: 'What', sortValue: (r) => eventLabel(r.event_type), render: (r) => eventLabel(r.event_type) },
    {
      key: 'details', label: 'Details', sortValue: () => '',
      render: (r) => {
        const d = r.details || {}
        if (r.event_type === 'extend') return `Review by ${date(d.to)} — ${d.reason || ''}`
        if (r.event_type === 'end_sent_back' || r.event_type === 'end_confirmed') return d.comment || '—'
        if (r.event_type === 'end_proposed') return benefitStatusLabel(d.status)
        if (r.event_type === 'measurement') return `${num(d.value)} on ${date(d.measurement_date)}`
        if (r.event_type === 'handover' || r.event_type === 'advance') return d.next_due_date ? `Next due ${date(d.next_due_date)}` : '—'
        return '—'
      },
    },
    { key: 'actor', label: 'By', render: (r) => r.actor || '—' },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [fmt])

  const open = (kind) => {
    setDialogError('')
    setDialog(kind)
    if (kind === 'end') setForm({ status: '', note: '' })
    if (kind === 'extend') setForm({ date: '', reason: '' })
    if (kind === 'decide') setForm({ comment: '' })
    if (kind === 'owner') setForm({ owner: b.owner_id || '' })
  }

  const run = async (fn, message) => {
    setBusy(true)
    setDialogError('')
    try {
      await fn()
      setDialog(null)
      await load()
      showSuccess({ recordId: ref, operation: 'updated', message })
    } catch (e) {
      setDialogError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const exportSections = [
    {
      title: 'Benefit',
      fields: [
        { key: 'benefit_ref', label: 'ID', fact: true },
        { key: 'name', label: 'Benefit', fact: true },
        { key: 'project', label: app === 'simulator' ? 'Practice project' : 'Project', fact: true },
        { key: 'owner', label: 'Owner', fact: true },
        { key: 'frequency', label: 'Measure', fact: true },
        { key: 'current', label: 'Current value', fact: true },
        { key: 'target', label: 'Target', fact: true },
        { key: 'next_due', label: 'Next due', fact: true },
        { key: 'review_by', label: 'Review by', fact: true },
        { key: 'status', label: 'Status', fact: true },
      ],
    },
    {
      title: 'Measurements',
      fields: [{
        key: 'measurements',
        label: 'Measurements',
        table: {
          headers: ['Measured on', 'Value', 'Data quality', 'Notes'],
          rows: (data?.measurements || []).map((m) => [date(m.measurement_date), num(m.measurement_value), dataQualityLabel(m.data_quality), m.notes || '—']),
        },
      }],
    },
  ]
  const exportRecord = {
    benefit_ref: ref,
    name: b.name,
    project: b.project_name,
    owner: b.owner_name,
    frequency: frequencyLabel(b.frequency),
    current: num(b.current_value),
    target: num(b.target_value),
    next_due: date(b.next_due_date),
    review_by: date(b.review_by_date),
    status: `${benefitStatusLabel(b.benefit_status)} · ${b.due_state ? b.due_state.replace(/_/g, ' ') : ''}`,
    measurements: (data?.measurements || []).map((m) => `${m.measurement_date}: ${m.measurement_value}`).join('\n'),
  }

  const keys = [
    `${schema}.benefit_aftercare.proposed_status`, `${schema}.benefit_aftercare.closing_note`,
    `${schema}.benefit_aftercare.decision_comment`, `${schema}.benefit_aftercare_events.reason`,
    `${schema}.benefit_aftercare.new_review_by_date`, `${schema}.benefit_aftercare.owner_user_id`,
  ]

  const dialogFooter = (onConfirm, label, disabled, extra = null) => (
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={secondaryBtn} onClick={() => setDialog(null)} disabled={busy}>Cancel</button>
      {extra}
      <button type="button" className={primaryBtn} onClick={onConfirm} disabled={busy || disabled}>{busy ? 'Saving…' : label}</button>
    </div>
  )

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <BackButton label="Back to My benefits" />
        {accessLoading && <p className={`text-sm ${muted}`}>Loading…</p>}
        {!accessLoading && !available && <ModuleOff />}
        {available && error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {available && data && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{b.name}</h1>
                <p className={`text-sm ${muted}`}>
                  <span className="font-mono text-blue-600 dark:text-blue-400">{ref}</span> · {b.project_name}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <DueBadge state={b.due_state} />
                <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Benefit ${ref}`} />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {canRecord && tracking && (
                <button type="button" className={primaryBtn} onClick={() => navigate(`${benefitPath(app, ref)}/record`)}>
                  <ClipboardPlus className="h-4 w-4" aria-hidden="true" /> Record a measurement
                </button>
              )}
              {canRecord && tracking && (
                <button type="button" className={secondaryBtn} onClick={() => open('end')}>
                  <Flag className="h-4 w-4" aria-hidden="true" /> End tracking
                </button>
              )}
              {canRecord && tracking && (
                <button type="button" className={secondaryBtn} onClick={() => open('extend')}>
                  <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Extend tracking
                </button>
              )}
              {canManage && ac.state === 'end_proposed' && (
                <button type="button" className={primaryBtn} onClick={() => open('decide')}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Review the proposed end
                </button>
              )}
              {canManage && ac.state !== 'ended' && (data.members || []).length > 0 && (
                <button type="button" className={secondaryBtn} onClick={() => open('owner')}>
                  <UserCog className="h-4 w-4" aria-hidden="true" /> Change owner
                </button>
              )}
            </div>
            {ac.state === 'end_proposed' && (
              <div className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-900/30 p-3 text-sm">
                End of tracking proposed as <strong>{benefitStatusLabel(ac.proposed_status)}</strong>: {ac.closing_note}
                {!canManage && ' A PMO admin will confirm it or send it back.'}
              </div>
            )}
            {ac.state === 'tracking' && ac.decision_comment && ac.decided_at && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/30 p-3 text-sm">
                Sent back by the PMO: {ac.decision_comment}
              </div>
            )}

            <DetailAuditTabList
              activeTab={tab}
              onChange={setTab}
              tabs={[
                { value: 'details', label: 'Details' },
                { value: 'measurements', label: `Measurements (${(data.measurements || []).length})` },
                { value: 'history', label: 'History' },
                { value: 'audit', label: 'Audit details' },
              ]}
              ariaLabel="Benefit sections"
            />
            {tab === 'details' && (
              <dl className={`${panel} px-4`}>
                <Fact label="Owner">{b.owner_name}</Fact>
                <Fact label="Measure">{frequencyLabel(b.frequency)}</Fact>
                <Fact label="Baseline">{num(b.baseline_value)}{b.unit ? ` ${b.unit}` : ''}</Fact>
                <Fact label="Target">{num(b.target_value)}{b.unit ? ` ${b.unit}` : ''}</Fact>
                <Fact label="Current value">{num(b.current_value)}{b.unit ? ` ${b.unit}` : ''}</Fact>
                <Fact label="Last measured">{date(b.last_measured_date)}</Fact>
                <Fact label="Next measurement due">{b.frequency === 'on_demand' ? 'Only when asked' : date(b.next_due_date)}</Fact>
                <Fact label="Review tracking by">{date(b.review_by_date)}</Fact>
                <Fact label="Benefit status">{benefitStatusLabel(b.benefit_status)}</Fact>
                {b.realized_value !== null && b.realized_value !== undefined && <Fact label="Realised value">{num(b.realized_value)}</Fact>}
              </dl>
            )}
            {tab === 'measurements' && (
              <SimpleRecordList
                pageId={`benefit-measurements-${app}`}
                columns={measurementColumns}
                rows={data.measurements || []}
                emptyText="No measurements yet."
                searchPlaceholder="Search measurements…"
                exportBaseName={`Benefit ${ref} measurements`}
                rowKey={(r) => r.id}
              />
            )}
            {tab === 'history' && (
              <SimpleRecordList
                pageId={`benefit-history-${app}`}
                columns={historyColumns}
                rows={data.history || []}
                emptyText="No history yet."
                searchPlaceholder="Search history…"
                exportBaseName={`Benefit ${ref} history`}
                rowKey={(r) => `${r.created_at}-${r.event_type}`}
              />
            )}
            {tab === 'audit' && (
              <AuditDetailsPanel>
                <AuditCard title="Identity">
                  <AuditField label="ID" value={ref} />
                  <AuditField label="Benefit" value={b.name} />
                </AuditCard>
                <AuditCard title="Classification">
                  <AuditField label={app === 'simulator' ? 'Practice project' : 'Project'} value={b.project_code || b.project_name} />
                  <AuditField label="Tracking" value={ac.state ? ac.state.replace(/_/g, ' ') : '—'} />
                  <AuditField label="Your access" value={access === 'manage' ? 'PMO (manage)' : access === 'record' ? 'Owner (record)' : 'View only'} />
                </AuditCard>
                <AuditCard title="Record history">
                  <AuditField label="Handed over" value={dateTime(ac.handed_over_at)} />
                  {ac.handed_over_by_name && <AuditField label="Handed over by" value={ac.handed_over_by_name} />}
                  <AuditField label="End proposed" value={dateTime(ac.proposed_at)} />
                  <AuditField label="Decided" value={dateTime(ac.decided_at)} />
                  {ac.decided_by_name && <AuditField label="Decided by" value={ac.decided_by_name} />}
                  <AuditField label="Last updated" value={dateTime(ac.updated_at)} />
                </AuditCard>
              </AuditDetailsPanel>
            )}
          </>
        )}

        <FieldHelpScope helpKeys={keys}>
          <Modal
            isOpen={dialog === 'end'}
            onClose={() => !busy && setDialog(null)}
            title="End tracking"
            size="md"
            footer={dialogFooter(
              () => run(() => proposeEnd(db, ref, form.status, form.note), canManage ? 'The end of tracking is proposed. Confirm it to close the benefit.' : 'The end of tracking is proposed. The PMO will confirm it or send it back.'),
              'Propose the end',
              Boolean(validateProposeEnd(form.status, form.note)),
            )}
          >
            <div className="space-y-3 text-gray-900 dark:text-gray-100">
              <div>
                <FieldLabelWithHelp helpKey={keys[0]} htmlFor="bac-outcome" required>Outcome</FieldLabelWithHelp>
                <SelectField id="bac-outcome" options={OUTCOME_OPTIONS} value={form.status || ''} onChange={(v) => setForm((f) => ({ ...f, status: v }))} placeholder="Choose the outcome…" />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={keys[1]} htmlFor="bac-note" required>Closing note</FieldLabelWithHelp>
                <textarea id="bac-note" rows={4} maxLength={2000} className={inputClass} value={form.note || ''} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
              </div>
              {dialogError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{dialogError}</p>}
            </div>
          </Modal>

          <Modal
            isOpen={dialog === 'extend'}
            onClose={() => !busy && setDialog(null)}
            title="Extend tracking"
            size="md"
            footer={dialogFooter(
              () => run(() => extendTracking(db, ref, form.date, form.reason, { current: b.review_by_date, today: localToday() }), 'Tracking is extended.'),
              'Extend',
              Boolean(validateExtend(form.date, form.reason, { current: b.review_by_date })),
            )}
          >
            <div className="space-y-3 text-gray-900 dark:text-gray-100">
              <p className={`text-sm ${muted}`}>Current review-by date: {date(b.review_by_date)}</p>
              <div>
                <FieldLabelWithHelp helpKey={keys[4]} htmlFor="bac-new-date" required>New review-by date</FieldLabelWithHelp>
                <RegionalDateInput id="bac-new-date" value={form.date || ''} min={b.review_by_date} onChange={(v) => setForm((f) => ({ ...f, date: v }))} />
              </div>
              <div>
                <FieldLabelWithHelp helpKey={keys[3]} htmlFor="bac-reason" required>Reason for extending</FieldLabelWithHelp>
                <textarea id="bac-reason" rows={3} maxLength={1000} className={inputClass} value={form.reason || ''} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
              </div>
              {dialogError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{dialogError}</p>}
            </div>
          </Modal>

          <Modal
            isOpen={dialog === 'decide'}
            onClose={() => !busy && setDialog(null)}
            title="Review the proposed end"
            size="md"
            footer={dialogFooter(
              () => run(() => decideEnd(db, ref, true, form.comment), 'Tracking has ended and the benefit status is updated.'),
              'Confirm',
              Boolean(validateDecision(form.comment)),
              <button type="button" className={dangerBtn} disabled={busy || Boolean(validateDecision(form.comment))}
                onClick={() => run(() => decideEnd(db, ref, false, form.comment), 'Sent back to the owner. Tracking continues.')}>
                Send back
              </button>,
            )}
          >
            <div className="space-y-3 text-gray-900 dark:text-gray-100">
              <p className="text-sm">
                Proposed outcome: <strong>{benefitStatusLabel(ac.proposed_status)}</strong>
                {ac.proposed_by_name ? ` by ${ac.proposed_by_name}` : ''}.
              </p>
              <p className="text-sm rounded border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-2">{ac.closing_note || '—'}</p>
              <div>
                <FieldLabelWithHelp helpKey={keys[2]} htmlFor="bac-comment" required>Comment</FieldLabelWithHelp>
                <textarea id="bac-comment" rows={3} maxLength={2000} className={inputClass} value={form.comment || ''} onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))} />
              </div>
              {dialogError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{dialogError}</p>}
            </div>
          </Modal>

          <Modal
            isOpen={dialog === 'owner'}
            onClose={() => !busy && setDialog(null)}
            title="Change owner"
            size="md"
            footer={dialogFooter(
              () => run(() => reassignOwner(db, ref, form.owner), 'The new owner will get the reminders from now on.'),
              'Change owner',
              !form.owner || form.owner === b.owner_id,
            )}
          >
            <div className="space-y-3 text-gray-900 dark:text-gray-100">
              <FieldLabelWithHelp helpKey={keys[5]} htmlFor="bac-owner" required listOptions={false}>Owner after closure</FieldLabelWithHelp>
              <SelectField id="bac-owner" options={(data?.members || []).map((m) => ({ value: m.id, label: m.name }))}
                value={form.owner || ''} onChange={(v) => setForm((f) => ({ ...f, owner: v }))} placeholder="Choose the owner…" forceSearchable />
              {dialogError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{dialogError}</p>}
            </div>
          </Modal>
        </FieldHelpScope>
        {modal}
      </div>
    </div>
  )
}
