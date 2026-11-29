import { useEffect, useState, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import SimTestingPageShell from '../../../components/sim/SimTestingPageShell'
import ExportListMenu from '@nidus/ui/ExportListMenu'
import DefectStatusBadge from '../../../components/testing/DefectStatusBadge'
import DefectSeverityBadge from '../../../components/testing/DefectSeverityBadge'
import { getPracticeDefects } from '../../../services/sim/practiceDefectService'
import { SIM_TESTING_BASE } from './simTestingPaths'
import { TableRowNumberHeader, TableRowNumberCell } from '@nidus/ui/Table'
import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'

const EXPORT_COLS = [
  { key: 'defect_ref', label: 'Ref' },
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status' },
  { key: 'severity', label: 'Severity' },
  { key: 'priority', label: 'Priority' },
]

export default function SimDefectList() {
  return (
    <SimTestingPageShell title="Defects" subtitle="Practice project defect register.">
      {({ projectId }) => <Body projectId={projectId} />}
    </SimTestingPageShell>
  )
}

function Body({ projectId }) {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    try {
      const data = await getPracticeDefects(projectId, {
        status: statusFilter || undefined,
        search: search.trim() || undefined,
      })
      setRows(data)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }, [projectId, statusFilter, search])

  useEffect(() => {
    load()
  }, [load])

  if (!projectId) return <p className="text-gray-500 dark:text-gray-400 text-sm">Select a practice project.</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <button
          type="button"
          onClick={() => navigate(`${SIM_TESTING_BASE}/defects/new`)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-500 text-white text-sm"
        >
          <Plus className="h-4 w-4" />
          New defect
        </button>
        <ExportListMenu columns={EXPORT_COLS} data={rows} baseFilename="practice_defects" disabled={!rows.length} />
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          placeholder="Search ref or title…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-900 dark:text-white min-w-[200px]"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-900 dark:text-white"
        >
          <option value="">All statuses</option>
          {['new', 'open', 'in_progress', 'resolved', 'closed', 'reopened', 'deferred', 'duplicate'].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => load()}
          className="px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-200"
        >
          Apply
        </button>
      </div>
      {loading ? (
        <p className="text-gray-500 dark:text-gray-400">Loading…</p>
      ) : (
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
          <table className="min-w-full text-sm">
            <thead className="bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 text-left">
              <tr>
                <TableRowNumberHeader className="!normal-case" />
                <th className="p-3">Ref</th>
                <th className="p-3">Title</th>
                <th className="p-3">Status</th>
                <th className="p-3">Severity</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, index) => (
                <tr key={r.id} className="border-t border-gray-200 dark:border-gray-800">
                    <TableRowNumberCell number={getDisplayRowNumber(index)} />
                  <td className="p-3">
                    <Link to={`${SIM_TESTING_BASE}/defects/${r.id}`} className="text-emerald-700 dark:text-emerald-400 hover:underline">
                      {r.defect_ref || r.id}
                    </Link>
                  </td>
                  <td className="p-3 text-gray-900 dark:text-white">{r.title}</td>
                  <td className="p-3">
                    <DefectStatusBadge status={r.status} />
                  </td>
                  <td className="p-3">
                    <DefectSeverityBadge severity={r.severity} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="p-4 text-gray-500 dark:text-gray-400 text-sm">No defects for this practice project.</p>}
        </div>
      )}
    </div>
  )
}
