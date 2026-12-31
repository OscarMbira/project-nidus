/**
 * v1369 — one offline project (F1, F2, F8): its offline registers and records, and my open tasks, read from the
 * device (with queued changes applied). Works without a signal. New record / open record / update task.
 * Platform /platform/offline-sync/project/:projectRef · Simulator /simulator/… · Planner /app/offline-sync/project/:projectRef.
 */
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { packTasks, registerRecords, statusLabel } from '@nidus/shared/fieldCapture/packView.js'
import SimpleRecordList from '../SimpleRecordList'
import { BackButton, ModuleOff, OfflineBanner, StateBadge, formatWhen, muted, offlineBase, panel, primaryBtn } from './common.jsx'

export default function OfflineProjectPage() {
  const { app } = useAppConfig()
  const { projectRef } = useParams()
  const fc = useFieldCapture()
  const navigate = useNavigate()
  const base = offlineBase(app)
  const project = fc.offlineProjects.find((p) => String(p.id) === projectRef || p.code === projectRef)
  const pack = project ? fc.getPack(project.id) : fc.packs.find((p) => String(p.project?.id) === projectRef || p.project?.code === projectRef)
  const registers = pack?.registers || []
  const [registerId, setRegisterId] = useState('')
  const current = registers.find((r) => r.id === registerId) || registers[0]
  const statuses = pack?.task_statuses || []

  const records = current ? registerRecords(pack, fc.items, current.id) : []
  const tasks = packTasks(pack, fc.items)
  const projectKey = pack?.project?.code || pack?.project?.id

  const recordColumns = [
    { key: 'title', label: 'Title', primary: true },
    { key: 'display_id', label: 'ID', render: (r) => (r.display_id
      ? <span className="font-mono text-blue-600 dark:text-blue-400">{r.display_id}</span>
      : <span className={`text-xs ${muted}`}>After sync</span>) },
    { key: 'status', label: 'Status', sortValue: (r) => statusLabel(current, r.status), render: (r) => statusLabel(current, r.status) },
    { key: 'updated_at', label: 'Changed', sortValue: (r) => r.updated_at, render: (r) => formatWhen(r.updated_at) },
    { key: 'pending', label: 'On this device', sortValue: (r) => r.pending || '', render: (r) => (r.pending ? <StateBadge state={r.pending} /> : '') },
  ]

  const statusName = (id) => statuses.find((s) => s.id === id)?.name || '—'
  const taskColumns = [
    { key: 'task_name', label: 'Task', primary: true },
    { key: 'task_code', label: 'ID', render: (t) => <span className="font-mono text-blue-600 dark:text-blue-400">{t.task_code || '—'}</span> },
    { key: 'status_id', label: 'Status', sortValue: (t) => statusName(t.status_id), render: (t) => statusName(t.status_id) },
    { key: 'percentage_complete', label: '% complete', sortValue: (t) => Number(t.percentage_complete) || 0, render: (t) => `${Number(t.percentage_complete) || 0}%` },
    { key: 'due_date', label: 'Due', sortValue: (t) => t.due_date || t.planned_end_date || '', render: (t) => t.due_date || t.planned_end_date || '—' },
    { key: 'pending', label: 'On this device', sortValue: (t) => t.pending || '', render: (t) => (t.pending ? <StateBadge state={t.pending} /> : '') },
  ]

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-7xl mx-auto space-y-4">
        <BackButton label="Back to Offline & sync" />
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{pack?.project?.name || 'Offline project'}</h1>
          <p className={`text-sm ${muted}`}>
            {pack ? `Offline copy updated ${formatWhen(pack.refreshed_at || pack.generated_at)}.` : ''}
          </p>
        </div>
        {!fc.moduleOn && <ModuleOff />}
        {fc.moduleOn && fc.offlineMode && <OfflineBanner practise={fc.practiseOffline && fc.online} />}
        {fc.moduleOn && !pack && (
          <p className={`${panel} p-4 text-sm`}>
            This project is not on this device. <Link className="text-blue-700 dark:text-blue-300 hover:underline" to={base}>Make it available offline</Link> while you have a connection.
          </p>
        )}
        {fc.moduleOn && pack && (
          <>
            <section className={`${panel} p-4 space-y-3`} aria-label="Offline registers">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="fc-register" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1" data-help="exempt">Register</label>
                  <select id="fc-register" data-help="exempt" value={current?.id || ''} onChange={(e) => setRegisterId(e.target.value)}
                    className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100">
                    {registers.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </select>
                </div>
                {current && (
                  <button type="button" className={primaryBtn} data-testid="fc-new-record"
                    onClick={() => navigate(`${base}/record/new?project=${encodeURIComponent(projectKey)}&register=${encodeURIComponent(current.id)}`)}>
                    <Plus className="h-4 w-4" aria-hidden="true" /> New {current.label} record
                  </button>
                )}
              </div>
              {registers.length === 0 && <p className={`text-sm ${muted}`}>No register of this project works offline. A PMO admin chooses them on the Field capture page.</p>}
              {current && (
                <SimpleRecordList
                  pageId={`offline-records-${app}`}
                  columns={recordColumns}
                  rows={records}
                  emptyText={`No ${current.label} records on this device.`}
                  searchPlaceholder="Search records…"
                  exportBaseName={current.label}
                  rowKey={(r) => r.id}
                  onRowClick={(r) => navigate(`${base}/record/${r.id}?project=${encodeURIComponent(projectKey)}`)}
                />
              )}
            </section>

            <section className={`${panel} p-4 space-y-3`} aria-label="My open tasks">
              <h2 className="text-base font-semibold">My open tasks</h2>
              <p className={`text-xs ${muted}`}>Update status and % complete, and add a progress note with photos. Changing dates, links or adding tasks needs a connection.</p>
              <SimpleRecordList
                pageId={`offline-tasks-${app}`}
                columns={taskColumns}
                rows={tasks}
                emptyText="No open tasks assigned to you in this project."
                searchPlaceholder="Search tasks…"
                exportBaseName="My open tasks"
                rowKey={(t) => t.id}
                onRowClick={(t) => navigate(`${base}/task/${t.id}?project=${encodeURIComponent(projectKey)}`)}
              />
            </section>
          </>
        )}
      </div>
    </div>
  )
}
