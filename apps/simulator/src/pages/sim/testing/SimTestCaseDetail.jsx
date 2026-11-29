import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import SimTestingPageShell from '../../../components/sim/SimTestingPageShell'
import TestCaseForm from '../../../components/testing/TestCaseForm'
import {
  getPracticeTestCaseById,
  updatePracticeTestCase,
} from '../../../services/sim/practiceTestCaseService'
import { getPracticeTestSuites } from '../../../services/sim/practiceTestSuiteService'
import ExportRecordButtons from '@nidus/ui/ExportRecordButtons'
import { RowActionButton } from '@nidus/ui'
import {
  exportRecordToExcel,
  exportRecordToWord,
  exportRecordToPPT,
  exportRecordToCSV,
  exportRecordToXML,
  exportRecordToJSON,
  exportRecordToPrint,
} from '@nidus/shared/utils/exportUtils'
import RecordPreviewModal from '@nidus/ui/RecordPreviewModal'
import { SIM_TESTING_BASE } from './simTestingPaths'

const PID_KEY = 'practice_project_id'

export default function SimTestCaseDetail() {
  const { caseId } = useParams()
  return (
    <SimTestingPageShell title="Test case" subtitle="View and edit steps and metadata.">
      {({ projectId }) => <Detail caseId={caseId} projectId={projectId} />}
    </SimTestingPageShell>
  )
}

function Detail({ caseId, projectId }) {
  const [tc, setTc] = useState(null)
  const [suites, setSuites] = useState([])
  const [editing, setEditing] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [err, setErr] = useState(null)
  const [notFound, setNotFound] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setErr(null)
    setNotFound(false)
    if (!caseId) {
      setTc(null)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const key = decodeURIComponent(caseId)
      const data = await getPracticeTestCaseById(key)
      if (!data) {
        setTc(null)
        setNotFound(true)
      } else {
        setTc(data)
      }
    } catch (e) {
      setTc(null)
      setErr(e?.message || 'Could not load test case')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [caseId])

  useEffect(() => {
    if (!projectId) return
    ;(async () => {
      const s = await getPracticeTestSuites(projectId)
      setSuites(s)
    })()
  }, [projectId])

  if (loading) return <p className="text-gray-500 dark:text-gray-400">Loading…</p>
  if (err) return <p className="text-red-700 dark:text-red-400">{err}</p>
  if (notFound || !tc) {
    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/40 p-6 space-y-3 text-gray-700 dark:text-gray-300 text-sm">
        <p className="text-gray-900 dark:text-white font-medium">Test case not found</p>
        <p className="text-gray-600 dark:text-gray-400">
          This link may be out of date. Open the case from{' '}
          <Link to={`${SIM_TESTING_BASE}/cases`} className="text-emerald-700 dark:text-emerald-400 hover:underline">
            Test cases
          </Link>{' '}
          or use the ref in the URL (<code className="text-gray-700 dark:text-gray-300">TC-…</code>).
        </p>
      </div>
    )
  }

  const exportSections = [
    {
      title: 'Test case',
      fields: [
        { key: 'test_case_ref', label: 'Ref' },
        { key: 'title', label: 'Title' },
        { key: 'description', label: 'Description' },
        { key: 'priority', label: 'Priority' },
        { key: 'status', label: 'Status' },
      ],
    },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-2">
        <Link to={`${SIM_TESTING_BASE}/cases`} className="text-sm text-emerald-700 dark:text-emerald-400 hover:underline">
          ← All cases
        </Link>
        <div className="flex gap-2">
          {!editing && (
            <>
              <ExportRecordButtons
                onExportExcel={() => exportRecordToExcel(exportSections, tc, `test_case_${tc.test_case_ref || tc.id}`)}
                onExportWord={() => exportRecordToWord(exportSections, tc, `test_case_${tc.test_case_ref || tc.id}`)}
                onExportPPT={() => exportRecordToPPT(exportSections, tc, `test_case_${tc.test_case_ref || tc.id}`)}
                onExportCSV={() => exportRecordToCSV(exportSections, tc, `test_case_${tc.test_case_ref || tc.id}`)}
                onExportXML={() => exportRecordToXML(exportSections, tc, `test_case_${tc.test_case_ref || tc.id}`)}
                onExportJSON={() => exportRecordToJSON(exportSections, tc, `test_case_${tc.test_case_ref || tc.id}`)}
                onExportPrint={() => exportRecordToPrint(exportSections, tc)}
              />
              <RowActionButton variant="view" label="View test case" onClick={() => setPreviewOpen(true)} />
              <RowActionButton variant="edit" label="Edit test case" onClick={() => setEditing(true)} />
              <RecordPreviewModal
                isOpen={previewOpen}
                onClose={() => setPreviewOpen(false)}
                sections={exportSections}
                record={tc}
                baseFilename={`test_case_${tc.test_case_ref || tc.id}`}
              />
            </>
          )}
        </div>
      </div>
      {editing ? (
        <TestCaseForm
          layout="inline"
          testCase={tc}
          projectId={projectId}
          projectIdKey={PID_KEY}
          suites={suites}
          onClose={() => setEditing(false)}
          onSave={async (payload) => {
            const { steps, ...rest } = payload
            await updatePracticeTestCase(tc.id, { ...rest, steps })
            setEditing(false)
            load()
          }}
        />
      ) : (
        <>
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-4 space-y-2">
            <p className="text-xs text-gray-500 dark:text-gray-400">{tc.test_case_ref}</p>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">{tc.title}</h2>
            <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{tc.description}</p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Steps</h3>
            <ol className="list-decimal list-inside space-y-2 text-sm text-gray-800 dark:text-gray-200">
              {(tc.steps || []).map((s) => (
                <li key={s.id} className="border border-gray-200 dark:border-gray-800 rounded-lg p-2">
                  <span className="text-emerald-500 font-medium">{s.step_number}.</span> {s.action}
                  {s.expected_result && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Expect: {s.expected_result}</p>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </div>
  )
}
