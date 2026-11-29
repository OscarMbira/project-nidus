import { useCallback, useEffect, useState } from 'react'

import toast from 'react-hot-toast'
import { usePlanningProjectId } from '../../../hooks/usePlanningProjectId.js'
import ExportListMenu from '@nidus/ui/ExportListMenu'
import ViewToggle from '@nidus/ui/ViewToggle'
import { useViewMode } from '@nidus/shared/hooks/useViewMode'
import * as api from '../../../services/platform/planIntelligenceService'
import * as simApi from '../../../services/sim/simPlanIntelligenceService'
import { TableRowNumberHeader, TableRowNumberCell } from '@nidus/ui/Table'
import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'
import RowNumberBadge from '@nidus/ui/RowNumberBadge'
import { usePlanning } from '@nidus/planning/context/PlanningContext.jsx'

const EXPORT_COLS = [
  { key: 'severity', label: 'Severity' },
  { key: 'finding_text', label: 'Finding' },
  { key: 'status', label: 'Status' },
  { key: 'scanned_at', label: 'Scanned' },
]

export default function PlanningIntelligenceDashboard() {
  const isSim = usePlanning().isSim
  const ProjectBar = usePlanning().ProjectBar
  const projectId = usePlanningProjectId()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [viewMode, setViewMode] = useViewMode('planning-intel', 'table')
  const [filterSev, setFilterSev] = useState('')

  const load = useCallback(async () => {
    if (!projectId) {
      setRows([])
      return
    }
    setLoading(true)
    try {
      const data = isSim ? await simApi.getFindings(projectId) : await api.getFindings(projectId)
      setRows(data || [])
    } catch (e) {
      toast.error(e?.message || 'Failed to load findings')
    } finally {
      setLoading(false)
    }
  }, [projectId, isSim])

  useEffect(() => {
    load()
  }, [load])

  const runScan = async () => {
    if (!projectId) return
    try {
      const r = isSim ? await simApi.runIntelligenceScan(projectId) : await api.runIntelligenceScan(projectId)
      toast.success(`Scan complete: ${r.findingsCreated} new finding(s)`)
      load()
    } catch (e) {
      toast.error(e?.message || 'Scan failed')
    }
  }

  const filtered = rows.filter((r) => (filterSev ? r.severity === filterSev : true))

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto">
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">Planning intelligence</h1>
        <ProjectBar />
        {!projectId && <p className="text-amber-400/90 text-sm">Select a project.</p>}
        {projectId && (
          <>
            <div className="flex flex-wrap gap-2 items-center my-4">
              <button
                type="button"
                onClick={runScan}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm px-4 py-2"
              >
                Run scan
              </button>
              <select
                value={filterSev}
                onChange={(e) => setFilterSev(e.target.value)}
                className="rounded-lg bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-sm px-2 py-2"
              >
                <option value="">All severities</option>
                <option value="error">Error</option>
                <option value="warning">Warning</option>
                <option value="info">Info</option>
              </select>
              <ViewToggle mode={viewMode} onChange={setViewMode} />
              <ExportListMenu
                columns={EXPORT_COLS}
                rows={filtered}
                filename="planning-findings"
              />
            </div>
            {loading ? (
              <p className="text-gray-500 dark:text-gray-400">Loading…</p>
            ) : viewMode === 'table' ? (
              <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
                <table className="min-w-full text-sm">
                  <thead className="bg-white dark:bg-gray-900 text-gray-500 dark:text-gray-400">
                    <tr>
                <TableRowNumberHeader className="!normal-case" />
                      <th className="text-left p-2">Severity</th>
                      <th className="text-left p-2">Finding</th>
                      <th className="text-left p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r, index) => (
                      <tr key={r.id} className="border-t border-gray-200 dark:border-gray-800">
                    <TableRowNumberCell number={getDisplayRowNumber(index)} />
                        <td className="p-2 capitalize">{r.severity}</td>
                        <td className="p-2">{r.finding_text}</td>
                        <td className="p-2">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <ul className="space-y-2">
                {filtered.map((r, index) => (
                  <li key={r.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 bg-white dark:bg-gray-900/50">
                    <div className="flex items-start gap-2">
                      <RowNumberBadge number={getDisplayRowNumber(index)} className="shrink-0" />
                      <div className="min-w-0">
                    <span className="text-xs uppercase text-gray-500 dark:text-gray-400">{r.severity}</span>
                    <p className="text-gray-800 dark:text-gray-200 mt-1">{r.finding_text}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}
