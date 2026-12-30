/**
 * v1365 — PMO / portfolio / programme "Early Warning" overview (E6 (2)): every active project the reader
 * oversees, by level. Count cards filter the list (rule 64); an inbound ?level=at_risk does the same.
 * Table-List by default with Card toggle, search, # row numbers, sortable headers and exports (rules 38–44).
 * Platform /pmo/planning/early-warning/overview · Simulator /simulator/pmo/planning/early-warning/overview.
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Eye, HelpCircle, Layers } from 'lucide-react'
import { usePlanning } from '@nidus/planning/context/PlanningContext.jsx'
import SimpleRecordList from '@nidus/ui/SimpleRecordList'
import RowActionButton from '@nidus/ui/RowActionButton'
import DashboardStatCard from '@nidus/ui/DashboardStatCard'
import { useInitialFilterFromQuery } from '@nidus/shared/hooks/useInitialFilterFromQuery'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { countByLevel, filterByLevel, getOverview, levelClasses, levelLabel } from '@nidus/shared/services/earlyWarningService'
import { ErrorNotice, ModuleOffNotice, fmtDate, muted, useEarlyWarningAccess, useEarlyWarningDb } from './earlyWarningCommon.jsx'

const FILTER_LABELS = { all: 'All projects', at_risk: 'At risk', watch: 'Watch', on_track: 'On track', not_checked: 'Not checked yet' }

export default function EarlyWarningOverviewPage() {
  const { basePath } = usePlanning()
  const navigate = useNavigate()
  const { db } = useEarlyWarningDb()
  const { available, loading: accessLoading } = useEarlyWarningAccess()
  const initial = useInitialFilterFromQuery(['level'])
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState(initial.level || 'all')
  const settings = useRegionalFormatSettings(null)

  useEffect(() => {
    let cancelled = false
    if (!available) return undefined
    getOverview(db)
      .then((data) => { if (!cancelled) setRows(data) })
      .catch((e) => { if (!cancelled) setError(e.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [db, available])

  const counts = useMemo(() => countByLevel(rows), [rows])
  const visible = useMemo(() => filterByLevel(rows, filter), [rows, filter])
  const openProject = (r) => navigate(`${basePath}/early-warning?projectId=${encodeURIComponent(r.project_code || r.project_id)}`)

  const columns = useMemo(() => [
    { key: 'project_name', label: 'Project', primary: true },
    { key: 'project_code', label: 'Code', render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.project_code}</span> },
    {
      key: 'level', label: 'Level', sortValue: (r) => levelLabel(r.level),
      render: (r) => <span className={`inline-block rounded-full border px-2 py-0.5 text-xs ${levelClasses(r.level)}`}>{levelLabel(r.level)}</span>,
    },
    { key: 'at_risk_count', label: 'At-risk warnings' },
    { key: 'watch_count', label: 'Watch warnings' },
    { key: 'acknowledged_count', label: 'Acknowledged' },
    { key: 'top_reason', label: 'Main reason' },
    { key: 'level_changed_at', label: 'Level since', sortValue: (r) => r.level_changed_at || '', render: (r) => fmtDate(r.level_changed_at, settings) },
    { key: 'manager_name', label: 'Project manager' },
    {
      key: 'actions', label: 'Actions', sortValue: () => '',
      render: (r) => <RowActionButton variant="view" label={`View early warnings for ${r.project_name}`} onClick={(e) => { e?.stopPropagation?.(); openProject(r) }} />,
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [settings, basePath])

  const cards = [
    { key: 'all', icon: Layers, value: counts.total },
    { key: 'at_risk', icon: AlertTriangle, value: counts.at_risk },
    { key: 'watch', icon: Eye, value: counts.watch },
    { key: 'on_track', icon: CheckCircle2, value: counts.on_track },
    { key: 'not_checked', icon: HelpCircle, value: counts.not_checked },
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-7xl mx-auto space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Early Warning Overview</h1>
          <p className={`text-sm ${muted}`}>Active projects by early-warning level. Select a count to see those projects.</p>
        </div>
        {accessLoading && <p className={`text-sm ${muted}`}>Loading…</p>}
        {!accessLoading && !available && <ModuleOffNotice />}
        <ErrorNotice message={error} />
        {available && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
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
                Showing: <strong>{FILTER_LABELS[filter] || 'All projects'}</strong>{' '}
                <button type="button" className="text-blue-700 dark:text-blue-300 hover:underline" onClick={() => setFilter('all')}>Show all</button>
              </p>
            )}
            <SimpleRecordList
              pageId="early-warning-overview"
              columns={columns}
              rows={visible}
              loading={loading}
              emptyText={rows.length ? 'No projects at this level.' : 'No active projects yet.'}
              searchPlaceholder="Search projects…"
              exportBaseName="Early warning overview"
              rowKey={(r) => r.project_id}
              onRowClick={openProject}
            />
          </>
        )}
      </div>
    </div>
  )
}
