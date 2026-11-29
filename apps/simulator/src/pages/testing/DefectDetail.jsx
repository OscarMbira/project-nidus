import { useEffect, useState } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import TestingPageShell from '../../components/testing/TestingPageShell'
import DefectForm from '../../components/testing/DefectForm'
import DefectCommentSection from '../../components/testing/DefectCommentSection'
import DefectAttachmentUploader from '../../components/testing/DefectAttachmentUploader'
import DefectHistoryTimeline from '../../components/testing/DefectHistoryTimeline'
import DefectStatusBadge from '../../components/testing/DefectStatusBadge'
import DefectSeverityBadge from '../../components/testing/DefectSeverityBadge'
import ExportRecordButtons from '@nidus/ui/ExportRecordButtons'
import {
  getDefectById,
  createDefect,
  updateDefect,
} from '../../services/defectService'
import {
  exportRecordToExcel,
  exportRecordToWord,
  exportRecordToPPT,
  exportRecordToCSV,
  exportRecordToXML,
  exportRecordToJSON,
  exportRecordToPrint,
} from '@nidus/shared/utils/exportUtils'
import { resolveInternalUserId } from '@nidus/shared/utils/resolveInternalUserId'
import { platformDb } from '@nidus/supabase'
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

export default function DefectDetail() {
  const { defectId } = useParams()
  const isNew = defectId === 'new'
  return (
    <TestingPageShell title={isNew ? 'New defect' : 'Defect detail'} subtitle="Track resolution, comments, and attachments.">
      {({ projectId }) => <Detail defectId={defectId} isNew={isNew} projectId={projectId} />}
    </TestingPageShell>
  )
}

function Detail({ defectId, isNew, projectId }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [row, setRow] = useState(null)
  const [editing, setEditing] = useState(isNew)
  const [err, setErr] = useState(null)
  const [success, setSuccess] = useState(null)
  const [uid, setUid] = useState(null)
  const [activeTab, setActiveTab] = useState('details')
  const [auditUserLabels, setAuditUserLabels] = useState({})

  useEffect(() => {
    resolveInternalUserId().then(setUid)
  }, [])

  useEffect(() => {
    if (activeTab !== 'audit' || !row) return
    ;(async () => {
      const labels = await resolveAuditUserLabels(platformDb, [
        row.created_by, row.updated_by, row.reported_by, row.assigned_to, row.resolved_by,
      ])
      setAuditUserLabels(labels)
    })()
  }, [activeTab, row])

  useEffect(() => {
    setEditing(isNew || location.state?.edit === true)
  }, [isNew, defectId, location.state])

  useEffect(() => {
    if (isNew || !defectId) {
      setRow(null)
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const d = await getDefectById(defectId)
        if (!cancelled) setRow(d)
      } catch (e) {
        if (!cancelled) setErr(e?.message)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [defectId, isNew])

  if (!projectId) return <p className="text-gray-500 dark:text-gray-400 text-sm">Select a project.</p>
  if (err) return <p className="text-red-700 dark:text-red-400">{err}</p>
  if (!isNew && !row) return <p className="text-gray-500 dark:text-gray-400">Loading…</p>

  const record = row || {}

  const onSave = async (payload) => {
    const internalId = uid || (await resolveInternalUserId())
    try {
      if (isNew) {
        const inserted = await createDefect({
          ...payload,
          project_id: projectId,
          reported_by: internalId || undefined,
          created_by: internalId || undefined,
        })
        setSuccess({ op: 'created', id: inserted.id, ref: inserted.defect_ref })
        navigate(`/platform/testing/defects/${inserted.id}`, { replace: true })
        return
      }
      const updated = await updateDefect(defectId, payload)
      setRow((r) => ({ ...r, ...updated }))
      setEditing(false)
      setSuccess({ op: 'updated', id: updated.id, ref: updated.defect_ref })
    } catch (e) {
      setErr(e?.message || 'Save failed')
    }
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => navigate(-1)} className="text-sm font-medium text-emerald-700 hover:text-emerald-800 hover:underline dark:text-emerald-300 dark:hover:text-emerald-200">
        ← All defects
      </button>
      {success && (
        <div
          className="rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-4 py-3 text-emerald-100 text-sm"
          role="status"
        >
          Successfully {success.op} defect <strong>{success.ref || success.id}</strong> (id: {success.id}).
        </div>
      )}
      {!isNew && (
        <DetailAuditTabList activeTab={activeTab} onChange={setActiveTab} />
      )}

      {activeTab === 'audit' && !isNew && (
        <div className="space-y-4">
          {!row ? (
            <p className="text-sm text-gray-600 dark:text-gray-400">Audit details appear after this defect is saved.</p>
          ) : (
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
          )}
          <DefectHistoryTimeline defectId={row.id} />
        </div>
      )}

      {(activeTab === 'details' || isNew) && (
      <>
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
              onExportExcel={() => exportRecordToExcel(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)}
              onExportWord={() => exportRecordToWord(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)}
              onExportPPT={() => exportRecordToPPT(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)}
              onExportCSV={() => exportRecordToCSV(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)}
              onExportXML={() => exportRecordToXML(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)}
              onExportJSON={() => exportRecordToJSON(DEFECT_EXPORT_SECTIONS, record, `defect_${row.defect_ref || row.id}`)}
              onExportPrint={() => exportRecordToPrint(DEFECT_EXPORT_SECTIONS, record)}
            />
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-sm text-gray-900 dark:text-white"
            >
              Edit
            </button>
          </div>
        </div>
      )}
      {(isNew || editing) && (
        <DefectForm defect={isNew ? null : row} projectId={projectId} uploadedByUserId={uid} onSubmit={onSave} disabled={false} />
      )}
      {!isNew && row && !editing && (
        <>
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-4 space-y-2 text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
            {row.description}
          </div>
          <DefectCommentSection defectId={row.id} currentUserId={uid} />
          <DefectAttachmentUploader projectId={row.project_id} defectId={row.id} uploadedByUserId={uid} />
        </>
      )}
      </>
      )}
    </div>
  )
}
