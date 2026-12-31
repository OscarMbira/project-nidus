/**
 * v1369 — resolve a clash (F5): someone changed the same field while this device was offline. Each clashing
 * field is shown side by side; keep mine, keep theirs or type a new value. The values not chosen stay on the
 * record's Audit tab. offline-sync/clash/:clientId
 */
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { fieldLabel } from '@nidus/shared/fieldCapture/mergeFields.js'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import FieldCaptureAuditCard from './FieldCaptureAuditCard.jsx'
import { BackButton, ModuleOff, formatWhen, inputClass, muted, offlineBase, panel, primaryBtn, secondaryBtn } from './common.jsx'

function show(v) {
  if (v === null || v === undefined || v === '') return '— (empty)'
  if (Array.isArray(v)) return v.length && v[0]?.photo_id ? `${v.length} photo(s)` : v.join(', ')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

export default function ClashPage() {
  const { app } = useAppConfig()
  const { clientId } = useParams()
  const navigate = useNavigate()
  const fc = useFieldCapture()
  const { showSuccess, modal } = useSuccessModal()
  const item = fc.items.find((i) => i.client_id === clientId) || null
  const pack = item ? fc.getPack(item.project_id) : null
  const register = (pack?.registers || []).find((r) => r.id === item?.register_id)
  const fields = register?.fields || []
  const clashes = item?.clashes || []
  const [choices, setChoices] = useState({})
  const [typed, setTyped] = useState({})
  const [tab, setTab] = useState('details')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const dirty = !done && Object.keys(choices).length > 0
  const { confirmDiscard } = useUnsavedChangesGuard(dirty)

  const gone = fc.ready && !item && !done

  const allChosen = clashes.length > 0 && clashes.every((c) => choices[c.field] && (choices[c.field] !== 'edit' || typed[c.field] !== undefined))

  const apply = async () => {
    setSaving(true)
    setError('')
    try {
      const resolved = {}
      clashes.forEach((c) => {
        resolved[c.field] = choices[c.field] === 'edit' ? { value: typed[c.field] } : choices[c.field]
      })
      await fc.resolveClash(clientId, resolved)
      setDone(true)
      showSuccess({
        recordId: item.display_id || item.label || 'Record',
        operation: 'updated',
        message: fc.offlineMode ? 'Your choice is saved on this device and syncs when the signal returns.' : 'Your choice is saved and syncing now.',
        onOk: () => navigate(offlineBase(app)),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const cancel = () => confirmDiscard(() => navigate(-1))

  const label = (path) => (item?.kind === 'task_update'
    ? ({ status_id: 'Status', percentage_complete: '% complete' }[path] || path)
    : fieldLabel(path, fields))
  const statusName = (id) => (pack?.task_statuses || []).find((s) => s.id === id)?.name
  const value = (c, v) => (item?.kind === 'task_update' && c.field === 'status_id' ? statusName(v) || show(v) : show(v))

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <BackButton />
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Resolve a clash</h1>
          <p className={`text-sm ${muted}`}>
            {item ? <>Someone changed <strong>{item.display_id || item.label}</strong> while you were offline. Choose which value to keep for each field.</> : ''}
          </p>
        </div>
        {!fc.moduleOn && <ModuleOff />}
        {gone && <p className={`${panel} p-4 text-sm`}>This change no longer needs attention.</p>}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {fc.moduleOn && item && (
          <>
            <DetailAuditTabList activeTab={tab} onChange={setTab} />
            {tab === 'audit' && (
              <AuditDetailsPanel>
                <AuditCard title="Identity">
                  <AuditField label="Record ID" value={item.display_id || item.label} />
                </AuditCard>
                <AuditCard title="Classification">
                  <AuditField label="Register" value={register?.label || item.register_label || (item.kind === 'task_update' ? 'Task' : '')} />
                  <AuditField label={app === 'simulator' ? 'Practice project' : 'Project'} value={pack?.project?.code || pack?.project?.name} />
                </AuditCard>
                <AuditCard title="Record history">
                  <AuditField label="Changed on this device" value={formatWhen(item.captured_at)} />
                  <AuditField label="Changed by someone else" value={formatWhen(item.server_updated_at)} />
                </AuditCard>
                {!fc.offlineMode && (item.record_id || item.task_id) && (
                  <FieldCaptureAuditCard kind={item.kind === 'task_update' ? 'task' : 'register'} recordId={item.record_id || item.task_id} fields={fields} />
                )}
              </AuditDetailsPanel>
            )}
            {tab === 'details' && (
              <div className="space-y-3">
                {clashes.map((c) => (
                  <fieldset key={c.field} className={`${panel} p-4 space-y-3`}>
                    <legend className="px-1 text-sm font-semibold">{label(c.field)}</legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {[['mine', 'Yours (this device)', c.mine], ['theirs', 'Theirs (saved now)', c.server]].map(([key, title, v]) => (
                        <label key={key} className={`block cursor-pointer rounded-lg border p-3 ${choices[c.field] === key ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30 dark:border-blue-400' : 'border-gray-200 dark:border-gray-700'}`} data-help="exempt">
                          <span className="flex items-center gap-2 text-sm font-medium">
                            <input type="radio" name={`clash-${c.field}`} checked={choices[c.field] === key} onChange={() => setChoices({ ...choices, [c.field]: key })} />
                            Keep {title.toLowerCase()}
                          </span>
                          <span className="mt-1 block break-words text-sm">{value(c, v)}</span>
                        </label>
                      ))}
                    </div>
                    {typeof c.mine !== 'object' && (
                      <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm" data-help="exempt">
                          <input type="radio" name={`clash-${c.field}`} checked={choices[c.field] === 'edit'} onChange={() => setChoices({ ...choices, [c.field]: 'edit' })} />
                          Type a new value
                        </label>
                        {choices[c.field] === 'edit' && (
                          <input aria-label={`New value for ${label(c.field)}`} data-help="exempt" className={inputClass} value={typed[c.field] ?? ''} onChange={(e) => setTyped({ ...typed, [c.field]: e.target.value })} />
                        )}
                      </div>
                    )}
                  </fieldset>
                ))}
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={secondaryBtn} onClick={cancel}>Cancel</button>
                  <button type="button" className={primaryBtn} disabled={!allChosen || saving} onClick={apply} data-testid="fc-resolve-clash">
                    {saving ? 'Saving…' : 'Save my choices'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        {modal}
      </div>
    </div>
  )
}
