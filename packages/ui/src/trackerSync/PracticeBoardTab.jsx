/**
 * v1375 — Simulator practice tracker board (T9). The learner plays the delivery team: move cards between To do,
 * In progress and Done, reassign, rename or delete them, or "Simulate a busy week". Each change goes through
 * sim.ts_practice_change, which applies it to the linked task exactly as a live tracker update would.
 */
import { useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import * as api from '@nidus/shared/trackerSync/trackerSyncService.js'
import SelectField from '../SelectField.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import { ErrorLine, inputClass, muted, panel, secondaryBtn, smallBtn, useTrackerLoad, useWhen } from './common.jsx'

const COLUMNS = ['todo', 'doing', 'done']

export default function PracticeBoardTab({ projectId, overview }) {
  const { db } = useAppConfig()
  const { data, error, loading, reload } = useTrackerLoad((d) => api.getPracticeBoard(d, projectId), [projectId])
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const [renaming, setRenaming] = useState(null)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const { date } = useWhen()
  const canEdit = !!data?.can_edit
  const items = data?.items || []
  const team = data?.team || []

  async function change(item, patch, message) {
    setBusy(item.id); setActionError('')
    try {
      const res = await api.changePracticeItem(db, item.id, patch)
      reload()
      if (message) {
        const followed = res.result === 'applied' && res.changes && Object.keys(res.changes).length
          ? ` The linked task now shows: ${api.changesText(res.changes)}.` : ''
        showSuccess({ recordId: item.key, operation: patch.delete ? 'deleted' : 'updated', message: `${message}${followed}` })
      }
    } catch (e) { setActionError(e.message) } finally { setBusy('') }
  }
  const remove = async (item) => {
    const ok = await confirm({ title: `Delete ${item.key}?`, message: 'As in a real tracker, the linked task is unlinked and keeps its last synced values.', confirmLabel: 'Delete', danger: true })
    if (ok) change(item, { delete: true }, 'The card was deleted.')
  }
  const busyWeek = async () => {
    setBusy('week'); setActionError('')
    try {
      const res = await api.busyWeek(db, projectId)
      reload()
      showSuccess({ recordId: overview.project_name, operation: 'updated', message: res.moved ? `${res.moved} card${res.moved === 1 ? '' : 's'} moved forward. Check the plan and the Sync log.` : 'Every card is already done.' })
    } catch (e) { setActionError(e.message) } finally { setBusy('') }
  }

  if (!overview.link) return <p className={`text-sm ${muted}`}>Link the project to the practice tracker first (Link tab).</p>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className={`text-sm ${muted} flex-1 min-w-[16rem]`}>
          You are the delivery team here. Move a card and its task's status, % complete and actual dates change in the
          plan. Rename a card or change its dates to see "differs in tracker".
        </p>
        {canEdit && <button type="button" className={secondaryBtn} disabled={busy === 'week' || !items.length} onClick={busyWeek}>Simulate a busy week</button>}
      </div>
      <ErrorLine message={error || actionError} />
      {loading && !data ? <p className={`text-sm ${muted}`}>Loading…</p> : items.length === 0 ? (
        <p className={`text-sm ${muted}`}>No cards yet. Send tasks on the Send tasks tab; each becomes a card here.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-3">
          {COLUMNS.map((col, ci) => (
            <section key={col} aria-label={api.COLUMN_LABELS[col]} className={`${panel} p-3 space-y-2 bg-gray-50 dark:bg-gray-800`}>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                {api.COLUMN_LABELS[col]} <span className={`font-normal ${muted}`}>({items.filter((i) => i.column === col).length})</span>
              </h3>
              {items.filter((i) => i.column === col).map((item) => (
                <article key={item.id} className={`${panel} p-3 space-y-2`}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-xs text-blue-600 dark:text-blue-400">{item.key}</span>
                    {item.task_code && <span className={`text-xs ${muted}`}>{item.task_code}</span>}
                  </div>
                  {renaming?.id === item.id ? (
                    <div className="flex gap-1">
                      <input aria-label="Card title" data-help="exempt" className={inputClass} maxLength={255} value={renaming.title} onChange={(e) => setRenaming({ ...renaming, title: e.target.value })} />
                      <button type="button" className={smallBtn} disabled={!renaming.title.trim()} onClick={() => { change(item, { title: renaming.title.trim() }, 'The card was renamed.'); setRenaming(null) }}>Save</button>
                      <button type="button" className={smallBtn} onClick={() => setRenaming(null)}>Cancel</button>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-900 dark:text-gray-100 break-words">{item.title}</p>
                  )}
                  <p className={`text-xs ${muted}`}>{item.start || item.due ? `${date(item.start)} – ${date(item.due)}` : 'No dates'}</p>
                  {canEdit ? (
                    <SelectField
                      id={`ts-b-who-${item.id}`}
                      aria-label={`Assignee of ${item.key}`}
                      data-help="exempt"
                      forceNative
                      options={[{ value: '', label: 'Unassigned' }, ...team.map((m) => ({ value: m.email, label: m.name }))]}
                      value={item.assignee_email || ''}
                      disabled={busy === item.id}
                      onChange={(v) => change(item, { assignee_email: v, assignee_name: team.find((m) => m.email === v)?.name || '' }, v ? 'The card was reassigned.' : 'The card is unassigned.')}
                    />
                  ) : <p className={`text-xs ${muted}`}>{item.assignee_name || 'Unassigned'}</p>}
                  {canEdit && (
                    <div className="flex flex-wrap gap-1">
                      {ci > 0 && <button type="button" className={smallBtn} disabled={busy === item.id} onClick={() => change(item, { column: COLUMNS[ci - 1] }, `Moved to ${api.COLUMN_LABELS[COLUMNS[ci - 1]]}.`)}>← {api.COLUMN_LABELS[COLUMNS[ci - 1]]}</button>}
                      {ci < 2 && <button type="button" className={smallBtn} disabled={busy === item.id} onClick={() => change(item, { column: COLUMNS[ci + 1] }, `Moved to ${api.COLUMN_LABELS[COLUMNS[ci + 1]]}.`)}>{api.COLUMN_LABELS[COLUMNS[ci + 1]]} →</button>}
                      <button type="button" className={smallBtn} onClick={() => setRenaming({ id: item.id, title: item.title })}>Rename</button>
                      <button type="button" className={`${smallBtn} text-red-700 dark:text-red-300`} disabled={busy === item.id} onClick={() => remove(item)}>Delete</button>
                    </div>
                  )}
                </article>
              ))}
            </section>
          ))}
        </div>
      )}
      {dialog}
      {modal}
    </div>
  )
}
