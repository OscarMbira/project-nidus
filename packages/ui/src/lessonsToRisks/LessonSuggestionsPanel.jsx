/**
 * v1367 — "Lessons from similar projects" panel inside the risk register (Platform RiskRegisterView,
 * Simulator PracticeRiskRegister). Two lists from one server call (rule 66):
 *   Suggested risks — challenge lessons from the organisation's other projects (Simulator: the learner's other
 *                     practice projects plus the example library), with why each was suggested (L1–L3).
 *   Tips            — success / best-practice lessons, read only (L3).
 * Risk editors can "Add as risk" (opens the create page filled in, L5) or Dismiss with a reason (L7);
 * "Show dismissed" lists dismissed lessons with Restore. Others read only (L9). Hidden when the module is off.
 * Table-List by default with a Card toggle, search, # numbers, sortable headers and export (SimpleRecordList).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Lightbulb, RotateCcw, X } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import {
  DISMISS_REASONS,
  dismissLesson,
  dismissReasonLabel,
  getSuggestions,
  matchReasonsText,
  restoreLesson,
  scorePercent,
  validateDismiss,
} from '@nidus/shared/services/lessonsToRisksService'
import SimpleRecordList from '../SimpleRecordList'
import DetailAuditTabList from '../DetailAuditTabList'
import FieldLabelWithHelp from '../FieldLabelWithHelp'
import Modal from '../Modal'

const muted = 'text-gray-500 dark:text-gray-400'
const textBtn = 'inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium'
const inputClass = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm'

function helpKey(app, column) {
  return `${app === 'simulator' ? 'sim' : 'public'}.lesson_suggestion_decisions.${column}`
}

function Summary({ row }) {
  const text = [row.summary, row.recommendations ? `Recommended: ${row.recommendations}` : ''].filter(Boolean).join(' — ')
  if (!text) return <span className={muted}>—</span>
  return <span className="line-clamp-2 text-sm" title={text}>{text}</span>
}

export default function LessonSuggestionsPanel({ projectRef, onAccept, className = '' }) {
  const { db, app } = useAppConfig()
  const { available, loading: accessLoading } = useModuleAccess('lessons_to_risks')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('risks')
  const [showDismissed, setShowDismissed] = useState(false)
  const [dismissing, setDismissing] = useState(null)
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [dialogError, setDialogError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!projectRef || !available) return
    // No synchronous state change before the first await (react-hooks/set-state-in-effect): the list keeps
    // showing until the new result arrives.
    try {
      const next = await getSuggestions(db, projectRef, showDismissed)
      setData(next)
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db, projectRef, available, showDismissed])

  useEffect(() => { load() }, [load])

  const canAct = Boolean(data?.can_act)

  const openDismiss = (row) => {
    setDismissing(row)
    setReason('')
    setNote('')
    setDialogError('')
  }

  const confirmDismiss = async () => {
    const problem = validateDismiss(reason, note)
    if (problem) {
      setDialogError(problem)
      return
    }
    setBusy(true)
    try {
      await dismissLesson(db, projectRef, dismissing.lesson_ref, reason, note)
      setDismissing(null)
      await load()
    } catch (e) {
      setDialogError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const restore = async (row) => {
    setBusy(true)
    setError('')
    try {
      await restoreLesson(db, projectRef, row.lesson_ref)
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const baseColumns = useMemo(() => [
    { key: 'title', label: 'Lesson', primary: true },
    { key: 'source_project_name', label: 'From' },
    { key: 'summary', label: 'Summary', sortValue: (r) => r.summary || '', render: (r) => <Summary row={r} /> },
    { key: 'reasons', label: 'Why suggested', sortValue: (r) => matchReasonsText(r.reasons), render: (r) => matchReasonsText(r.reasons) || '—' },
    { key: 'score', label: 'Match', sortValue: (r) => Number(r.score) || 0, render: (r) => scorePercent(r.score) },
  ], [])

  const riskColumns = useMemo(() => [
    ...baseColumns,
    ...(canAct ? [{
      key: 'actions', label: 'Actions', sortValue: () => '',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          <button type="button" className={`${textBtn} bg-blue-600 text-white hover:bg-blue-700`} disabled={busy}
            onClick={(e) => { e.stopPropagation(); onAccept?.(r.lesson_ref) }}>
            Add as risk
          </button>
          <button type="button" className={`${textBtn} border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700`}
            disabled={busy} onClick={(e) => { e.stopPropagation(); openDismiss(r) }}>
            <X className="h-3 w-3" aria-hidden="true" /> Dismiss
          </button>
        </div>
      ),
    }] : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [baseColumns, canAct, busy, onAccept])

  const dismissedColumns = useMemo(() => [
    { key: 'title', label: 'Lesson', primary: true },
    { key: 'source_project_name', label: 'From' },
    { key: 'reason_code', label: 'Reason', sortValue: (r) => dismissReasonLabel(r.reason_code), render: (r) => dismissReasonLabel(r.reason_code) },
    { key: 'note', label: 'Note' },
    ...(canAct ? [{
      key: 'actions', label: 'Actions', sortValue: () => '',
      render: (r) => (
        <button type="button" className={`${textBtn} border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700`}
          disabled={busy} onClick={(e) => { e.stopPropagation(); restore(r) }}>
          <RotateCcw className="h-3 w-3" aria-hidden="true" /> Restore
        </button>
      ),
    }] : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [canAct, busy])

  if (accessLoading || !available) return null

  const risks = data?.risks || []
  const tips = data?.tips || []
  const tabs = [
    { value: 'risks', label: `Suggested risks (${risks.length})` },
    { value: 'tips', label: `Tips from similar projects (${tips.length})` },
  ]

  return (
    <section className={`rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-3 ${className}`}
      aria-label="Lessons from similar projects">
      <div>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Lessons from similar projects</h2>
        <p className={`text-sm ${muted}`}>
          {app === 'simulator'
            ? 'Problems from your other practice projects and from example projects, ready to turn into risks.'
            : 'Problems other projects in your organisation recorded as lessons, ready to turn into risks.'}
          {!canAct && data && ' You can read these; the project manager or a risk manager adds or dismisses them.'}
        </p>
      </div>

      {data?.learning_tip && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/30 p-3 text-sm text-amber-900 dark:text-amber-100">
          <Lightbulb className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{data.learning_tip}</span>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>
      )}

      <DetailAuditTabList activeTab={tab} onChange={setTab} tabs={tabs} ariaLabel="Lesson suggestion lists" />

      {tab === 'risks' && (
        <>
          <SimpleRecordList
            pageId={`lesson-suggestions-${app}`}
            columns={riskColumns}
            rows={risks}
            loading={loading}
            emptyText={data?.accepted_count ? 'No more suggestions. Lessons already added as risks are not shown again.' : 'No lessons from similar projects yet.'}
            searchPlaceholder="Search suggested lessons…"
            exportBaseName="Lesson suggestions"
            rowKey={(r) => `${r.source}-${r.lesson_id}`}
          />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="inline-flex items-center gap-2" data-help="exempt">
              <input type="checkbox" checked={showDismissed} onChange={(e) => setShowDismissed(e.target.checked)} />
              Show dismissed{data?.dismissed_count ? ` (${data.dismissed_count})` : ''}
            </label>
            {data?.accepted_count > 0 && <span className={muted}>{data.accepted_count} already added as risks</span>}
          </div>
          {showDismissed && (
            <SimpleRecordList
              pageId={`lesson-suggestions-dismissed-${app}`}
              columns={dismissedColumns}
              rows={data?.dismissed || []}
              loading={loading}
              emptyText="No dismissed lessons."
              searchPlaceholder="Search dismissed lessons…"
              exportBaseName="Dismissed lessons"
              rowKey={(r) => `${r.source}-${r.lesson_id}`}
            />
          )}
        </>
      )}

      {tab === 'tips' && (
        <SimpleRecordList
          pageId={`lesson-tips-${app}`}
          columns={baseColumns}
          rows={tips}
          loading={loading}
          emptyText="No tips from similar projects yet."
          searchPlaceholder="Search tips…"
          exportBaseName="Lesson tips"
          rowKey={(r) => `${r.source}-${r.lesson_id}`}
        />
      )}

      <Modal
        isOpen={Boolean(dismissing)}
        onClose={() => !busy && setDismissing(null)}
        title="Dismiss this lesson"
        size="md"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100 bg-white dark:bg-gray-800"
              onClick={() => setDismissing(null)} disabled={busy}>Cancel</button>
            <button type="button" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm disabled:opacity-50"
              onClick={confirmDismiss} disabled={busy || !reason}>{busy ? 'Saving…' : 'Dismiss'}</button>
          </div>
        )}
      >
        <FieldHelpScope helpKeys={[helpKey(app, 'reason_code'), helpKey(app, 'note')]}>
          <div className="space-y-3 text-gray-900 dark:text-gray-100">
            <p className="text-sm"><strong>{dismissing?.title}</strong></p>
            <div>
              <FieldLabelWithHelp helpKey={helpKey(app, 'reason_code')} htmlFor="ltr-dismiss-reason" required>Reason</FieldLabelWithHelp>
              <select id="ltr-dismiss-reason" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Choose a reason</option>
                {DISMISS_REASONS.map((r) => <option key={r} value={r}>{dismissReasonLabel(r)}</option>)}
              </select>
            </div>
            <div>
              <FieldLabelWithHelp helpKey={helpKey(app, 'note')} htmlFor="ltr-dismiss-note" required={reason === 'other'}>Note</FieldLabelWithHelp>
              <textarea id="ltr-dismiss-note" rows={3} maxLength={1000} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            {dialogError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{dialogError}</p>}
          </div>
        </FieldHelpScope>
      </Modal>
    </section>
  )
}
