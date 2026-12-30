/**
 * v1365 — one early warning (E7, rules 16.1 / 63.1 / 65 / 73 / 38.1): routed page with the display ID in
 * the URL (…/early-warning/EW-0003), Details and Audit details tabs, acknowledgement with a required note
 * (the warning keeps counting for the level but stops notifying), the signal's recent history and a record
 * export. Simulator: the "What a PM would do" tip (E9).
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Lightbulb } from 'lucide-react'
import { usePlanning } from '@nidus/planning/context/PlanningContext.jsx'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import EarlyWarningBadge from '@nidus/ui/EarlyWarningBadge'
import ExportRecordMenu from '@nidus/ui/ExportRecordMenu'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import {
  acknowledgeWarning,
  formatSignalValue,
  getWarningDetail,
  levelLabel,
} from '@nidus/shared/services/earlyWarningService'
import TrendChart from './TrendChart.jsx'
import {
  ErrorNotice, GROUP_LABELS, ModuleOffNotice, card, fmtDate, fmtDateTime, muted, primaryBtn,
  useEarlyWarningAccess, useEarlyWarningDb,
} from './earlyWarningCommon.jsx'

export default function EarlyWarningDetailPage() {
  const { warningId } = useParams()
  const { isSim } = usePlanning()
  const navigate = useNavigate()
  const { db } = useEarlyWarningDb()
  const { available, loading: accessLoading } = useEarlyWarningAccess()
  const { showSuccess, modal } = useSuccessModal()
  const [w, setW] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('details')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const settings = useRegionalFormatSettings(w?.project?.id && !isSim ? w.project.id : null)
  const noteKey = `${isSim ? 'sim' : 'public'}.early_warning_warnings.acknowledgement_note`

  useUnsavedChangesGuard(note.trim() !== '')

  useEffect(() => {
    if (!available || !warningId) return undefined
    let cancelled = false
    getWarningDetail(db, warningId)
      .then((detail) => { if (!cancelled) { setError(''); setW(detail) } })
      .catch((e) => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [db, warningId, available])

  const acknowledge = async () => {
    setSaving(true)
    setError('')
    try {
      const updated = await acknowledgeWarning(db, w.id, note)
      setW(updated)
      setNote('')
      showSuccess({ recordId: updated.display_id || updated.id, operation: 'updated', message: 'Warning acknowledged. It stays open until the signal recovers, but sends no more notifications.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const status = w ? (w.closed_on ? 'Closed' : w.acknowledged_at ? 'Acknowledged' : 'Open') : ''
  const unit = w?.signal?.unit

  const exportSections = useMemo(() => [
    {
      title: 'Warning',
      fields: [
        { key: 'display_id', label: 'Warning ID', fact: true },
        { key: 'project', label: 'Project', fact: true },
        { key: 'signal', label: 'Signal', fact: true },
        { key: 'level', label: 'Level', fact: true },
        { key: 'status', label: 'Status', fact: true },
        { key: 'value', label: 'Measured value', fact: true },
        { key: 'opened_on', label: 'Opened', fact: true },
        { key: 'closed_on', label: 'Closed', fact: true },
        { key: 'reason', label: 'Reason' },
        { key: 'next_step', label: 'Suggested next step' },
      ],
    },
    {
      title: 'Acknowledgement',
      fields: [
        { key: 'acknowledged_by', label: 'Acknowledged by', fact: true },
        { key: 'acknowledged_at', label: 'Acknowledged on', fact: true },
        { key: 'acknowledgement_note', label: 'Note' },
      ],
    },
  ], [])
  const exportRecord = w ? {
    display_id: w.display_id || '',
    project: `${w.project?.name || ''} (${w.project?.code || ''})`,
    signal: w.signal?.label || w.signal_code,
    level: levelLabel(w.level),
    status,
    value: formatSignalValue(w.value, unit),
    opened_on: fmtDate(w.opened_on, settings),
    closed_on: w.closed_on ? fmtDate(w.closed_on, settings) : '',
    reason: w.reason,
    next_step: w.next_step,
    acknowledged_by: w.acknowledged_by_name || '',
    acknowledged_at: w.acknowledged_at ? fmtDateTime(w.acknowledged_at, settings) : '',
    acknowledgement_note: w.acknowledgement_note || '',
  } : null

  return (
    <FieldHelpScope helpKeys={[noteKey]}>
      <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
        <div className="max-w-4xl mx-auto space-y-4">
          <button type="button" onClick={() => navigate(-1)}
            className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2">
            <ArrowLeft className="h-4 w-4" />
            Back to Early Warning
          </button>
          {accessLoading && <p className={`text-sm ${muted}`}>Loading…</p>}
          {!accessLoading && !available && <ModuleOffNotice />}
          <ErrorNotice message={error} />

          {w && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {w.signal?.label} <span className="font-mono text-blue-600 dark:text-blue-400 text-base">{w.display_id}</span>
                  </h1>
                  <p className={`text-sm ${muted}`}>{w.project?.name} · {status}</p>
                </div>
                <div className="flex items-center gap-2">
                  <EarlyWarningBadge level={w.level} size="md" />
                  <ExportRecordMenu sections={exportSections} record={exportRecord} baseFilename={`Early warning ${w.display_id || ''}`.trim()} />
                </div>
              </div>

              <DetailAuditTabList activeTab={tab} onChange={setTab} detailsLabel="Details" />

              {tab === 'details' && (
                <div className="space-y-4">
                  <section className={`${card} p-4 space-y-3`}>
                    <div>
                      <h2 className="text-sm font-semibold">Why</h2>
                      <p className="text-sm text-gray-800 dark:text-gray-200">{w.reason}</p>
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold">Suggested next step</h2>
                      <p className="text-sm text-gray-800 dark:text-gray-200">{w.next_step}</p>
                    </div>
                    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      <div><dt className={`text-xs ${muted}`}>Measured</dt><dd>{formatSignalValue(w.value, unit)}</dd></div>
                      <div><dt className={`text-xs ${muted}`}>Opened</dt><dd>{fmtDate(w.opened_on, settings)}</dd></div>
                      <div><dt className={`text-xs ${muted}`}>Last seen</dt><dd>{fmtDate(w.last_seen_on, settings)}</dd></div>
                      <div><dt className={`text-xs ${muted}`}>Closed</dt><dd>{w.closed_on ? fmtDate(w.closed_on, settings) : 'Still open'}</dd></div>
                    </dl>
                    {isSim && w.signal?.tip && (
                      <p className="flex gap-2 text-sm text-gray-700 dark:text-gray-300 bg-blue-50 dark:bg-blue-900/20 rounded-md p-3">
                        <Lightbulb className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-300" aria-hidden="true" />
                        <span><strong>What a PM would do:</strong> {w.signal.tip}</span>
                      </p>
                    )}
                  </section>

                  <section className={`${card} p-4 space-y-2`}>
                    <h2 className="text-sm font-semibold">Recent history of this signal</h2>
                    <TrendChart points={(w.history || []).map((p) => ({ date: p.measured_on, value: p.value === null ? null : Number(p.value), result: p.result }))}
                      label={w.signal?.label || ''} formatValue={(v) => formatSignalValue(v, unit)} />
                  </section>

                  <section className={`${card} p-4 space-y-3`}>
                    <h2 className="text-sm font-semibold">Acknowledgement</h2>
                    {w.acknowledged_at ? (
                      <div className="text-sm space-y-1">
                        <p>{w.acknowledgement_note}</p>
                        <p className={`text-xs ${muted}`}>{w.acknowledged_by_name || 'Someone'} · {fmtDateTime(w.acknowledged_at, settings)}</p>
                      </div>
                    ) : w.closed_on ? (
                      <p className={`text-sm ${muted}`}>This warning closed on its own when the signal recovered.</p>
                    ) : w.can_manage ? (
                      <div className="space-y-2">
                        <FieldLabelWithHelp helpKey={noteKey} htmlFor="ew-ack-note" required maxLength={2000}
                          className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                          What is being done <span className="text-red-600">*</span>
                        </FieldLabelWithHelp>
                        <textarea id="ew-ack-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
                          className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100" />
                        <button type="button" className={primaryBtn} onClick={acknowledge} disabled={saving || note.trim().length < 3}>
                          {saving ? 'Saving…' : 'Acknowledge'}
                        </button>
                      </div>
                    ) : (
                      <p className={`text-sm ${muted}`}>Not acknowledged yet. The project manager or a PMO admin can acknowledge it.</p>
                    )}
                  </section>
                </div>
              )}

              {tab === 'audit' && (
                <AuditDetailsPanel>
                  <AuditCard title="Identity">
                    <AuditField label="Warning ID" value={w.display_id || 'Assigned shortly'} />
                    <AuditField label="Project" value={w.project?.code || w.project?.name} />
                  </AuditCard>
                  <AuditCard title="Classification">
                    <AuditField label="Signal" value={w.signal?.label} />
                    <AuditField label="Group" value={GROUP_LABELS[w.signal?.group] || w.signal?.group} />
                    <AuditField label="Level" value={levelLabel(w.level)} />
                    <AuditField label="Highest level reached" value={levelLabel(w.highest_level)} />
                    <AuditField label="Status" value={status} />
                  </AuditCard>
                  <AuditCard title="Record history">
                    <AuditField label="Created" value={fmtDateTime(w.created_at, settings)} />
                    <AuditField label="Last updated" value={fmtDateTime(w.updated_at, settings)} />
                    <AuditField label="Project manager notified" value={w.notified_at ? fmtDateTime(w.notified_at, settings) : 'Not notified'} />
                    <AuditField label="Acknowledged by" value={w.acknowledged_by_name || '—'} />
                    <AuditField label="Acknowledged on" value={w.acknowledged_at ? fmtDateTime(w.acknowledged_at, settings) : '—'} />
                    <AuditField label="Closed" value={w.closed_on ? fmtDate(w.closed_on, settings) : '—'} />
                  </AuditCard>
                </AuditDetailsPanel>
              )}
              {modal}
            </>
          )}
          {!w && !error && available && !accessLoading && <p className={`text-sm ${muted}`}>Loading warning…</p>}
        </div>
      </div>
    </FieldHelpScope>
  )
}
