/**
 * v1368 — PMO "Benefits after closure" (B5, B6, B7, B9).
 *   Benefits     every benefit the reader can see after closure (PMO: the organisation; programme / portfolio
 *                managers: their own), with clickable count cards (rule 64; ?filter= works the same), the
 *                "Summarise with AI" button, and Confirm / Send back for proposed ends (comment required, rule 53).
 *   Incomplete closures (Platform)  closures whose benefits are not all handed over (B2).
 *   Settings     review-by months, reminder lead days and escalation days for the organisation, over the Admin
 *                defaults (B7). PMO admin edits; others read. Audit tab, unsaved-changes guard, success modal.
 * Platform /pmo/oversight/benefits-after-closure · Simulator /simulator/pmo/oversight/benefits-after-closure.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlarmClock, AlertTriangle, Hourglass, Trophy } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { useInitialFilterFromQuery } from '@nidus/shared/hooks/useInitialFilterFromQuery'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { formatRegionalDate, formatRegionalNumber } from '@nidus/shared/utils/formatRegionalSettings'
import { formatRegionalDateTime } from '@nidus/shared/utils/registerDateTime'
import {
  benefitPath,
  benefitStatusLabel,
  countRows,
  decideEnd,
  filterRows,
  getBenefitsAfterClosure,
  getSettings,
  progressText,
  saveSettings,
  transitionLabel,
  validateDecision,
  validateSettings,
} from '@nidus/shared/services/benefitsAfterClosureService'
import SimpleRecordList from '../SimpleRecordList'
import DashboardStatCard from '../DashboardStatCard'
import DetailAuditTabList from '../DetailAuditTabList'
import AuditDetailsPanel from '../AuditDetailsPanel'
import AuditCard from '../AuditCard'
import AuditField from '../AuditField'
import FieldLabelWithHelp from '../FieldLabelWithHelp'
import Modal from '../Modal'
import AiBenefitsSummary from './AiBenefitsSummary.jsx'
import { DueBadge, ModuleOff, dangerBtn, inputClass, muted, panel, primaryBtn, secondaryBtn } from './common.jsx'

const FILTERS = ['all', 'due', 'overdue', 'awaiting', 'realised_this_year']
const FILTER_LABELS = {
  all: 'All benefits',
  due: 'Due or due soon',
  overdue: 'Overdue',
  awaiting: 'Awaiting confirmation',
  realised_this_year: 'Realised this year',
}
const STATE_ORDER = { overdue: 0, due: 1, review: 2, due_soon: 3, on_track: 4, awaiting_confirmation: 5, ended: 6 }
const SETTING_FIELDS = ['review_by_months', 'lead_days', 'escalation_days']

function toForm(eff) {
  return {
    review_by_months: String(eff?.review_by_months ?? 12),
    lead_days: String(eff?.lead_days ?? 7),
    escalation_days: String(eff?.escalation_days ?? 14),
  }
}

function SettingsTab({ db }) {
  const fmt = useRegionalFormatSettings(null)
  const { showSuccess, modal } = useSuccessModal()
  const [data, setData] = useState(null)
  const [form, setForm] = useState(toForm(null))
  const [snapshot, setSnapshot] = useState(JSON.stringify(toForm(null)))
  const [sub, setSub] = useState('details')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dirty = JSON.stringify(form) !== snapshot
  useUnsavedChangesGuard(dirty)
  const keys = SETTING_FIELDS.map((f) => `public.benefits_after_closure_settings.${f}`)

  const apply = (d) => {
    setData(d)
    const f = toForm(d?.effective)
    setForm(f)
    setSnapshot(JSON.stringify(f))
  }

  useEffect(() => {
    let cancelled = false
    getSettings(db).then((d) => { if (!cancelled) apply(d) }).catch((e) => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [db])

  const canEdit = Boolean(data?.can_edit)
  const set = (k, v) => setForm((cur) => ({ ...cur, [k]: v }))

  const save = async (inherit = false) => {
    setError('')
    if (!inherit) {
      const problem = validateSettings(form)
      if (problem) {
        setError(problem)
        return
      }
    }
    setSaving(true)
    try {
      apply(await saveSettings(db, form, { inherit }))
      showSuccess({
        recordId: 'Benefits after closure settings',
        subject: 'settings',
        operation: inherit ? 'deleted' : 'updated',
        message: inherit ? 'Your organisation now uses the default values.' : 'Your organisation settings are saved. Reminders use them from tomorrow.',
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const org = data?.organisation
  const field = (i, id, label, min, max) => (
    <div>
      <FieldLabelWithHelp helpKey={keys[i]} htmlFor={id} required>{label}</FieldLabelWithHelp>
      <input id={id} type="number" min={min} max={max} step="1" className={inputClass} value={form[SETTING_FIELDS[i]]}
        onChange={(e) => set(SETTING_FIELDS[i], e.target.value)} />
      <p className={`text-xs mt-1 ${muted}`}>Default {data?.defaults?.[SETTING_FIELDS[i]] ?? '—'}</p>
    </div>
  )
  return (
    <FieldHelpScope helpKeys={keys}>
      <div className={`${panel} p-4 space-y-4`}>
        <DetailAuditTabList activeTab={sub} onChange={setSub} detailsLabel="Settings" ariaLabel="Settings sections" />
        {sub === 'audit' ? (
          org ? (
            <AuditDetailsPanel>
              <AuditCard title="Identity"><AuditField label="Record" value="Organisation settings for Benefits after closure" /></AuditCard>
              <AuditCard title="Classification"><AuditField label="Source" value="Organisation (over the defaults)" /></AuditCard>
              <AuditCard title="Record history">
                <AuditField label="Created" value={org.created_at ? formatRegionalDateTime(org.created_at, fmt) : '—'} />
                <AuditField label="Last updated" value={org.updated_at ? formatRegionalDateTime(org.updated_at, fmt) : '—'} />
                <AuditField label="Updated by" value={org.updated_by_name || '—'} />
              </AuditCard>
            </AuditDetailsPanel>
          ) : (
            <p className="text-sm text-gray-700 dark:text-gray-200 py-4">Audit details appear after this record is saved. Your organisation uses the default values.</p>
          )
        ) : (
          <div className="space-y-4 text-gray-900 dark:text-gray-100">
            <p className={`text-sm ${muted}`}>
              {org ? 'Your organisation has its own values.' : 'Your organisation uses the default values set by the system administrator.'}
              {!canEdit && ' Only a PMO admin can change them.'}
            </p>
            <fieldset disabled={!canEdit || saving} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {field(0, 'bac-months', 'Review tracking after (months)', 1, 120)}
              {field(1, 'bac-lead', 'Remind owners before (days)', 0, 60)}
              {field(2, 'bac-escalation', 'Tell the PMO after (days)', 1, 120)}
            </fieldset>
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} onClick={() => save(false)} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save settings'}</button>
                {org && <button type="button" className={secondaryBtn} onClick={() => save(true)} disabled={saving}>Use the default values</button>}
              </div>
            )}
          </div>
        )}
        {modal}
      </div>
    </FieldHelpScope>
  )
}

export default function BenefitsAfterClosurePage() {
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const { available, loading: accessLoading } = useModuleAccess('benefits_after_closure')
  const initial = useInitialFilterFromQuery(['filter', 'tab'])
  const fmt = useRegionalFormatSettings(null)
  const { showSuccess, modal } = useSuccessModal()
  const [tab, setTab] = useState(['settings', 'closures'].includes(initial.tab) ? initial.tab : 'benefits')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState(FILTERS.includes(initial.filter) ? initial.filter : 'all')
  const [deciding, setDeciding] = useState(null)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const schema = app === 'simulator' ? 'sim' : 'public'

  const load = useCallback(async () => {
    if (!available) return
    try {
      setData(await getBenefitsAfterClosure(db))
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db, available])

  useEffect(() => {
    // Load after the effect returns (state is set in the callback, not in the effect body).
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const rows = useMemo(() => data?.rows || [], [data])
  const counts = useMemo(() => countRows(rows), [rows])
  const visible = useMemo(() => filterRows(rows, filter), [rows, filter])
  const closures = data?.incomplete_closures || []
  const date = (v) => (v ? formatRegionalDate(v, fmt) : '—')
  const num = (n) => formatRegionalNumber(n, fmt)

  const decide = async (confirm) => {
    setBusy(true)
    try {
      await decideEnd(db, deciding.benefit_ref, confirm, comment)
      const ref = deciding.benefit_ref
      setDeciding(null)
      await load()
      showSuccess({ recordId: ref, operation: 'updated', message: confirm ? 'Tracking has ended and the benefit status is updated.' : 'Sent back to the owner. Tracking continues.' })
    } catch (e) {
      setError(e.message)
      setDeciding(null)
    } finally {
      setBusy(false)
    }
  }

  const columns = useMemo(() => [
    { key: 'name', label: 'Benefit', primary: true },
    { key: 'benefit_ref', label: 'ID', render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.benefit_ref}</span> },
    { key: 'project_name', label: app === 'simulator' ? 'Practice project' : 'Project' },
    { key: 'owner_name', label: 'Owner' },
    { key: 'progress', label: 'Current of target', sortValue: (r) => Number(r.current_value) || 0, render: (r) => progressText(r, num) },
    { key: 'next_due_date', label: 'Next due', sortValue: (r) => r.next_due_date || '9999', render: (r) => date(r.next_due_date) },
    { key: 'review_by_date', label: 'Review by', sortValue: (r) => r.review_by_date || '', render: (r) => date(r.review_by_date) },
    { key: 'benefit_status', label: 'Benefit status', sortValue: (r) => benefitStatusLabel(r.benefit_status), render: (r) => benefitStatusLabel(r.benefit_status) },
    { key: 'due_state', label: 'Tracking', sortValue: (r) => STATE_ORDER[r.due_state] ?? 9, render: (r) => <DueBadge state={r.due_state} /> },
    {
      key: 'actions', label: 'Actions', sortValue: () => '',
      render: (r) => (r.due_state === 'awaiting_confirmation' && r.access === 'manage' ? (
        <button type="button" className="px-2 py-1 rounded text-xs font-medium border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
          onClick={(e) => { e.stopPropagation(); setDeciding(r); setComment('') }}>
          Review
        </button>
      ) : '—'),
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [fmt, app])

  const closureColumns = useMemo(() => [
    { key: 'project_name', label: 'Project', primary: true },
    { key: 'project_code', label: 'Code', render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.project_code || '—'}</span> },
    { key: 'transition_status', label: 'Benefits handover', sortValue: (r) => transitionLabel(r.transition_status), render: (r) => transitionLabel(r.transition_status) },
    { key: 'closure_status', label: 'Closure status', render: (r) => String(r.closure_status || '—').replace(/[-_]/g, ' ') },
    { key: 'closure_date', label: 'Closure date', sortValue: (r) => r.closure_date || '', render: (r) => date(r.closure_date) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [fmt])

  const cards = [
    { key: 'due', icon: AlarmClock, value: counts.due },
    { key: 'overdue', icon: AlertTriangle, value: counts.overdue },
    { key: 'awaiting', icon: Hourglass, value: counts.awaiting },
    { key: 'realised_this_year', icon: Trophy, value: counts.realised_this_year },
  ]
  const tabs = [
    { value: 'benefits', label: 'Benefits' },
    ...(app === 'simulator' ? [] : [{ value: 'closures', label: `Incomplete closures (${closures.length})` }]),
    ...(app === 'simulator' ? [] : [{ value: 'settings', label: 'Settings' }]),
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-7xl mx-auto space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Benefits after closure</h1>
          <p className={`text-sm ${muted}`}>
            {app === 'simulator'
              ? 'Practice benefits still being measured after their practice project closed.'
              : 'Benefits still being measured after their project closed: what is due, overdue or waiting for your confirmation, and closures whose benefits are not handed over.'}
          </p>
        </div>
        {accessLoading && <p className={`text-sm ${muted}`}>Loading…</p>}
        {!accessLoading && !available && <ModuleOff />}
        {available && (
          <>
            {tabs.length > 1 && <DetailAuditTabList activeTab={tab} onChange={setTab} tabs={tabs} ariaLabel="Benefits after closure sections" />}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            {tab === 'settings' && app !== 'simulator' && <SettingsTab db={db} />}
            {tab === 'closures' && app !== 'simulator' && (
              <SimpleRecordList
                pageId="benefits-after-closure-closures"
                columns={closureColumns}
                rows={closures}
                loading={loading}
                emptyText="Every closure has its benefits handed over."
                searchPlaceholder="Search projects…"
                exportBaseName="Closures with benefits not handed over"
                rowKey={(r) => r.project_id}
                onRowClick={(r) => navigate(`/platform/projects/${r.project_id}/closure?tab=closure&section=benefits`)}
              />
            )}
            {tab === 'benefits' && (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {cards.map((c) => (
                    <DashboardStatCard
                      key={c.key}
                      label={FILTER_LABELS[c.key]}
                      value={c.value}
                      icon={c.icon}
                      onClick={() => setFilter(c.key)}
                      borderClassName={filter === c.key ? 'border-blue-500 dark:border-blue-400' : undefined}
                    />
                  ))}
                </div>
                {filter !== 'all' && (
                  <p className="text-sm">
                    Showing: <strong>{FILTER_LABELS[filter]}</strong>{' '}
                    <button type="button" className="text-blue-700 dark:text-blue-300 hover:underline" onClick={() => setFilter('all')}>Show all</button>
                  </p>
                )}
                <AiBenefitsSummary rows={visible} />
                <SimpleRecordList
                  pageId={`benefits-after-closure-${app}`}
                  columns={columns}
                  rows={visible}
                  loading={loading}
                  emptyText={rows.length ? 'No benefits match this filter.' : 'No benefits are tracked after closure yet. They appear here when a closing project hands them over.'}
                  searchPlaceholder="Search benefits…"
                  exportBaseName="Benefits after closure"
                  rowKey={(r) => r.benefit_id}
                  onRowClick={(r) => navigate(benefitPath(app, r.benefit_ref))}
                />
              </>
            )}
          </>
        )}
        <FieldHelpScope helpKeys={[`${schema}.benefit_aftercare.decision_comment`]}>
          <Modal
            isOpen={Boolean(deciding)}
            onClose={() => !busy && setDeciding(null)}
            title="Review the proposed end"
            size="md"
            footer={(
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className={secondaryBtn} onClick={() => setDeciding(null)} disabled={busy}>Cancel</button>
                <button type="button" className={dangerBtn} onClick={() => decide(false)} disabled={busy || Boolean(validateDecision(comment))}>Send back</button>
                <button type="button" className={primaryBtn} onClick={() => decide(true)} disabled={busy || Boolean(validateDecision(comment))}>{busy ? 'Saving…' : 'Confirm'}</button>
              </div>
            )}
          >
            <div className="space-y-3 text-gray-900 dark:text-gray-100">
              <p className="text-sm"><strong>{deciding?.name}</strong> · proposed outcome <strong>{benefitStatusLabel(deciding?.proposed_status)}</strong></p>
              <p className={`text-xs ${muted}`}>Open the benefit to read the owner&apos;s closing note and the measurements.</p>
              <div>
                <FieldLabelWithHelp helpKey={`${schema}.benefit_aftercare.decision_comment`} htmlFor="bac-pmo-comment" required>Comment</FieldLabelWithHelp>
                <textarea id="bac-pmo-comment" rows={3} maxLength={2000} className={inputClass} value={comment} onChange={(e) => setComment(e.target.value)} />
              </div>
            </div>
          </Modal>
        </FieldHelpScope>
        {modal}
      </div>
    </div>
  )
}
