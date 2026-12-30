/**
 * Practice Risk Detail Page
 */

import { useState, useEffect } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { RowActionButton } from '@nidus/ui'
import { getPracticeRiskById } from '../../services/sim/practiceRiskService'
import ExportRecordButtons from '@nidus/ui/ExportRecordButtons'
import { exportRecordToExcel, exportRecordToWord, exportRecordToPPT, exportRecordToCSV, exportRecordToXML, exportRecordToJSON, exportRecordToPrint } from '@nidus/shared/utils/exportUtils'
import CustomFieldRenderer from '../../features/local-data-extensions/components/CustomFieldRenderer'
import { buildCustomFieldExportParts } from '../../features/local-data-extensions/utils/exportMerge'
import { platformDb, simDb } from '../../services/supabase/supabaseClient'
import { resolveLdeAccountForCurrentUser } from '../../features/local-data-extensions/utils/bootstrapLdeAccount'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import RiskSourceLessonLine from '@nidus/ui/lessonsToRisks/RiskSourceLessonLine'

const PRACTICE_RISK_VIEW_SECTIONS = [
  { title: 'Risk', fields: [
    { key: 'risk_title', label: 'Title' },
    { key: 'risk_level', label: 'Level' },
    { key: 'risk_score', label: 'Score' }
  ]}
]

async function buildPracticeRiskExport(riskRow, accountId) {
  const base = riskRow
  const pid = riskRow?.practice_project_id
  if (!simDb || !accountId || !pid || !riskRow?.id) {
    return { sections: PRACTICE_RISK_VIEW_SECTIONS, record: base }
  }
  try {
    const { section, mergedRecord } = await buildCustomFieldExportParts(
      simDb,
      accountId,
      'risk',
      riskRow.id,
      undefined,
      pid
    )
    const sections = section ? [...PRACTICE_RISK_VIEW_SECTIONS, section] : PRACTICE_RISK_VIEW_SECTIONS
    return { sections, record: { ...base, ...mergedRecord } }
  } catch {
    return { sections: PRACTICE_RISK_VIEW_SECTIONS, record: base }
  }
}

export default function PracticeRiskDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('projectId')
  const [risk, setRisk] = useState(null)
  const [loading, setLoading] = useState(true)
  const [ldeAccountId, setLdeAccountId] = useState(null)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (activeTab !== 'audit' || !risk) return
    (async () => {
      const labels = await resolveAuditUserLabels(simDb, [risk.created_by, risk.updated_by])
      setAuditUserLabels(labels || {})
    })()
  }, [activeTab, risk])

  useEffect(() => {
    let cancelled = false
    resolveLdeAccountForCurrentUser().then(({ accountId: aid }) => {
      if (!cancelled) setLdeAccountId(aid)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (id) loadRisk()
  }, [id])

  const loadRisk = async () => {
    try {
      setLoading(true)
      const result = await getPracticeRiskById(id)
      if (result.success) setRisk(result.data)
    } catch (error) {
      console.error('Error loading risk:', error)
    } finally {
      setLoading(false)
    }
  }

  if (loading) return <div className="text-center py-12">Loading...</div>
  if (!risk) return <div className="text-center py-12">Risk not found</div>

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <button onClick={() => navigate(-1)} className="mb-4 inline-flex items-center text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700">
        <ArrowLeft className="h-4 w-4 mr-2" /> Back
      </button>
      {/* v1367: the lesson this practice risk came from */}
      <RiskSourceLessonLine riskId={risk.id} hasSource={Boolean(risk.source_lesson_id || risk.source_library_lesson_id)} className="mb-4" />
      <div className="flex justify-between items-start mb-6 flex-wrap gap-3">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{risk.risk_title}</h1>
        <div className="flex gap-2">
          <ExportRecordButtons
            onExportPPT={async () => {
              const { sections, record } = await buildPracticeRiskExport(risk, ldeAccountId)
              exportRecordToPPT(sections, record, `PracticeRisk_${risk.risk_reference || id}`)
            }}
            onExportWord={async () => {
              const { sections, record } = await buildPracticeRiskExport(risk, ldeAccountId)
              exportRecordToWord(sections, record, `PracticeRisk_${risk.risk_reference || id}`)
            }}
            onExportExcel={async () => {
              const { sections, record } = await buildPracticeRiskExport(risk, ldeAccountId)
              exportRecordToExcel(sections, record, `PracticeRisk_${risk.risk_reference || id}`)
            }}
            onExportCSV={async () => {
              const { sections, record } = await buildPracticeRiskExport(risk, ldeAccountId)
              exportRecordToCSV(sections, record, `PracticeRisk_${risk.risk_reference || id}`)
            }}
            onExportXML={async () => {
              const { sections, record } = await buildPracticeRiskExport(risk, ldeAccountId)
              exportRecordToXML(sections, record, `PracticeRisk_${risk.risk_reference || id}`)
            }}
            onExportJSON={async () => {
              const { sections, record } = await buildPracticeRiskExport(risk, ldeAccountId)
              exportRecordToJSON(sections, record, `PracticeRisk_${risk.risk_reference || id}`)
            }}
            onExportPrint={async () => {
              const { sections, record } = await buildPracticeRiskExport(risk, ldeAccountId)
              exportRecordToPrint(sections, record, `PracticeRisk_${risk.risk_reference || id}`)
            }}
          />
          <RowActionButton
            variant="edit"
            label="Edit risk"
            onClick={() => navigate(`/simulator/practice-risk-register/${id}/edit?projectId=${projectId}`)}
          />
        </div>
      </div>

      <DetailAuditTabList activeTab={activeTab} onChange={setActiveTab} />

      {activeTab === 'audit' ? (
        <AuditDetailsPanel description="Who created or changed this risk.">
          <AuditCard title="Identity" description="How this risk is labelled.">
            <AuditField label="Title" value={risk.risk_title} />
            <AuditField label="Reference" value={risk.risk_reference} />
          </AuditCard>
          <AuditCard title="Classification" description="How this risk is scored.">
            <AuditField label="Level" value={humanizeAuditToken(risk.risk_level)} />
            <AuditField label="Score" value={risk.risk_score} />
            <AuditField label="Status" value={humanizeAuditToken(risk.status)} />
          </AuditCard>
          <AuditCard title="Record history" description="When this risk was created and last changed.">
            <AuditField label="Created by" value={risk.created_by ? auditUserLabels[risk.created_by] || null : null} />
            <AuditTimestampPair dateLabel="Created at" value={risk.created_at} />
            <AuditField label="Updated by" value={risk.updated_by ? auditUserLabels[risk.updated_by] || null : null} />
            <AuditTimestampPair dateLabel="Last updated" value={risk.updated_at} />
          </AuditCard>
        </AuditDetailsPanel>
      ) : (
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 space-y-4">
        <div>
          <h3 className="font-medium mb-2">Description</h3>
          <p className="text-gray-600 dark:text-gray-400">{risk.risk_description || 'No description'}</p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <h4 className="text-sm font-medium text-gray-500 dark:text-gray-400">Risk Level</h4>
            <p className="text-gray-900 dark:text-white">{risk.risk_level}</p>
          </div>
          <div>
            <h4 className="text-sm font-medium text-gray-500 dark:text-gray-400">Risk Score</h4>
            <p className="text-gray-900 dark:text-white">{risk.risk_score}</p>
          </div>
          <div>
            <h4 className="text-sm font-medium text-gray-500 dark:text-gray-400">Probability</h4>
            <p className="text-gray-900 dark:text-white">{risk.probability}/5</p>
          </div>
          <div>
            <h4 className="text-sm font-medium text-gray-500 dark:text-gray-400">Impact</h4>
            <p className="text-gray-900 dark:text-white">{risk.impact}/5</p>
          </div>
        </div>
        <div>
          <h3 className="font-medium mb-2">Response Strategy</h3>
          <p className="text-gray-600 dark:text-gray-400">{risk.response_strategy || 'Not defined'}</p>
        </div>
        <CustomFieldRenderer
          platformDb={simDb}
          userLookupDb={platformDb}
          accountId={ldeAccountId}
          practiceProjectId={risk.practice_project_id}
          entityType="risk"
          entityId={risk.id}
          screenCode="risk_detail"
        />
      </div>
      )}
    </div>
  )
}
