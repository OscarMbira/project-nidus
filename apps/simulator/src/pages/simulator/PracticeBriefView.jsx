/**
 * Practice Brief View Page
 */

import { useState, useEffect } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { RowActionButton } from '@nidus/ui'
import { getPracticeBriefById } from '../../services/sim/practiceBriefService'
import ExportRecordButtons from '@nidus/ui/ExportRecordButtons'
import { exportRecordToExcel, exportRecordToWord, exportRecordToPPT, exportRecordToCSV, exportRecordToXML, exportRecordToJSON, exportRecordToPrint } from '@nidus/shared/utils/exportUtils'
import { simDb } from '@nidus/supabase'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'
import ProjectMilestonesSummary from '@nidus/ui/ProjectMilestonesSummary'
import { listMilestones } from '../../services/milestoneService'

const PRACTICE_BRIEF_VIEW_SECTIONS = [
  { title: 'Brief', fields: [
    { key: 'brief_title', label: 'Title' },
    { key: 'brief_reference', label: 'Reference' },
    { key: 'brief_description', label: 'Description' }
  ]}
]

export default function PracticeBriefView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('projectId')
  const [brief, setBrief] = useState(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    if (id) loadBrief()
  }, [id])

  useEffect(() => {
    if (activeTab !== 'audit' || !brief) return
    (async () => {
      const labels = await resolveAuditUserLabels(simDb, [brief.created_by, brief.updated_by])
      setAuditUserLabels(labels || {})
    })()
  }, [activeTab, brief])

  const loadBrief = async () => {
    try {
      setLoading(true)
      const result = await getPracticeBriefById(id)
      if (result.success) setBrief(result.data)
    } catch (error) {
      console.error('Error loading brief:', error)
    } finally {
      setLoading(false)
    }
  }

  if (loading) return <div className="text-center py-12">Loading...</div>
  if (!brief) return <div className="text-center py-12">Brief not found</div>

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <button onClick={() => navigate(-1)} className="mb-4 inline-flex items-center text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700">
        <ArrowLeft className="h-4 w-4 mr-2" /> Back
      </button>
      <div className="flex justify-between items-start mb-6 flex-wrap gap-3">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{brief.brief_title}</h1>
        <div className="flex gap-2">
          <ExportRecordButtons
            onExportPPT={() => exportRecordToPPT(PRACTICE_BRIEF_VIEW_SECTIONS, brief, `PracticeBrief_${brief.brief_reference || id}`)}
            onExportWord={() => exportRecordToWord(PRACTICE_BRIEF_VIEW_SECTIONS, brief, `PracticeBrief_${brief.brief_reference || id}`)}
            onExportExcel={() => exportRecordToExcel(PRACTICE_BRIEF_VIEW_SECTIONS, brief, `PracticeBrief_${brief.brief_reference || id}`)}
            onExportCSV={() => exportRecordToCSV(PRACTICE_BRIEF_VIEW_SECTIONS, brief, `PracticeBrief_${brief.brief_reference || id}`)}
            onExportXML={() => exportRecordToXML(PRACTICE_BRIEF_VIEW_SECTIONS, brief, `PracticeBrief_${brief.brief_reference || id}`)}
            onExportJSON={() => exportRecordToJSON(PRACTICE_BRIEF_VIEW_SECTIONS, brief, `PracticeBrief_${brief.brief_reference || id}`)}
            onExportPrint={() => exportRecordToPrint(PRACTICE_BRIEF_VIEW_SECTIONS, brief, `PracticeBrief_${brief.brief_reference || id}`)}
          />
          <RowActionButton
            variant="edit"
            label="Edit brief"
            onClick={() => navigate(`/simulator/practice-briefs/${id}/edit?projectId=${projectId}`)}
          />
        </div>
      </div>

      <DetailAuditTabList activeTab={activeTab} onChange={setActiveTab} />

      {activeTab === 'audit' ? (
        <AuditDetailsPanel description="Who created or changed this Project Brief.">
          <AuditCard title="Identity" description="How this brief is labelled.">
            <AuditField label="Title" value={brief.brief_title} />
            <AuditField label="Reference" value={brief.brief_reference} />
          </AuditCard>
          <AuditCard title="Classification" description="Approval status.">
            <AuditField label="Approved" value={brief.is_approved ? 'Yes' : 'No'} />
          </AuditCard>
          <AuditCard title="Record history" description="When this brief was created and last changed.">
            <AuditField label="Created by" value={brief.created_by ? auditUserLabels[brief.created_by] || null : null} />
            <AuditTimestampPair dateLabel="Created at" value={brief.created_at} />
            <AuditField label="Updated by" value={brief.updated_by ? auditUserLabels[brief.updated_by] || null : null} />
            <AuditTimestampPair dateLabel="Last updated" value={brief.updated_at} />
          </AuditCard>
        </AuditDetailsPanel>
      ) : (
      <div className="space-y-6">
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 space-y-4">
          {/* v1344 slice 3: every practice brief field, then the project's milestones */}
          {[
            ['Description', brief.brief_description],
            ['Project Definition', brief.project_definition],
            ['Objectives', Array.isArray(brief.project_objectives) ? brief.project_objectives : null],
            ['In Scope', brief.project_scope],
            ['Out of Scope', brief.out_of_scope],
            ['Project Approach', brief.project_approach],
            ['Quality Approach', brief.quality_approach],
            ['Risk Approach', brief.risk_approach],
            ['Target Dates', [brief.target_start_date, brief.target_end_date].filter(Boolean).join(' to ')],
          ].map(([title, value]) => (
            <div key={title}>
              <h3 className="font-medium mb-1 text-gray-900 dark:text-white">{title}</h3>
              {Array.isArray(value) ? (
                value.length ? <ol className="list-decimal pl-5 text-gray-600 dark:text-gray-400">{value.map((v, i) => <li key={i}>{v}</li>)}</ol>
                  : <p className="text-gray-500 dark:text-gray-400">Not set</p>
              ) : (
                <p className="text-gray-600 dark:text-gray-400 whitespace-pre-wrap">{value || 'Not set'}</p>
              )}
            </div>
          ))}
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
          <ProjectMilestonesSummary
            projectId={brief.practice_project_id || null}
            loadMilestones={listMilestones}
            manageHref={brief.practice_project_id ? `/simulator/practice-projects/${brief.practice_project_id}/milestones` : null}
          />
        </div>
      </div>
      )}
    </div>
  )
}
