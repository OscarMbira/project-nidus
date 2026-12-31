/**
 * v1371 — Portal settings for the organisation (P8), PMO admin, Platform only: invitation length, code time and
 * tries, visit length, guests per portal, reminder working days. Values can only be at or below the system
 * defaults set in Admin. "Use system defaults" removes the organisation's own values.
 * Platform /pmo/admin/client-portals/settings
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { getPortalSettings, setPortalSettings, settingsReasonText } from '@nidus/shared/portalEvidence/portalService.js'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import { BackButton, ErrorLine, PageTitle, inputClass, muted, panel, primaryBtn, secondaryBtn, useDates } from './common.jsx'

export const PORTAL_SETTING_FIELDS = [
  { key: 'invite_days_default', label: 'Invitation length (days)', min: 1, maxKey: 'invite_days_max' },
  { key: 'code_minutes', label: 'Sign-in code works for (minutes)', min: 5 },
  { key: 'code_tries', label: 'Wrong code tries allowed', min: 3 },
  { key: 'visit_hours', label: 'Visit length (hours)', min: 1 },
  { key: 'max_guests', label: 'Active guests per portal', min: 1 },
  { key: 'reminder_working_days', label: 'Sign-off reminder after (working days)', min: 1, max: 30 },
]

export default function PortalSettingsPage() {
  const { db } = useAppConfig()
  const dates = useDates(null)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const [data, setData] = useState(null)
  const [values, setValues] = useState({})
  const [tab, setTab] = useState('details')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await getPortalSettings(db)
      setData(res)
      const src = res.organisation || res.system || {}
      setValues(Object.fromEntries(PORTAL_SETTING_FIELDS.map((f) => [f.key, src[f.key] ?? ''])))
    } catch (e) {
      setError(e.message)
      setData(false)
    }
  }, [db])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const startValues = useMemo(() => {
    const src = data?.organisation || data?.system || {}
    return Object.fromEntries(PORTAL_SETTING_FIELDS.map((f) => [f.key, src[f.key] ?? '']))
  }, [data])
  const dirty = PORTAL_SETTING_FIELDS.some((f) => String(values[f.key]) !== String(startValues[f.key]))
  useUnsavedChangesGuard(dirty)

  const maxFor = (f) => (f.max ?? (data?.system?.[f.maxKey || f.key]))

  const save = async () => {
    setError('')
    for (const f of PORTAL_SETTING_FIELDS) {
      const n = Number(values[f.key])
      if (!Number.isInteger(n) || n < f.min || n > maxFor(f)) { setError(`${f.label} must be a whole number from ${f.min} to ${maxFor(f)}.`); return }
    }
    setBusy(true)
    try {
      await setPortalSettings(db, Object.fromEntries(PORTAL_SETTING_FIELDS.map((f) => [f.key, Number(values[f.key])])))
      await load()
      showSuccess({ recordId: 'Portal settings', operation: 'updated', message: 'New invitations, codes and visits use these values.' })
    } catch (e) {
      setError(e.reason ? settingsReasonText(e.reason, e.result) : e.message)
    } finally {
      setBusy(false)
    }
  }

  const reset = async () => {
    const ok = await confirm({ title: 'Use the system defaults?', message: 'Your organisation’s own portal values are removed.', confirmLabel: 'Use defaults' })
    if (!ok) return
    setBusy(true)
    setError('')
    try {
      await setPortalSettings(db, null)
      await load()
      showSuccess({ recordId: 'Portal settings', operation: 'updated', message: 'Your organisation now uses the system defaults.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const org = data?.organisation
  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <BackButton />
        <PageTitle title="Client portal settings" subtitle="Limits for every client and donor portal of your organisation. Values cannot go above the system defaults." />
        <ErrorLine message={error} />
        {data === null && <p className={`text-sm ${muted}`}>Loading…</p>}
        {data && (
          <>
            <DetailAuditTabList activeTab={tab} onChange={setTab} />
            {tab === 'details' && (
              <FieldHelpScope helpKeys={PORTAL_SETTING_FIELDS.map((f) => `public.portal_settings.${f.key}`)} formKey="portal-settings">
                <fieldset disabled={busy} className={`${panel} p-4 space-y-4`}>
                  <legend className="sr-only">Portal settings</legend>
                  <p className={`text-sm ${muted}`}>{org ? 'Your organisation uses its own values.' : 'Your organisation uses the system defaults.'}</p>
                  {PORTAL_SETTING_FIELDS.map((f) => (
                    <div key={f.key} className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                      <FieldLabelWithHelp helpKey={`public.portal_settings.${f.key}`} htmlFor={`pe-set-${f.key}`} className="text-sm font-medium" required>{f.label}</FieldLabelWithHelp>
                      <div>
                        <input id={`pe-set-${f.key}`} type="number" inputMode="numeric" min={f.min} max={maxFor(f)} step={1} required className={inputClass}
                          value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
                        <p className={`text-xs ${muted}`}>System default {data.system?.[f.key]} · most allowed {maxFor(f)}</p>
                      </div>
                    </div>
                  ))}
                </fieldset>
                <div className="flex flex-wrap gap-2 mt-4">
                  <button type="button" className={primaryBtn} disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
                  {org && <button type="button" className={secondaryBtn} disabled={busy} onClick={reset}>Use system defaults</button>}
                </div>
              </FieldHelpScope>
            )}
            {tab === 'audit' && (org ? (
              <AuditDetailsPanel description="Who last changed your organisation’s portal settings.">
                <AuditCard title="Identity"><AuditField label="Record" value="Client portal settings" /></AuditCard>
                <AuditCard title="Classification"><AuditField label="Values" value="Organisation’s own" /></AuditCard>
                <AuditCard title="Record history">
                  <AuditField label="Created" value={dates.when(org.created_at)} />
                  <AuditField label="Last changed" value={dates.when(org.updated_at)} />
                  <AuditField label="Last changed by" value={org.updated_by_name || '—'} />
                </AuditCard>
              </AuditDetailsPanel>
            ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after your organisation saves its own values.</p>)}
          </>
        )}
      </div>
      {dialog}
      {modal}
    </div>
  )
}
