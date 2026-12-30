/**
 * v1368 — Record a measurement of a benefit after closure (B4), on its own routed page (rule 65).
 * The server sets the benefit's current value and the next due date (measurement date + one period).
 * Unsaved-changes guard (rule 52), success modal (rule 16), field help (rule 76), regional date input
 * (rule 79), amount shorthand (rule 36), Audit tab with the "after save" placeholder (rule 63.1).
 * Platform /platform/benefits/my-benefits/:benefitRef/record · Simulator /simulator/benefits/my-benefits/:benefitRef/record.
 */
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { useRegionalFormatSettings } from '@nidus/shared/hooks/useRegionalFormatSettings'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { formatRegionalDate, formatRegionalNumber } from '@nidus/shared/utils/formatRegionalSettings'
import {
  DATA_QUALITY,
  benefitPath,
  dataQualityLabel,
  getBenefit,
  nextDueDate,
  recordMeasurement,
  validateMeasurement,
} from '@nidus/shared/services/benefitsAfterClosureService'
import DetailAuditTabList from '../DetailAuditTabList'
import FieldLabelWithHelp from '../FieldLabelWithHelp'
import RegionalDateInput from '../RegionalDateInput'
import SelectField from '../SelectField'
import SmartAmountInput from '../SmartAmountInput'
import { BackButton, ModuleOff, inputClass, localToday, muted, panel, primaryBtn, secondaryBtn } from './common.jsx'

const QUALITY_OPTIONS = DATA_QUALITY.map((q) => ({ value: q, label: dataQualityLabel(q) }))

export default function RecordMeasurementPage() {
  const { db, app } = useAppConfig()
  const { benefitRef } = useParams()
  const navigate = useNavigate()
  const { available, loading: accessLoading } = useModuleAccess('benefits_after_closure')
  const fmt = useRegionalFormatSettings(null)
  const { showSuccess, modal } = useSuccessModal()
  const [benefit, setBenefit] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('details')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const today = localToday()
  const blank = { measurement_date: today, measurement_value: '', data_quality: 'good', notes: '' }
  const [form, setForm] = useState(blank)
  const dirty = !saved && JSON.stringify(form) !== JSON.stringify(blank)
  const { confirmDiscard } = useUnsavedChangesGuard(dirty) || {}
  const table = app === 'simulator' ? 'sim.practice_benefit_measurements' : 'public.benefit_measurements'
  const keys = ['measurement_date', 'measurement_value', 'data_quality', 'notes'].map((f) => `${table}.${f}`)

  useEffect(() => {
    if (!available || !benefitRef) return undefined
    let cancelled = false
    getBenefit(db, benefitRef)
      .then((d) => { if (!cancelled) setBenefit(d) })
      .catch((e) => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [db, benefitRef, available])

  const b = benefit?.benefit || {}
  const ref = b.benefit_ref || benefitRef
  const canRecord = ['record', 'manage'].includes(benefit?.access) && benefit?.aftercare?.state === 'tracking'
  const problem = validateMeasurement(form, { today })
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const isMoney = /\b(usd|eur|gbp|zar|\$|£|€|currency|cost|saving|revenue|per month)\b/i.test(String(b.unit || ''))

  const save = async () => {
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError('')
    try {
      const res = await recordMeasurement(db, ref, form, { today })
      setSaved(true)
      showSuccess({
        recordId: ref,
        operation: 'created',
        message: res?.next_due_date
          ? `Measurement saved. The next one is due on ${formatRegionalDate(res.next_due_date, fmt)}.`
          : 'Measurement saved.',
        onOk: () => navigate(benefitPath(app, ref), { replace: true }),
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const cancel = () => {
    if (confirmDiscard) confirmDiscard(() => navigate(-1))
    else navigate(-1)
  }

  const next = nextDueDate(b.frequency, form.measurement_date)
  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <BackButton label="Back to the benefit" />
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Record a measurement</h1>
          {b.name && (
            <p className={`text-sm ${muted}`}>
              {b.name} · <span className="font-mono text-blue-600 dark:text-blue-400">{ref}</span> · current {b.current_value ?? '—'}
              {b.unit ? ` ${b.unit}` : ''}, target {b.target_value ?? '—'}
            </p>
          )}
        </div>
        {accessLoading && <p className={`text-sm ${muted}`}>Loading…</p>}
        {!accessLoading && !available && <ModuleOff />}
        {available && benefit && !canRecord && (
          <p className={`${panel} p-4 text-sm`}>Only the benefit owner or a PMO admin can record a measurement while tracking is open.</p>
        )}
        {available && canRecord && (
          <FieldHelpScope helpKeys={keys}>
            <div className={`${panel} p-4 space-y-4`}>
              <DetailAuditTabList activeTab={tab} onChange={setTab} ariaLabel="Measurement sections" />
              {tab === 'audit' ? (
                <p className="text-sm text-gray-700 dark:text-gray-200 py-4">Audit details appear after this record is saved. Saved measurements show on the benefit&apos;s Measurements and History tabs.</p>
              ) : (
                <fieldset disabled={saving || saved} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FieldLabelWithHelp helpKey={keys[0]} htmlFor="bac-m-date" required>Measured on</FieldLabelWithHelp>
                    <RegionalDateInput id="bac-m-date" value={form.measurement_date} max={today} onChange={(v) => set('measurement_date', v)} />
                    {next && <p className={`text-xs mt-1 ${muted}`}>The next measurement will be due on {formatRegionalDate(next, fmt)}.</p>}
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={keys[1]} htmlFor="bac-m-value" required isAmount={isMoney}>
                      Value{b.unit ? ` (${b.unit})` : ''}
                    </FieldLabelWithHelp>
                    <SmartAmountInput
                      id="bac-m-value"
                      value={form.measurement_value === '' ? null : Number(form.measurement_value)}
                      onChange={(v) => set('measurement_value', v === null || v === undefined ? '' : v)}
                      placeholder="e.g. 12500 or 12.5t"
                      decimals={2}
                    />
                    {form.measurement_value !== '' && <p className={`text-xs mt-1 ${muted}`}>{formatRegionalNumber(Number(form.measurement_value), fmt)}</p>}
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={keys[2]} htmlFor="bac-m-quality">Data quality</FieldLabelWithHelp>
                    <SelectField id="bac-m-quality" options={QUALITY_OPTIONS} value={form.data_quality} onChange={(v) => set('data_quality', v)} forceNative />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabelWithHelp helpKey={keys[3]} htmlFor="bac-m-notes">Notes</FieldLabelWithHelp>
                    <textarea id="bac-m-notes" rows={3} maxLength={2000} className={inputClass} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
                  </div>
                </fieldset>
              )}
              {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className={secondaryBtn} onClick={cancel} disabled={saving}>Cancel</button>
                <button type="button" className={primaryBtn} onClick={save} disabled={saving || saved || Boolean(problem)}>
                  {saving ? 'Saving…' : 'Save measurement'}
                </button>
              </div>
            </div>
          </FieldHelpScope>
        )}
        {available && error && !benefit && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {modal}
      </div>
    </div>
  )
}
