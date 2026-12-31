/**
 * v1370 — Status updates history (M9): the quick RAG updates of a project, newest first.
 * Platform /pm/reporting/status-updates?projectId= (project from usePlatformProjectId, rule 16.1)
 * Simulator /simulator/practice-status-updates?projectId=
 * Newest first is the owner's order for a history (M9; an exception to rule 40.1 recorded in the plan).
 */
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import { usePlatformProjectId } from '@nidus/shared/hooks/usePlatformProjectId.js'
import * as api from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import { approvalsBase, ragLabel } from '@nidus/shared/mobileApprovals/approvalLinks.js'
import SimpleRecordList from '../SimpleRecordList'
import RowActionButton from '../RowActionButton.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import ProjectPicker, { useMyProjects } from './ProjectPicker.jsx'
import { ErrorLine, MODULE_CODE, ModuleOff, PageTitle, RagBadge, formatWhen, muted, primaryBtn } from './common.jsx'

function StatusUpdatesBody({ preferredId = null }) {
  const { db, app } = useAppConfig()
  const access = useModuleAccess(MODULE_CODE)
  const { projects, chosen, choose, error: projectError, loading: projectsLoading } = useMyProjects(access.available, preferredId)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const projectKey = chosen?.id

  const load = useCallback(async () => {
    if (!projectKey) { setRows([]); return }
    setLoading(true)
    setError('')
    try {
      setRows(await api.listStatusUpdates(db, projectKey))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [db, projectKey])

  useEffect(() => {
    if (!access.available || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [access.available, db, load])

  const remove = async (row) => {
    const ok = await confirm({ title: `Delete status update ${row.status_reference}?`, message: 'It is removed from the project history.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    try {
      const res = await api.deleteStatusUpdate(db, row.id)
      await load()
      showSuccess({ recordId: res?.status_reference || row.status_reference, operation: 'deleted', message: 'The status update is removed.' })
    } catch (e) {
      setError(e.message)
    }
  }

  const columns = [
    { key: 'created_at', label: 'When', primary: true, render: (r) => formatWhen(r.created_at), sortValue: (r) => -new Date(r.created_at).getTime() },
    { key: 'status_reference', label: 'Reference' },
    { key: 'rag', label: 'Status', render: (r) => <RagBadge rag={r.rag} />, sortValue: (r) => ragLabel(r.rag) },
    { key: 'note', label: 'Note' },
    { key: 'created_by_name', label: 'By' },
    {
      key: 'actions',
      label: 'Actions',
      render: (r) => (r.can_delete ? <RowActionButton variant="delete" label={`Delete ${r.status_reference}`} onClick={(e) => { e?.stopPropagation?.(); remove(r) }} /> : null),
      sortValue: () => '',
    },
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <PageTitle title="Status updates" subtitle="Quick status updates on the project, newest first. The latest starts the next highlight report.">
          {access.available && chosen && (
            <Link to={`${approvalsBase(app)}/update?projectId=${encodeURIComponent(chosen.code || chosen.id)}`} className={primaryBtn}>Add status update</Link>
          )}
        </PageTitle>
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error || projectError} />
        {access.available && (
          <>
            <div className="max-w-md">
              <label htmlFor="ma-project" data-help="exempt" className="block text-sm font-medium mb-1">Project</label>
              {projectsLoading ? <p className={`text-sm ${muted}`}>Loading…</p> : (
                projects?.length
                  ? <ProjectPicker projects={projects} value={chosen?.id} onChange={choose} />
                  : <p className={`text-sm ${muted}`}>You are not on any project with status updates.</p>
              )}
            </div>
            {chosen && (
              <SimpleRecordList
                pageId={`${app}-status-updates`}
                columns={columns}
                rows={rows}
                loading={loading}
                emptyText="No status updates yet."
                searchPlaceholder="Search status updates…"
                exportBaseName={`Status updates ${chosen.code || ''}`.trim()}
              />
            )}
          </>
        )}
      </div>
      {dialog}
      {modal}
    </div>
  )
}

function PlatformStatusUpdates() {
  const { projectId } = usePlatformProjectId()
  return <StatusUpdatesBody preferredId={projectId} />
}

export default function StatusUpdatesPage() {
  const { app } = useAppConfig()
  return app === 'simulator' ? <StatusUpdatesBody /> : <PlatformStatusUpdates />
}
