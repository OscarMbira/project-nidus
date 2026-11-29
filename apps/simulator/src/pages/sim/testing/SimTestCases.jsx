import { useEffect, useState, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import SimTestingPageShell from '../../../components/sim/SimTestingPageShell'
import ExportListMenu from '@nidus/ui/ExportListMenu'
import { getPracticeTestCases } from '../../../services/sim/practiceTestCaseService'
import { testCaseDetailPathSegment } from '../../../services/testCaseService'
import { SIM_TESTING_BASE } from './simTestingPaths'
import { TableRowNumberHeader, TableRowNumberCell } from '@nidus/ui/Table'
import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'

const EXPORT_COLS = [
  { key: 'test_case_ref', label: 'Ref' },
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Description' },
  { key: 'priority', label: 'Priority' },
  { key: 'status', label: 'Status' },
  { key: 'test_type', label: 'Type' },
]

export default function SimTestCases() {
  return (
    <SimTestingPageShell title="Test cases" subtitle="All cases for the selected practice project.">
      {({ projectId }) => <CasesBody projectId={projectId} />}
    </SimTestingPageShell>
  )
}

function CasesBody({ projectId }) {
  const [searchParams] = useSearchParams()
  const suiteFilter = searchParams.get('suite') || ''
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    try {
      const data = await getPracticeTestCases(projectId, { suite_id: suiteFilter || undefined })
      setRows(data)
    } finally {
      setLoading(false)
    }
  }, [projectId, suiteFilter])

  useEffect(() => {
    load()
  }, [load])

  if (!projectId) return <p className="text-gray-500 dark:text-gray-400 text-sm">Select a practice project.</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-2">
        <Link
          to={
            suiteFilter
              ? `${SIM_TESTING_BASE}/cases/new?suite=${encodeURIComponent(suiteFilter)}`
              : `${SIM_TESTING_BASE}/cases/new`
          }
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm hover:bg-emerald-500"
        >
          <Plus className="h-4 w-4" />
          New case
        </Link>
        <ExportListMenu columns={EXPORT_COLS} data={rows} baseFilename="practice_test_cases" disabled={!rows.length} />
      </div>
      {loading ? (
        <p className="text-gray-500 dark:text-gray-400">Loading…</p>
      ) : (
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 text-left">
              <tr>
                <TableRowNumberHeader className="!normal-case" />
                <th className="p-3">Ref</th>
                <th className="p-3">Title</th>
                <th className="p-3 min-w-[12rem] max-w-md">Description</th>
                <th className="p-3">Priority</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, index) => (
                <tr key={r.id} className="border-t border-gray-200 dark:border-gray-800">
                    <TableRowNumberCell number={getDisplayRowNumber(index)} />
                  <td className="p-3 text-gray-600 dark:text-gray-400">{r.test_case_ref}</td>
                  <td className="p-3">
                    <Link className="text-emerald-700 dark:text-emerald-400 hover:underline" to={`${SIM_TESTING_BASE}/cases/${testCaseDetailPathSegment(r)}`}>
                      {r.title}
                    </Link>
                  </td>
                  <td className="p-3 text-gray-600 dark:text-gray-400 max-w-md align-top">
                    {r.description?.trim() ? (
                      <p className="line-clamp-2 text-xs leading-relaxed whitespace-pre-wrap" title={r.description}>
                        {r.description}
                      </p>
                    ) : (
                      <span className="text-gray-600">—</span>
                    )}
                  </td>
                  <td className="p-3 text-gray-700 dark:text-gray-300">{r.priority}</td>
                  <td className="p-3 text-gray-700 dark:text-gray-300">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
