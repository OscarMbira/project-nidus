/**
 * v1368 — "My benefits" (B6): the benefits the signed-in person owns after their project closed.
 * Count cards filter the list (rule 64; ?filter=due|overdue|awaiting from the home card works the same).
 * A row opens the benefit page, where the owner records a measurement or ends / extends tracking.
 * Simulator: the learner's practice benefits (and, as practice PMO, those of their practice projects), plus
 * "Advance one period" per practice project (B11) so a measurement falls due without waiting.
 * Platform /platform/benefits/my-benefits · Simulator /simulator/benefits/my-benefits.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlarmClock, AlertTriangle, FastForward, Hourglass, ListChecks } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { useInitialFilterFromQuery } from '@nidus/shared/hooks/useInitialFilterFromQuery'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { formatRegionalDate, formatRegionalNumber } from '@nidus/shared/utils/formatRegionalSettings'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import {
  advancePeriod,
  benefitPath,
  countRows,
  filterRows,
  frequencyLabel,
  getMyBenefits,
  progressText,
} from '@nidus/shared/services/benefitsAfterClosureService'
import SimpleRecordList from '../SimpleRecordList'
import DashboardStatCard from '../DashboardStatCard'
import { DueBadge, ModuleOff, muted } from './common.jsx'

const FILTERS = ['all', 'due', 'overdue', 'awaiting']
const FILTER_LABELS = {
  all: 'All my benefits',
  due: 'Due or due soon',
  overdue: 'Overdue',
  awaiting: 'Awaiting confirmation',
}
const STATE_ORDER = { overdue: 0, due: 1, review: 2, due_soon: 3, on_track: 4, awaiting_confirmation: 5, ended: 6 }

export default function MyBenefitsPage() {
  const { db, app } = useAppConfig()
  const navigate = useNavigate()
  const { available, loading: accessLoading } = useModuleAccess('benefits_after_closure')
  const initial = useInitialFilterFromQuery(['filter'])
  const fmt = useRegionalFormatSettings(null)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState(FILTERS.includes(initial.filter) ? initial.filter : 'all')

  const load = useCallback(async () => {
    if (!available) return
    try {
      const d = await getMyBenefits(db)
      setRows(d?.rows || [])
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

  const counts = useMemo(() => countRows(rows), [rows])
  // Simulator (B11): the practice projects with benefits still being tracked.
  const practiceProjects = useMemo(() => {
    if (app !== 'simulator') return []
    const seen = new Map()
    for (const r of rows) if (r.state === 'tracking' && r.project_id && !seen.has(r.project_id)) seen.set(r.project_id, r.project_name || r.project_code)
    return [...seen].map(([value, label]) => ({ value, label }))
  }, [rows, app])
  const [advanceProject, setAdvanceProject] = useState('')
  const [advancing, setAdvancing] = useState(false)
  const { showSuccess, modal } = useSuccessModal()
  const advanceRef = advanceProject || practiceProjects[0]?.value || ''
  const advance = async () => {
    if (!advanceRef) return
    setAdvancing(true)
    setError('')
    try {
      const res = await advancePeriod(db, advanceRef)
      await load()
      showSuccess({
        recordId: practiceProjects.find((p) => p.value === advanceRef)?.label || 'Practice project',
        operation: 'updated',
        message: `Moved ${res?.advanced ?? 0} practice benefit(s) one period on. Measurements may now be due.`,
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setAdvancing(false)
    }
  }
  const visible = useMemo(() => filterRows(rows, filter), [rows, filter])
  const date = (v) => (v ? formatRegionalDate(v, fmt) : '—')
  const num = (n) => formatRegionalNumber(n, fmt)

  const columns = useMemo(() => [
    { key: 'name', label: 'Benefit', primary: true },
    { key: 'benefit_ref', label: 'ID', render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.benefit_ref}</span> },
    { key: 'project_name', label: app === 'simulator' ? 'Practice project' : 'Project' },
    { key: 'progress', label: 'Current of target', sortValue: (r) => Number(r.current_value) || 0, render: (r) => progressText(r, num) },
    { key: 'frequency', label: 'Measure', sortValue: (r) => frequencyLabel(r.frequency), render: (r) => frequencyLabel(r.frequency) },
    { key: 'next_due_date', label: 'Next due', sortValue: (r) => r.next_due_date || '9999', render: (r) => date(r.next_due_date) },
    { key: 'review_by_date', label: 'Review by', sortValue: (r) => r.review_by_date || '', render: (r) => date(r.review_by_date) },
    { key: 'due_state', label: 'Status', sortValue: (r) => STATE_ORDER[r.due_state] ?? 9, render: (r) => <DueBadge state={r.due_state} /> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [fmt, app])

  const cards = [
    { key: 'due', icon: AlarmClock, value: counts.due },
    { key: 'overdue', icon: AlertTriangle, value: counts.overdue },
    { key: 'awaiting', icon: Hourglass, value: counts.awaiting },
    { key: 'all', icon: ListChecks, value: counts.all },
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-7xl mx-auto space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">My benefits</h1>
          <p className={`text-sm ${muted}`}>
            {app === 'simulator'
              ? 'Practice benefits you keep measuring after their practice project closed. Open one to record a measurement.'
              : 'Benefits you keep measuring after their project closed. Open one to record a measurement, or to end or extend tracking.'}
          </p>
        </div>
        {accessLoading && <p className={`text-sm ${muted}`}>Loading…</p>}
        {!accessLoading && !available && <ModuleOff />}
        {available && (
          <>
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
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
            {practiceProjects.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-3 text-sm">
                <span className={muted}>Practice only: move time on so the next measurement falls due.</span>
                {practiceProjects.length > 1 && (
                  <select
                    aria-label="Practice project to advance"
                    data-help="exempt"
                    value={advanceRef}
                    onChange={(e) => setAdvanceProject(e.target.value)}
                    className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-sm text-gray-900 dark:text-gray-100"
                  >
                    {practiceProjects.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                )}
                <button type="button" onClick={advance} disabled={advancing}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-1.5 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50">
                  <FastForward className="h-4 w-4" aria-hidden="true" />
                  {advancing ? 'Advancing…' : 'Advance one period'}
                </button>
              </div>
            )}
            {filter !== 'all' && (
              <p className="text-sm">
                Showing: <strong>{FILTER_LABELS[filter]}</strong>{' '}
                <button type="button" className="text-blue-700 dark:text-blue-300 hover:underline" onClick={() => setFilter('all')}>Show all</button>
              </p>
            )}
            <SimpleRecordList
              pageId={`my-benefits-${app}`}
              columns={columns}
              rows={visible}
              loading={loading}
              emptyText={rows.length ? 'No benefits match this filter.' : 'You do not own any benefits after closure yet. They appear here when a project hands them over to you.'}
              searchPlaceholder="Search benefits…"
              exportBaseName="My benefits"
              rowKey={(r) => r.benefit_id}
              onRowClick={(r) => navigate(benefitPath(app, r.benefit_ref))}
            />
          </>
        )}
        {modal}
      </div>
    </div>
  )
}
