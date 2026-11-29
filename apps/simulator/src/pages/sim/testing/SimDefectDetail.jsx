import { useEffect, useState } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import SimTestingPageShell from '../../../components/sim/SimTestingPageShell'
import DefectForm from '../../../components/testing/DefectForm'
import DefectCommentSection from '../../../components/testing/DefectCommentSection'
import DefectAttachmentUploader from '../../../components/testing/DefectAttachmentUploader'
import DefectHistoryTimeline from '../../../components/testing/DefectHistoryTimeline'
import DefectStatusBadge from '../../../components/testing/DefectStatusBadge'
import DefectSeverityBadge from '../../../components/testing/DefectSeverityBadge'
import ExportRecordButtons from '@nidus/ui/ExportRecordButtons'
import { RowActionButton } from '@nidus/ui'
import {
  getPracticeDefectById,
  createPracticeDefect,
  updatePracticeDefect,
  getPracticeDefectComments,
  addPracticeDefectComment,
  getPracticeDefectHistory,
  getPracticeDefectAttachments,
  uploadPracticeDefectAttachment,
  deletePracticeDefectAttachment,
} from '../../../services/sim/practiceDefectService'
import { getPracticeTestCases } from '../../../services/sim/practiceTestCaseService'
import {
  exportRecordToExcel,
  exportRecordToWord,
  exportRecordToPPT,
  exportRecordToCSV,
  exportRecordToXML,
  exportRecordToJSON,
  exportRecordToPrint,
} from '@nidus/shared/utils/exportUtils'
import { resolveSimInternalUserId } from '@nidus/shared/utils/resolveSimInternalUserId'
import { SIM_TESTING_BASE } from './simTestingPaths'
import { simDb } from '@nidus/supabase'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { formatAuditDate, humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

const DEFECT_EXPORT_SECTIONS = [
  {
    title: 'Defect',
    fields: [
      { key: 'defect_ref', label: 'Ref' },
      { key: 'title', label: 'Title' },
      { key: 'description', label: 'Description' },
      { key: 'severity', label: 'Severity' },
      { key: 'priority', label: 'Priority' },
      { key: 'status', label: 'Status' },
      { key: 'environment', label: 'Environment' },
      { key: 'steps_to_reproduce', label: 'Steps to reproduce' },
      { key: 'expected_behavior', label: 'Expected' },
      { key: 'actual_behavior', label: 'Actual' },
    ],
  },
]

export default function SimDefectDetail() {
  const { defectId } = useParams()
  const isNew = defectId === 'new'
  return (
    <SimTestingPageShell title={isNew ? 'New defect' : 'Defect detail'} subtitle="Practice defect tracking.">
      {({ projectId }) => <Detail defectId={defectId} isNew={isNew} projectId={projectId} />}
    </SimTestingPageShell>
  )
}

function Detail({ defectId, isNew, projectId }) {
  const navigate = useNavigate()
  const [row, setRow] = useState(null)
  const [editing, setEditing] = useState(isNew)
  const [err, setErr] = useState(null)
  const [success, setSuccess] = useState(null)
  const [uid, setUid] = useState(null)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    resolveSimInternalUserId().then(setUid)
  }, [])

  useEffect(() => {
    if (activeTab !== 'audit' || !row) return
    (async () => {
      const labels = await resolveAuditUserLabels(simDb, [
        row.created_by, row.updated_by, row.reported_by, row.assigned_to, row.resolved_by,
      ])
      setAuditUserLabels(labels || {})
    })()
  }, [activeTab, row])

  useEffect(() => {
    setEditing(isNew)
  }, [isNew, defectId])

  useEffect(() => {
    if (isNew || !defectId) {
      setRow(null)
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const d = await getPracticeDefectById(defectId)
        if (!cancelled) setRow(d)
      } catch (e) {
        if (!cancelled) setErr(e?.message)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [defectId, isNew])

  if (!projectId) return <p className="text-gray-500 dark:text-gray-400 text-sm">Select a practice project.</p>
  if (err) return <p className="text-red-700 dark:text-red-400">{err}</p>
  if (!isNew && !row) return <p className="text-gray-500 dark:text-gray-400">Loading…</p>

  const record = row || {}

  const onSave = async (payload) => {
    const internalId = uid || (await resolveSimInternalUserId())
    try {
      if (isNew) {
        const inserted = await createPracticeDefect({
          ...payload,
          practice_project_id: projectId,
          reported_by: internalId || undefined,
          created_by: internalId || undefined,
        })
        setSuccess({ op: 'created', id: inserted.id, ref: inserted.defect_ref })
        navigate(`${SIM_TESTING_BASE}/defects/${inserted.id}`, { replace: true })
        return
      }
      const updated = await updatePracticeDefect(defectId, payload)
      setRow((r) => ({ ...r, ...updated }))
      setEditing(false)
      setSuccess({ op: 'updated', id: updated.id, ref: updated.defect_ref })
    } catch (e) {
      setErr(e?.message || 'Save failed')
    }
  }

  return (
    <div className="space-y-4">
      <Link to={`${SIM_TESTING_BASE}/defects`} className="text-sm font-medium text-emerald-700 hover:text-emerald-800 hover:underline dark:text-emerald-300 dark:hover:text-emerald-200">
        ← All defects
      </Link>
      {success && (
        <div
          className="rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-4 py-3 text-emerald-100 text-sm"
          role="status"
        >
          Successfully {success.op} defect <strong>{success.ref || success.id}</strong> (id: {success.id}).
        </div>
      )}
      {!isNew && row && (
        <div className="flex flex-wrap justify-between gap-2">
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">{row.defect_ref}</p>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white flex flex-wrap items-center gap-2">
              {row.title}
              <DefectStatusBadge status={row.status} />
              <DefectSeverityBadge severity={row.severity} />
            </h2>
          </div>
          <div className="flex gap-2">
            <ExportRecordButtons
              onExportExcel={() =>
                exportRecordToExcel(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)
              }
              onExportWord={() =>
                exportRecordToWord(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)
              }
              onExportPPT={() => exportRecordToPPT(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)}
              onExportCSV={() =>
                exportRecordToCSV(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)
              }
              onExportXML={() =>
                exportRecordToXML(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)
              }
              onExportJSON={() =>
                exportRecordToJSON(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)
              }
              onExportPrint={() => exportRecordToPrint(DEFECT_EXPORT_SECTIONS, record)}
            />
            <RowActionButton variant="edit" label="Edit defect" onClick={() => setEditing(true)} />
          </div>
        </div>
      )}
      {!isNew && row && (
        <DetailAuditTabList
          activeTab={activeTab}
          onChange={setActiveTab}
          extraTab={{ value: 'images', label: 'Images' }}
        />
      )}

      {activeTab === 'images' && !isNew && row ? (
        <DefectAttachmentUploader
          projectId={row.practice_project_id}
          defectId={row.id}
          uploadedByUserId={uid}
          getAttachments={getPracticeDefectAttachments}
          uploadAttachment={({ projectId: pp, defectId: did, file, is_screenshot, uploaded_by }) =>
            uploadPracticeDefectAttachment({
              practiceProjectId: pp,
              defectId: did,
              file,
              is_screenshot,
              uploaded_by,
            })
          }
          deleteAttachment={deletePracticeDefectAttachment}
        />
      ) : activeTab === 'audit' && !isNew && row ? (
        <>
          <AuditDetailsPanel description="Who reported or changed this defect, where it was found, and how it was triaged.">
            <AuditCard title="Identity" description="How this defect is labelled, and the context it was found in.">
              <AuditField label="Reference" value={row.defect_ref} />
              <AuditField label="Title" value={row.title} />
              <AuditField label="Status" value={humanizeAuditToken(row.status)} />
              <AuditField label="Environment" value={row.environment} />
              <AuditField label="Browser / OS" value={row.browser_os} />
              <AuditField label="Build version" value={row.build_version} />
              <AuditField label="Module / area" value={row.module_area} />
              <AuditField
                label="Test case"
                value={row.test_cases
                  ? [row.test_cases.test_case_ref, row.test_cases.title].filter(Boolean).join(' — ')
                  : null}
              />
            </AuditCard>
            <AuditCard title="Classification" description="How this defect is triaged and closed.">
              <AuditField label="Severity" value={humanizeAuditToken(row.severity)} />
              <AuditField label="Priority" value={humanizeAuditToken(row.priority)} />
              <AuditField label="Defect type" value={humanizeAuditToken(row.defect_type)} />
              <AuditField label="Resolution" value={humanizeAuditToken(row.resolution_type)} />
            </AuditCard>
            <AuditCard title="Record history" description="Who reported, owns, and resolved this defect.">
              <AuditField label="Reported by" value={row.reported_by ? auditUserLabels[row.reported_by] || null : null} />
              <AuditField label="Assigned to" value={row.assigned_to ? auditUserLabels[row.assigned_to] || null : null} />
              <AuditField label="Created by" value={row.created_by ? auditUserLabels[row.created_by] || null : null} />
              <AuditTimestampPair dateLabel="Created at" value={row.created_at} />
              <AuditField label="Updated by" value={row.updated_by ? auditUserLabels[row.updated_by] || null : null} />
              <AuditTimestampPair dateLabel="Last updated" value={row.updated_at} />
              <AuditField label="Resolved by" value={row.resolved_by ? auditUserLabels[row.resolved_by] || null : null} />
              <AuditTimestampPair dateLabel="Resolved at" value={row.resolved_at} />
              <AuditField label="Due date" value={row.due_date ? formatAuditDate(row.due_date) : null} />
              <AuditField label="Times reopened" value={row.reopen_count == null ? null : String(row.reopen_count)} />
            </AuditCard>
          </AuditDetailsPanel>
          <DefectHistoryTimeline defectId={row.id} getHistory={getPracticeDefectHistory} />
        </>
      ) : (
      <>
      {(isNew || editing) && (
        <DefectForm
          defect={isNew ? null : row}
          projectId={projectId}
          projectIdKey="practice_project_id"
          loadTestCases={getPracticeTestCases}
          uploadedByUserId={uid}
          attachmentHandlers={{
            getAttachments: getPracticeDefectAttachments,
            uploadAttachment: ({ projectId: pp, defectId: did, file, is_screenshot, uploaded_by }) =>
              uploadPracticeDefectAttachment({
                practiceProjectId: pp,
                defectId: did,
                file,
                is_screenshot,
                uploaded_by,
              }),
            deleteAttachment: deletePracticeDefectAttachment,
          }}
          onSubmit={onSave}
          disabled={false}
        />
      )}
      {!isNew && row && !editing && (
        <>
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-4 space-y-2 text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
            {row.description}
          </div>
          <DefectCommentSection
            defectId={row.id}
            currentUserId={uid}
            getComments={getPracticeDefectComments}
            addComment={addPracticeDefectComment}
          />
        </>
      )}
      </>
      )}
    </div>
  )
}
