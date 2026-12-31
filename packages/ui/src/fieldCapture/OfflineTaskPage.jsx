/**
 * v1369 — update one of my tasks with or without a signal (F8): status, % complete, and a progress note with
 * photos. Dates, links and new tasks need a connection (the planning page). offline-sync/task/:taskId?project=
 */
import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Save } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { packTasks } from '@nidus/shared/fieldCapture/packView.js'
import { makeTaskUpdate } from '@nidus/shared/fieldCapture/outbox.js'
import { captureLocation } from '@nidus/shared/fieldCapture/captureLocation.js'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import PhotosFieldInput from './PhotosFieldInput.jsx'
import FieldCaptureAuditCard from './FieldCaptureAuditCard.jsx'
import { BackButton, ModuleOff, OfflineBanner, StateBadge, formatWhen, inputClass, offlineBase, panel, primaryBtn, secondaryBtn } from './common.jsx'

const HELP_KEYS = ['public.tasks.status_id', 'public.tasks.percentage_complete', 'public.task_progress_notes.note', 'public.task_progress_notes.photos']

export default function OfflineTaskPage() {
  const { app } = useAppConfig()
  const { taskId } = useParams()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const fc = useFieldCapture()
  const { showSuccess, modal } = useSuccessModal()
  const base = offlineBase(app)
  const ref = search.get('project')
  const pack = fc.packs.find((p) => String(p.project?.id) === ref || p.project?.code === ref)
    || fc.packs.find((p) => (p.tasks || []).some((t) => t.id === taskId)) || null
  const task = useMemo(() => packTasks(pack, fc.items).find((t) => t.id === taskId) || null, [pack, fc.items, taskId])
  const statuses = pack?.task_statuses || []

  const [statusId, setStatusId] = useState(undefined)
  const [percent, setPercent] = useState(undefined)
  const [note, setNote] = useState('')
  const [photos, setPhotos] = useState([])
  const [tab, setTab] = useState('details')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const curStatus = statusId ?? task?.status_id ?? ''
  const curPercent = percent ?? (Number(task?.percentage_complete) || 0)
  const dirty = statusId !== undefined || percent !== undefined || Boolean(note.trim()) || photos.length > 0
  const { confirmDiscard } = useUnsavedChangesGuard(dirty)

  const cancel = () => confirmDiscard(async () => {
    if (photos.length) await fc.discardPhotos(photos)
    navigate(-1)
  })

  const save = async (e) => {
    e.preventDefault()
    setError('')
    const pct = Number(curPercent)
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) { setError('% complete must be between 0 and 100.'); return }
    setSaving(true)
    try {
      const item = makeTaskUpdate({
        task, projectId: pack.project.id, statusId: statusId, percentComplete: percent === undefined ? undefined : pct,
        note, photos, capturedAt: new Date().toISOString(), location: photos.length ? await captureLocation() : null, deviceLabel: fc.deviceLabel,
      })
      if (!item) { navigate(-1); return }
      await fc.queueChange(item, photos)
      setStatusId(undefined); setPercent(undefined); setNote(''); setPhotos([])
      showSuccess({
        recordId: task.task_code || task.task_name,
        operation: 'updated',
        message: fc.offlineMode ? 'Saved on this device. It syncs when the signal returns.' : 'Saved on this device and syncing now.',
        onOk: () => navigate(`${base}/project/${encodeURIComponent(pack.project.code || pack.project.id)}`),
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <BackButton />
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{task?.task_name || 'Task'}</h1>
          {task?.task_code && <span className="font-mono text-sm text-blue-600 dark:text-blue-400">{task.task_code}</span>}
          {task?.pending && <StateBadge state={task.pending} />}
        </div>
        {!fc.moduleOn && <ModuleOff />}
        {fc.moduleOn && fc.offlineMode && <OfflineBanner practise={fc.practiseOffline && fc.online} />}
        {fc.moduleOn && !task && <p className={`${panel} p-4 text-sm`}>This task is not in the offline copy on this device.</p>}
        {fc.moduleOn && task && (
          <>
            <DetailAuditTabList activeTab={tab} onChange={setTab} />
            {tab === 'audit' && (
              <AuditDetailsPanel>
                <AuditCard title="Identity">
                  <AuditField label="Task ID" value={task.task_code} />
                  <AuditField label="Task" value={task.task_name} />
                </AuditCard>
                <AuditCard title="Classification">
                  <AuditField label={app === 'simulator' ? 'Practice project' : 'Project'} value={pack.project.code || pack.project.name} />
                </AuditCard>
                <AuditCard title="Record history">
                  <AuditField label="Last changed" value={formatWhen(task.updated_at)} />
                </AuditCard>
                {!fc.offlineMode && <FieldCaptureAuditCard kind="task" recordId={task.id} />}
              </AuditDetailsPanel>
            )}
            {tab === 'details' && (
              <FieldHelpScope helpKeys={HELP_KEYS} formKey="offline-task" projectId={pack.project.id}>
                <form onSubmit={save} className={`${panel} p-4 space-y-4`} noValidate>
                  <div>
                    <FieldLabelWithHelp helpKey="public.tasks.status_id" htmlFor="fc-task-status" control="select" options={statuses.map((s) => s.name)} className="block text-sm font-medium mb-1">Status</FieldLabelWithHelp>
                    <select id="fc-task-status" className={inputClass} value={curStatus} onChange={(e) => setStatusId(e.target.value)}>
                      {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey="public.tasks.percentage_complete" htmlFor="fc-task-pct" control="number" min={0} max={100} className="block text-sm font-medium mb-1">% complete</FieldLabelWithHelp>
                    <input id="fc-task-pct" type="number" min={0} max={100} step={5} className={inputClass} value={curPercent} onChange={(e) => setPercent(e.target.value === '' ? 0 : Number(e.target.value))} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey="public.task_progress_notes.note" htmlFor="fc-task-note" maxLength={4000} className="block text-sm font-medium mb-1">Progress note</FieldLabelWithHelp>
                    <textarea id="fc-task-note" rows={3} maxLength={4000} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey="public.task_progress_notes.photos" htmlFor="fc-task-photos" className="block text-sm font-medium mb-1">Photos</FieldLabelWithHelp>
                    <PhotosFieldInput id="fc-task-photos" value={photos} onChange={setPhotos} projectId={pack.project.id} recordLocation label="Photos" />
                  </div>
                  {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" className={secondaryBtn} onClick={cancel}>Cancel</button>
                    <button type="submit" className={primaryBtn} disabled={saving || !dirty} data-testid="fc-save-task">
                      <Save className="h-4 w-4" aria-hidden="true" /> {saving ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </form>
              </FieldHelpScope>
            )}
          </>
        )}
        {modal}
      </div>
    </div>
  )
}
