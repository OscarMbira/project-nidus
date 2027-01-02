/**
 * v1375 — tracker state on the task page (T3). `useTaskTracker(taskId)` reads ts_task_state for the task (nothing is
 * shown, and `managed` is false, when the module is off or the task is not linked). `TaskTrackerPanel` shows the
 * item key, "Managed in tracker", a "differs in tracker" note and Unlink / Send again for the project manager.
 * While `managed` is true the task form shows status, % complete, actual dates and assignee read-only; the database
 * refuses changes to them anyway (TRACKER_MANAGED).
 */
import { useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import * as api from '@nidus/shared/trackerSync/trackerSyncService.js'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import { ErrorLine, LinkChip, smallBtn, useTrackerLoad } from './common.jsx'

export const MANAGED_HINT = 'Managed in tracker — this comes from the tracker item. Unlink the task to change it here.'

export function useTaskTracker(taskId) {
  const state = useTrackerLoad((db) => api.getTaskState(db, taskId), [taskId], !!taskId)
  const data = taskId ? state.data : null
  return { state: data, managed: !!(data?.module && data?.linked), reload: state.reload }
}

export default function TaskTrackerPanel({ taskId, taskCode, tracker, onChanged }) {
  const { db } = useAppConfig()
  const s = tracker?.state
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  if (!s?.module || (!s.linked && !s.pending)) return null

  const rows = api.differsRows(s.differs, s.sent)
  async function act(fn, message, operation) {
    setBusy(true); setError('')
    try {
      await fn()
      tracker.reload(); onChanged?.()
      showSuccess({ recordId: taskCode || taskId, operation, message })
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const unlink = async () => {
    const ok = await confirm({ title: 'Unlink this task from the tracker?', message: 'The task keeps its last synced values and becomes fully editable here. The tracker item is not changed.', confirmLabel: 'Unlink', danger: true })
    if (ok) act(() => api.unlinkTask(db, taskId), 'The task is unlinked from the tracker.', 'deleted')
  }

  return (
    <div role="status" className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-900/30 p-3 space-y-2 text-sm text-indigo-900 dark:text-indigo-100">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{s.linked ? 'Managed in tracker' : 'Being sent to the tracker'}</span>
        {s.item_key && (s.item_url
          ? <a className="font-mono underline" href={s.item_url} target="_blank" rel="noreferrer">{s.item_key}</a>
          : <span className="font-mono">{s.item_key}</span>)}
        <LinkChip link={{ state: s.linked ? 'linked' : 'pending', send_state: s.send_state, differs: rows.length > 0, note: s.note }} />
        <span className="text-xs text-indigo-700 dark:text-indigo-300">{api.providerLabel(s.provider)}</span>
      </div>
      {s.linked && <p className="text-xs">Status, % complete, actual dates and assignee come from the tracker. Name and planned dates are sent to it when they change here.</p>}
      {s.send_state === 'failed' && s.send_error && <p className="text-xs text-red-700 dark:text-red-300">Last send failed: {s.send_error}</p>}
      {rows.length > 0 && (
        <div className="text-xs">
          <p className="font-medium">Differs in tracker — someone changed these there; Nidus keeps its own values:</p>
          <ul className="list-disc pl-5">
            {rows.map((r) => <li key={r.field}>{r.label}: tracker has {r.tracker || '—'}, Nidus has {r.nidus || '—'}</li>)}
          </ul>
        </div>
      )}
      {s.note && <p className="text-xs">{s.note}</p>}
      <ErrorLine message={error} />
      {s.can_edit && (
        <div className="flex flex-wrap gap-2">
          {s.send_state === 'failed' && <button type="button" className={smallBtn} disabled={busy} onClick={() => act(() => api.sendAgain(db, taskId), 'The task will be sent again shortly.', 'updated')}>Send again</button>}
          {s.linked && <button type="button" className={smallBtn} disabled={busy} onClick={unlink}>Unlink from tracker</button>}
        </div>
      )}
      {dialog}
      {modal}
    </div>
  )
}
