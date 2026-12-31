/**
 * v1369 — PMO › Field capture (F6, F7, F11). Platform: Settings (limits for the organisation), Registers (which
 * registers work offline, whether they record the location) and Offline devices (counts only, never content).
 * Simulator: Offline devices only (the learner's own devices; settings are the system defaults).
 * Platform /pmo/oversight/field-capture · Simulator /simulator/pmo/oversight/field-capture
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import * as api from '@nidus/shared/fieldCapture/fieldCaptureService.js'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import SimpleRecordList from '../SimpleRecordList'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import { ModuleOff, formatWhen, inputClass, muted, panel, primaryBtn, secondaryBtn } from './common.jsx'

const SETTING_FIELDS = [
  // Ranges match the table's CHECK constraints (SQL v1712) and the Admin defaults page (Admin v287).
  { key: 'max_offline_projects', label: 'Projects per device', min: 1, max: 20, unit: '' },
  { key: 'pack_window_days', label: 'Closed records kept for (days)', min: 7, max: 365, unit: 'days' },
  { key: 'storage_cap_mb', label: 'Storage per device (MB)', min: 50, max: 4000, unit: 'MB' },
  { key: 'photos_per_field', label: 'Photos per field', min: 1, max: 50, unit: '' },
  { key: 'photos_per_record', label: 'Photos per record', min: 1, max: 100, unit: '' },
  { key: 'photo_long_side_px', label: 'Photo long side (pixels)', min: 800, max: 3000, unit: 'px' },
  { key: 'clear_after_days', label: 'Clear unused devices after (days)', min: 1, max: 365, unit: 'days' },
]
const SETTING_HELP = SETTING_FIELDS.map((f) => `public.field_capture_settings.${f.key}`)
const REGISTER_HELP = ['public.field_capture_register_settings.works_offline', 'public.field_capture_register_settings.record_location']

function SettingsTab({ db, data, onSaved }) {
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const start = useMemo(() => {
    const out = {}
    SETTING_FIELDS.forEach((f) => { out[f.key] = Number(data?.effective?.[f.key]) || '' })
    return out
  }, [data])
  const [values, setValues] = useState(null)
  const [tab, setTab] = useState('details')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const current = values || start
  const dirty = Boolean(values) && SETTING_FIELDS.some((f) => Number(values[f.key]) !== Number(start[f.key]))
  useUnsavedChangesGuard(dirty)
  const canEdit = Boolean(data?.can_edit)
  const org = data?.organisation

  const save = async (inherit) => {
    setError('')
    if (!inherit) {
      const bad = SETTING_FIELDS.find((f) => {
        const n = Number(current[f.key])
        return !Number.isInteger(n) || n < f.min || n > f.max
      })
      if (bad) { setError(`${bad.label} must be a whole number from ${bad.min} to ${bad.max}.`); return }
      if (Number(current.photos_per_field) > Number(current.photos_per_record)) { setError('Photos per field cannot be more than photos per record.'); return }
    } else if (!(await confirm({ title: 'Use the system defaults?', message: 'Your organisation’s own limits are removed and the system defaults apply.', confirmLabel: 'Use defaults' }))) {
      return
    }
    setSaving(true)
    try {
      const payload = {}
      SETTING_FIELDS.forEach((f) => { payload[f.key] = Number(current[f.key]) })
      await api.setSettings(db, payload, inherit)
      setValues(null)
      await onSaved()
      showSuccess({ recordId: 'Field capture settings', operation: 'updated', message: inherit ? 'The system defaults now apply.' : 'The new limits apply from each device’s next sync.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <DetailAuditTabList activeTab={tab} onChange={setTab} />
      {tab === 'audit' && (
        org ? (
          <AuditDetailsPanel>
            <AuditCard title="Identity"><AuditField label="Record" value="Organisation field capture settings" /></AuditCard>
            <AuditCard title="Classification"><AuditField label="Source" value="Organisation (overrides the system defaults)" /></AuditCard>
            <AuditCard title="Record history">
              <AuditField label="Created" value={formatWhen(org.created_at)} />
              <AuditField label="Last changed" value={formatWhen(org.updated_at)} />
              <AuditField label="Changed by" value={org.updated_by_name} />
            </AuditCard>
          </AuditDetailsPanel>
        ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after your organisation saves its own settings. Until then the system defaults apply.</p>
      )}
      {tab === 'details' && (
        <FieldHelpScope helpKeys={SETTING_HELP} formKey="field-capture-settings">
          <form className={`${panel} p-4 space-y-4`} onSubmit={(e) => { e.preventDefault(); save(false) }} noValidate>
            <p className={`text-sm ${muted}`}>{org ? 'Your organisation’s own limits.' : 'The system defaults apply. Change a value to set your organisation’s own.'}</p>
            <fieldset disabled={!canEdit || saving} className="grid gap-4 sm:grid-cols-2">
              {SETTING_FIELDS.map((f) => (
                <div key={f.key}>
                  <FieldLabelWithHelp helpKey={`public.field_capture_settings.${f.key}`} htmlFor={`fc-set-${f.key}`} control="number" min={f.min} max={f.max} required className="block text-sm font-medium mb-1">{f.label}</FieldLabelWithHelp>
                  <input id={`fc-set-${f.key}`} type="number" min={f.min} max={f.max} step={1} className={inputClass} value={current[f.key]}
                    onChange={(e) => setValues({ ...current, [f.key]: e.target.value })} />
                  <p className={`mt-1 text-xs ${muted}`}>System default: {data?.defaults?.[f.key]} {f.unit}</p>
                </div>
              ))}
            </fieldset>
            {!canEdit && <p className={`text-sm ${muted}`}>Only a PMO admin of your organisation can change these.</p>}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            {canEdit && (
              <div className="flex flex-wrap justify-end gap-2">
                {org && <button type="button" className={secondaryBtn} disabled={saving} onClick={() => save(true)}>Use system defaults</button>}
                <button type="submit" className={primaryBtn} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save'}</button>
              </div>
            )}
          </form>
        </FieldHelpScope>
      )}
      {dialog}
      {modal}
    </div>
  )
}

function RegistersTab({ db, rows, canEdit, onSaved }) {
  const { showSuccess, modal } = useSuccessModal()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const change = useCallback(async (row, patch) => {
    setBusy(row.register_key)
    setError('')
    try {
      const next = { ...row, ...patch }
      await api.setRegisterSettings(db, row.register_key, next.works_offline, next.record_location, false)
      await onSaved()
      showSuccess({ recordId: row.label, operation: 'updated', message: next.works_offline ? 'This register works offline from each device’s next sync.' : 'This register no longer works offline.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }, [db, onSaved, showSuccess])

  const reset = useCallback(async (row) => {
    setBusy(row.register_key)
    try {
      await api.setRegisterSettings(db, row.register_key, null, null, true)
      await onSaved()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }, [db, onSaved])

  const columns = useMemo(() => [
    { key: 'label', label: 'Register', primary: true },
    { key: 'works_offline', label: 'Works offline', sortValue: (r) => (r.works_offline ? 1 : 0), render: (r) => (
      <input type="checkbox" aria-label={`${r.label} works offline`} data-help="exempt" checked={Boolean(r.works_offline)} disabled={!canEdit || busy === r.register_key}
        onClick={(e) => e.stopPropagation()} onChange={(e) => change(r, { works_offline: e.target.checked })} />
    ) },
    { key: 'record_location', label: 'Records the location', sortValue: (r) => (r.record_location ? 1 : 0), render: (r) => (
      <input type="checkbox" aria-label={`${r.label} records the location`} data-help="exempt" checked={Boolean(r.record_location)} disabled={!canEdit || !r.works_offline || busy === r.register_key}
        onClick={(e) => e.stopPropagation()} onChange={(e) => change(r, { record_location: e.target.checked })} />
    ) },
    { key: 'source', label: 'Set by', sortValue: (r) => r.source, render: (r) => (r.source === 'organisation'
      ? <span className="flex items-center gap-2">Your organisation {canEdit && <button type="button" className="text-xs text-blue-700 dark:text-blue-300 hover:underline" onClick={(e) => { e.stopPropagation(); reset(r) }}>Use default</button>}</span>
      : 'Default') },
  ], [canEdit, busy, change, reset])

  return (
    <FieldHelpScope helpKeys={REGISTER_HELP} formKey="field-capture-registers">
      <div className="space-y-2">
        <p className={`text-sm ${muted}`}>
          <FieldLabelWithHelp as="span" helpKey="public.field_capture_register_settings.works_offline">Works offline</FieldLabelWithHelp>
          {' · '}
          <FieldLabelWithHelp as="span" helpKey="public.field_capture_register_settings.record_location">Records the location</FieldLabelWithHelp>
        </p>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <SimpleRecordList pageId="field-capture-registers" columns={columns} rows={rows} emptyText="No registers yet." searchPlaceholder="Search registers…" exportBaseName="Field capture registers" rowKey={(r) => r.register_key} />
        {modal}
      </div>
    </FieldHelpScope>
  )
}

function DevicesTab({ rows }) {
  const columns = useMemo(() => [
    { key: 'name', label: 'Person', primary: true },
    { key: 'device_label', label: 'Device' },
    { key: 'app', label: 'App' },
    { key: 'waiting', label: 'Waiting', sortValue: (r) => Number(r.waiting) || 0 },
    { key: 'attention', label: 'Needs attention', sortValue: (r) => Number(r.attention) || 0 },
    { key: 'oldest_waiting_at', label: 'Oldest waiting', sortValue: (r) => r.oldest_waiting_at || '', render: (r) => formatWhen(r.oldest_waiting_at) },
    { key: 'last_sync_at', label: 'Last sync', sortValue: (r) => r.last_sync_at || '', render: (r) => formatWhen(r.last_sync_at) },
  ], [])
  return (
    <div className="space-y-2">
      <p className={`text-sm ${muted}`}>Counts only — what people captured stays on their device until it syncs.</p>
      <SimpleRecordList pageId="field-capture-devices" columns={columns} rows={rows} emptyText="No device has synced yet." searchPlaceholder="Search people or devices…" exportBaseName="Offline devices" rowKey={(r) => `${r.name}-${r.app}-${r.device_label}`} />
    </div>
  )
}

export default function FieldCapturePmoPage() {
  const { db, app } = useAppConfig()
  const fc = useFieldCapture()
  const sim = app === 'simulator'
  const tabs = sim ? [{ value: 'devices', label: 'Offline devices' }] : [
    { value: 'settings', label: 'Settings' },
    { value: 'registers', label: 'Registers' },
    { value: 'devices', label: 'Offline devices' },
  ]
  const [tab, setTab] = useState(tabs[0].value)
  const [settings, setSettings] = useState(null)
  const [registers, setRegisters] = useState([])
  const [devices, setDevices] = useState([])
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [s, r, d] = await Promise.all([
        sim ? Promise.resolve(null) : api.getSettings(db),
        sim ? Promise.resolve([]) : api.getRegisterSettings(db),
        api.getDeviceList(db),
      ])
      setSettings(s)
      setRegisters(r)
      setDevices(d)
    } catch (e) {
      setError(e.message)
    }
  }, [db, sim])

  useEffect(() => {
    if (!fc.moduleOn || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [db, fc.moduleOn, load])

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-7xl mx-auto space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Field capture</h1>
          <p className={`text-sm ${muted}`}>
            {sim ? 'Devices you practise offline capture on.' : 'Which registers work offline, the limits for each device, and who has changes waiting.'}
          </p>
        </div>
        {!fc.moduleOn && <ModuleOff />}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {fc.moduleOn && (
          <>
            {tabs.length > 1 && <DetailAuditTabList tabs={tabs} activeTab={tab} onChange={setTab} ariaLabel="Field capture sections" />}
            {tab === 'settings' && <SettingsTab db={db} data={settings} onSaved={load} />}
            {tab === 'registers' && <RegistersTab db={db} rows={registers} canEdit={Boolean(settings?.can_edit)} onSaved={load} />}
            {tab === 'devices' && <DevicesTab rows={devices} />}
          </>
        )}
      </div>
    </div>
  )
}
