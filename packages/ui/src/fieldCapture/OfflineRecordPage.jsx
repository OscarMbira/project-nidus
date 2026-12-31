/**
 * v1369 — capture or change a register record with or without a signal (F1, F3, F4, F5).
 * The form is drawn from the project's offline copy (fields, statuses); saving puts the change in the queue on
 * this device, then it syncs. New: offline-sync/record/new?project=&register= · Edit: offline-sync/record/:recordId?project=
 */
import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { MapPin, Save } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { findRecord } from '@nidus/shared/fieldCapture/packView.js'
import { makeRegisterCreate, makeRegisterEdit, newId } from '@nidus/shared/fieldCapture/outbox.js'
import { sameValue } from '@nidus/shared/fieldCapture/mergeFields.js'
import { captureLocation, formatLocation, mapLink } from '@nidus/shared/fieldCapture/captureLocation.js'
import { registerFieldHelpKey } from '@nidus/shared/utils/fieldHelp'
import { isFieldVisible } from '@nidus/shared/utils/registerFieldGroups'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import RegisterFieldInput from '../RegisterFieldInput.jsx'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import PhotosFieldInput from './PhotosFieldInput.jsx'
import FieldCaptureAuditCard from './FieldCaptureAuditCard.jsx'
import { BackButton, ModuleOff, OfflineBanner, StateBadge, formatWhen, inputClass, muted, offlineBase, panel, primaryBtn, secondaryBtn } from './common.jsx'

const TOP_KEYS = ['public.local_register_records.title', 'public.local_register_records.description', 'public.local_register_records.status']

function findPack(fc, ref) {
  if (!ref) return null
  return fc.packs.find((p) => String(p.project?.id) === ref || p.project?.code === ref) || null
}

function blankValues(register) {
  const wf = Array.isArray(register?.status_workflow) ? register.status_workflow : []
  return { title: '', description: '', status: wf[0]?.key || '', field_values: {} }
}

export default function OfflineRecordPage() {
  const { app } = useAppConfig()
  const { recordId } = useParams()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const fc = useFieldCapture()
  const { showSuccess, modal } = useSuccessModal()
  const base = offlineBase(app)
  const isNew = !recordId || recordId === 'new'
  const pack = findPack(fc, search.get('project'))
  const hit = !isNew && pack ? findRecord(pack, fc.items, recordId) : null
  const register = isNew ? (pack?.registers || []).find((r) => r.id === search.get('register')) : hit?.register
  const record = hit?.record || null

  // The values the form started from; keyed on the ids so a background pack refresh does not reset the form.
  const start = useMemo(() => {
    if (!register || (!isNew && !record)) return null
    return isNew ? blankValues(register) : {
      title: record.title || '', description: record.description || '', status: record.status || '',
      field_values: { ...(record.field_values || {}) },
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [register?.id, record?.id, isNew])
  const [values, setValues] = useState(null)
  const current = values || start
  const [tab, setTab] = useState('details')
  const [addedPhotos, setAddedPhotos] = useState([])
  const [location, setLocation] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const dirty = Boolean(values && start && !sameValue(values, start))
  const { confirmDiscard } = useUnsavedChangesGuard(dirty)

  const fields = useMemo(() => (register?.fields || []).slice().sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)), [register])
  const helpKeys = useMemo(() => [...TOP_KEYS, ...fields.map((f) => registerFieldHelpKey(register?.register_key, f.field_key)).filter(Boolean)], [fields, register])
  const statuses = Array.isArray(register?.status_workflow) ? register.status_workflow : []

  const set = (patch) => setValues({ ...(current || {}), ...patch })
  const setField = (key, v) => setValues({ ...(current || {}), field_values: { ...(current?.field_values || {}), [key]: v } })

  const cancel = () => confirmDiscard(async () => {
    if (addedPhotos.length) await fc.discardPhotos(addedPhotos)
    navigate(-1)
  })

  const save = async (e) => {
    e.preventDefault()
    setError('')
    if (!current.title?.trim()) { setError('Title is required.'); return }
    const missing = fields.filter((f) => f.is_required && f.field_type !== 'photos' && isFieldVisible(f, current.field_values)
      && (current.field_values?.[f.field_key] === undefined || current.field_values?.[f.field_key] === '' || current.field_values?.[f.field_key] === null))
    if (missing.length) { setError(`Fill in: ${missing.map((f) => f.field_label).join(', ')}.`); return }
    setSaving(true)
    try {
      const loc = register.record_location ? (location || await captureLocation()) : null
      const photoEntries = fields.filter((f) => f.field_type === 'photos').flatMap((f) => current.field_values?.[f.field_key] || [])
      const common = { projectId: pack.project.id, capturedAt: new Date().toISOString(), location: loc, deviceLabel: fc.deviceLabel }
      const item = isNew
        ? makeRegisterCreate({ register, values: current, recordId: newId(), ...common })
        : makeRegisterEdit({ record, register, edited: current, ...common })
      if (!item) { navigate(-1); return }
      await fc.queueChange(item, photoEntries)
      setValues(null)
      setAddedPhotos([])
      showSuccess({
        recordId: record?.display_id || current.title,
        operation: isNew ? 'created' : 'updated',
        message: fc.offlineMode
          ? 'Saved on this device. It syncs when the signal returns.'
          : 'Saved on this device and syncing now.',
        onOk: () => navigate(`${base}/project/${encodeURIComponent(pack.project.code || pack.project.id)}`),
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const takeLocation = async () => setLocation(await captureLocation())
  const title = isNew ? `New ${register?.label || 'record'}` : (record?.title || 'Record')

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <BackButton />
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{title}</h1>
          {record?.display_id && <span className="font-mono text-sm text-blue-600 dark:text-blue-400">{record.display_id}</span>}
          {record?.pending && <StateBadge state={record.pending} />}
        </div>
        {!fc.moduleOn && <ModuleOff />}
        {fc.moduleOn && fc.offlineMode && <OfflineBanner practise={fc.practiseOffline && fc.online} />}
        {fc.moduleOn && (!pack || !register || (!isNew && !record)) && (
          <p className={`${panel} p-4 text-sm`}>This record is not in the offline copy on this device.</p>
        )}
        {fc.moduleOn && pack && register && current && (
          <>
            <DetailAuditTabList activeTab={tab} onChange={setTab} />
            {tab === 'audit' && (
              isNew || !record?.created_at ? (
                <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after this record is saved and synced.</p>
              ) : (
                <AuditDetailsPanel>
                  <AuditCard title="Identity">
                    <AuditField label="Record ID" value={record.display_id || 'After sync'} />
                    <AuditField label="Title" value={record.title} />
                  </AuditCard>
                  <AuditCard title="Classification">
                    <AuditField label="Register" value={register.label} />
                    <AuditField label={app === 'simulator' ? 'Practice project' : 'Project'} value={pack.project.code || pack.project.name} />
                  </AuditCard>
                  <AuditCard title="Record history">
                    <AuditField label="Created" value={formatWhen(record.created_at)} />
                    <AuditField label="Last changed" value={formatWhen(record.updated_at)} />
                  </AuditCard>
                  {!fc.offlineMode && <FieldCaptureAuditCard kind="register" recordId={record.id} fields={fields} />}
                </AuditDetailsPanel>
              )
            )}
            {tab === 'details' && (
              <FieldHelpScope helpKeys={helpKeys} formKey={`offline-record:${register.register_key}`} projectId={pack.project.id}>
                <form onSubmit={save} className={`${panel} p-4 space-y-4`} noValidate>
                  <div>
                    <FieldLabelWithHelp helpKey="public.local_register_records.title" htmlFor="fc-title" required className="block text-sm font-medium mb-1">Title</FieldLabelWithHelp>
                    <input id="fc-title" className={inputClass} value={current.title} onChange={(e) => set({ title: e.target.value })} required maxLength={500} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey="public.local_register_records.description" htmlFor="fc-description" className="block text-sm font-medium mb-1">Description</FieldLabelWithHelp>
                    <textarea id="fc-description" rows={3} className={inputClass} value={current.description || ''} onChange={(e) => set({ description: e.target.value })} />
                  </div>
                  {statuses.length > 0 && (
                    <div>
                      <FieldLabelWithHelp helpKey="public.local_register_records.status" htmlFor="fc-status" control="select" options={statuses.map((s) => s.label)} className="block text-sm font-medium mb-1">Status</FieldLabelWithHelp>
                      <select id="fc-status" className={inputClass} value={current.status || ''} onChange={(e) => set({ status: e.target.value })}>
                        {statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </select>
                    </div>
                  )}
                  {fields.filter((f) => isFieldVisible(f, current.field_values)).map((f) => (
                    <div key={f.field_key}>
                      <FieldLabelWithHelp helpKey={registerFieldHelpKey(register.register_key, f.field_key)} htmlFor={`fc-f-${f.field_key}`} required={f.is_required} className="block text-sm font-medium mb-1">
                        {f.field_label}
                      </FieldLabelWithHelp>
                      {f.field_type === 'photos' ? (
                        <PhotosFieldInput
                          id={`fc-f-${f.field_key}`}
                          value={current.field_values?.[f.field_key]}
                          onChange={(v) => setField(f.field_key, v)}
                          projectId={pack.project.id}
                          recordLocation={register.record_location}
                          label={f.field_label}
                          onPhotosAdded={(added) => setAddedPhotos((prev) => [...prev, ...added])}
                        />
                      ) : (
                        <div id={`fc-f-${f.field_key}`}>
                          <RegisterFieldInput field={f} value={current.field_values?.[f.field_key]} onChange={(v) => setField(f.field_key, v)} />
                        </div>
                      )}
                    </div>
                  ))}
                  {register.record_location && (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <MapPin className="h-4 w-4 text-gray-500 dark:text-gray-400" aria-hidden="true" />
                      {location
                        ? <a className="text-blue-700 dark:text-blue-300 hover:underline" href={mapLink(location.lat, location.lng)} target="_blank" rel="noreferrer">{formatLocation(location)}</a>
                        : <span className={muted}>The location is saved with this record when you save.</span>}
                      <button type="button" className={secondaryBtn} onClick={takeLocation}>Use my location now</button>
                    </div>
                  )}
                  {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" className={secondaryBtn} onClick={cancel}>Cancel</button>
                    <button type="submit" className={primaryBtn} disabled={saving} data-testid="fc-save-record">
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
