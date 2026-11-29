import { useEffect, useState } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import { testCaseDetailPathSegment } from '../../services/testCaseService'
import TestingPageShell from '../../components/testing/TestingPageShell'
import { getTestSuiteById } from '../../services/testSuiteService'
import { platformDb } from '@nidus/supabase'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

export default function TestSuiteDetail() {
  const { suiteId } = useParams()
  return (
    <TestingPageShell title="Suite detail" subtitle="Test cases in this suite.">
      {() => <Detail suiteId={suiteId} />}
    </TestingPageShell>
  )
}

function Detail({ suiteId }) {
  const navigate = useNavigate()
  const [suite, setSuite] = useState(null)
  const [err, setErr] = useState(null)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (!suiteId) return
    ;(async () => {
      try {
        const data = await getTestSuiteById(suiteId)
        setSuite(data)
      } catch (e) {
        setErr(e?.message || 'Not found')
      }
    })()
  }, [suiteId])

  useEffect(() => {
    if (activeTab !== 'audit' || !suite) return
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [suite.updated_by])
      setAuditUserLabels(labels)
    })()
  }, [activeTab, suite])

  if (err) return <p className="text-red-700 dark:text-red-400">{err}</p>
  if (!suite) return <p className="text-gray-500 dark:text-gray-400">Loading…</p>

  const cases = suite.test_cases || []

  return (
    <div className="space-y-4">
      <div className="flex justify-between flex-wrap gap-2">
        <button type="button" onClick={() => navigate(-1)} className="text-sm text-emerald-700 dark:text-emerald-400 hover:underline">
          ← All suites
        </button>
        <Link
          to={`/platform/testing/cases?suite=${suite.id}`}
          className="text-sm text-emerald-700 dark:text-emerald-400 hover:underline"
        >
          View cases in list →
        </Link>
      </div>

      <DetailAuditTabList activeTab={activeTab} onChange={setActiveTab} />

      {activeTab === 'audit' ? (
        <AuditDetailsPanel description="Who created or changed this test suite, and how it is classified.">
          <AuditCard title="Identity" description="How this test suite is labelled and tracked.">
            <AuditField label="Name" value={suite.name} />
            <AuditField label="Status" value={humanizeAuditToken(suite.status)} />
          </AuditCard>
          <AuditCard title="Classification" description="How this test suite is categorised.">
            <AuditField label="Suite type" value={humanizeAuditToken(suite.suite_type)} />
            <AuditField label="Version" value={suite.version} />
          </AuditCard>
          <AuditCard title="Record history" description="When this test suite was created and last changed.">
            <AuditField label="Created by" value={suite.created_by_user?.full_name || suite.created_by_user?.email || null} />
            <AuditTimestampPair dateLabel="Created at" value={suite.created_at} />
            <AuditField label="Updated by" value={suite.updated_by ? auditUserLabels[suite.updated_by] || null : null} />
            <AuditTimestampPair dateLabel="Last updated" value={suite.updated_at} />
          </AuditCard>
        </AuditDetailsPanel>
      ) : (
      <>
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-4">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">{suite.name}</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">{suite.description}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
          {suite.suite_type} · {suite.status}
        </p>
      </div>
      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Cases ({cases.length})</h3>
      <ul className="space-y-2">
        {cases.map((c) => (
          <li key={c.id} className="rounded-lg border border-gray-200 dark:border-gray-800 px-3 py-2 flex justify-between">
            <span className="text-gray-800 dark:text-gray-200">
              <span className="text-gray-500 dark:text-gray-400 text-xs mr-2">{c.test_case_ref}</span>
              {c.title}
            </span>
            <Link to={`/platform/testing/cases/${testCaseDetailPathSegment(c)}`} className="text-emerald-700 dark:text-emerald-400 text-sm">
              Open
            </Link>
          </li>
        ))}
      </ul>
      </>
      )}
    </div>
  )
}
