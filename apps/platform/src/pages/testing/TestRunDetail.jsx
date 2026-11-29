import { useEffect, useState } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import TestingPageShell from '../../components/testing/TestingPageShell'
import TestExecutionProgressBar from '../../components/testing/TestExecutionProgressBar'
import { getTestRunById, getExecutionsByRun } from '../../services/testRunService'
import ExportRecordButtons from '@nidus/ui/ExportRecordButtons'
import {
  exportRecordToExcel,
  exportRecordToWord,
  exportRecordToPPT,
  exportRecordToCSV,
  exportRecordToXML,
  exportRecordToJSON,
  exportRecordToPrint,
} from '@nidus/shared/utils/exportUtils'
import { platformDb } from '@nidus/supabase'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

export default function TestRunDetail() {
  const { runId } = useParams()
  return (
    <TestingPageShell title="Test run detail" subtitle="Summary and execution progress.">
      {() => <Detail runId={runId} />}
    </TestingPageShell>
  )
}

function Detail({ runId }) {
  const navigate = useNavigate()
  const [run, setRun] = useState(null)
  const [execs, setExecs] = useState([])
  const [err, setErr] = useState(null)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (!runId) return
    ;(async () => {
      try {
        const r = await getTestRunById(runId)
        setRun(r)
        const e = await getExecutionsByRun(runId)
        setExecs(e)
      } catch (e) {
        setErr(e?.message)
      }
    })()
  }, [runId])

  useEffect(() => {
    if (activeTab !== 'audit' || !run) return
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [run.created_by, run.updated_by])
      setAuditUserLabels(labels)
    })()
  }, [activeTab, run])

  if (err) return <p className="text-red-700 dark:text-red-400">{err}</p>
  if (!run) return <p className="text-gray-500 dark:text-gray-400">Loading…</p>

  const sections = [
    {
      title: 'Run',
      fields: [
        { key: 'run_name', label: 'Name' },
        { key: 'environment', label: 'Environment' },
        { key: 'status', label: 'Status' },
        { key: 'run_date', label: 'Run date' },
        { key: 'notes', label: 'Notes' },
      ],
    },
  ]
  const recordForExport = { ...run, execution_count: execs.length, summary_json: JSON.stringify(run.summary || {}) }

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => navigate(-1)} className="text-sm text-emerald-700 dark:text-emerald-400 hover:underline">
        ← All runs
      </button>
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">{run.run_name}</h2>
        <div className="flex gap-2">
          <ExportRecordButtons
            onExportExcel={() => exportRecordToExcel(sections, recordForExport, `test_run_${run.run_name || run.id}`)}
            onExportWord={() => exportRecordToWord(sections, recordForExport, `test_run_${run.run_name || run.id}`)}
            onExportPPT={() => exportRecordToPPT(sections, recordForExport, `test_run_${run.run_name || run.id}`)}
            onExportCSV={() => exportRecordToCSV(sections, recordForExport, `test_run_${run.run_name || run.id}`)}
            onExportXML={() => exportRecordToXML(sections, recordForExport, `test_run_${run.run_name || run.id}`)}
            onExportJSON={() => exportRecordToJSON(sections, recordForExport, `test_run_${run.run_name || run.id}`)}
            onExportPrint={() => exportRecordToPrint(sections, recordForExport)}
          />
          <Link
            to={`/platform/testing/runs/${runId}/execute`}
            className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm"
          >
            Execute
          </Link>
        </div>
      </div>

      <DetailAuditTabList activeTab={activeTab} onChange={setActiveTab} />

      {activeTab === 'audit' ? (
        <AuditDetailsPanel description="Who created or changed this test run, and how it is classified.">
          <AuditCard title="Identity" description="How this test run is labelled and tracked.">
            <AuditField label="Name" value={run.run_name} />
            <AuditField label="Status" value={humanizeAuditToken(run.status)} />
          </AuditCard>
          <AuditCard title="Classification" description="How this test run is categorised.">
            <AuditField label="Environment" value={humanizeAuditToken(run.environment)} />
            <AuditField label="Suite" value={run.suite?.name} />
          </AuditCard>
          <AuditCard title="Record history" description="When this test run was created and last changed.">
            <AuditField label="Created by" value={run.created_by ? auditUserLabels[run.created_by] || null : null} />
            <AuditTimestampPair dateLabel="Created at" value={run.created_at} />
            <AuditField label="Updated by" value={run.updated_by ? auditUserLabels[run.updated_by] || null : null} />
            <AuditTimestampPair dateLabel="Last updated" value={run.updated_at} />
          </AuditCard>
        </AuditDetailsPanel>
      ) : (
      <>
      <TestExecutionProgressBar summary={run.summary} />
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {run.environment} · {run.status} · {run.run_date}
      </p>
      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Cases ({execs.length})</h3>
      <ul className="text-sm space-y-1">
        {execs.map((x) => (
          <li key={x.id} className="text-gray-700 dark:text-gray-300 flex justify-between border border-gray-200 dark:border-gray-800 rounded px-2 py-1">
            <span>{x.test_cases?.test_case_ref || x.test_case?.test_case_ref} — {x.test_cases?.title || x.test_case?.title}</span>
            <span className="text-gray-500 dark:text-gray-400">{x.status}</span>
          </li>
        ))}
      </ul>
      </>
      )}
    </div>
  )
}
