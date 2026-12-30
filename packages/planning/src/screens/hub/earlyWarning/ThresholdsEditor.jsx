/**
 * v1365 — early-warning thresholds form (E4). Used on the project page (scope 'project', the project
 * manager) and the organisation page (scope 'organisation', PMO admin / account owner).
 * Each signal: switch on / off, Watch at, At risk at — blank uses the value above it (organisation, then
 * system). Unsaved-changes guard (rule 52), field help (rule 76), success modal (rule 16).
 * Rule 37 (hold / draft) does not apply: small settings saved straight away (plan §5).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import {
  buildThresholdRows,
  formatSignalValue,
  getThresholds,
  saveThresholds,
  validateThreshold,
} from '@nidus/shared/services/earlyWarningService'
import { ErrorNotice, GROUP_LABELS, card, muted, primaryBtn, secondaryBtn, useEarlyWarningDb } from './earlyWarningCommon.jsx'

const COMPARE = { lte: '≤', lt: '<', gte: '≥' }

export default function ThresholdsEditor({ scope, projectRef = null, onSaved }) {
  const { db, app } = useEarlyWarningDb()
  const schema = app === 'simulator' ? 'sim' : 'public'
  const helpKeys = useMemo(() => [
    `${schema}.early_warning_thresholds.is_enabled`,
    `${schema}.early_warning_thresholds.watch_value`,
    `${schema}.early_warning_thresholds.at_risk_value`,
  ], [schema])
  const { showSuccess, modal } = useSuccessModal()
  const [data, setData] = useState(null)
  const [edits, setEdits] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const next = await getThresholds(db, scope, projectRef)
      setError('')
      setData(next)
      setEdits({})
    } catch (e) {
      setError(e.message)
    }
  }, [db, scope, projectRef])

  useEffect(() => {
    let cancelled = false
    getThresholds(db, scope, projectRef)
      .then((next) => { if (!cancelled) { setError(''); setData(next); setEdits({}) } })
      .catch((e) => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [db, scope, projectRef])

  const layerKey = scope === 'project' ? 'project' : 'organisation'
  const isDirty = Object.keys(edits).length > 0
  useUnsavedChangesGuard(isDirty)

  const signals = data?.signals || []
  const canEdit = Boolean(data?.can_edit)

  // What this layer holds now, with any unsaved edit on top.
  const current = (s) => {
    const e = edits[s.signal_code]
    if (e?.inherit) return { enabled: true, watch: '', at_risk: '', inherit: true }
    const own = s[layerKey]
    return {
      enabled: e ? e.is_enabled !== false : own ? own.enabled !== false : true,
      watch: e ? e.watch_value : own?.watch ?? '',
      at_risk: e ? e.at_risk_value : own?.at_risk ?? '',
      inherit: false,
    }
  }
  // The value used when this layer is blank.
  const inherited = (s) => {
    if (scope === 'project' && s.organisation) {
      return { watch: s.organisation.watch ?? s.system.watch, at_risk: s.organisation.at_risk ?? s.system.at_risk, from: 'organisation' }
    }
    return { watch: s.system.watch, at_risk: s.system.at_risk, from: 'system' }
  }

  const setField = (s, field, value) => {
    const c = current(s)
    setEdits((prev) => ({
      ...prev,
      [s.signal_code]: {
        is_enabled: field === 'is_enabled' ? value : c.enabled,
        watch_value: field === 'watch_value' ? value : c.watch,
        at_risk_value: field === 'at_risk_value' ? value : c.at_risk,
      },
    }))
  }

  const errors = Object.fromEntries(signals.map((s) => {
    const c = current(s)
    return [s.signal_code, c.inherit ? '' : validateThreshold(s, c.watch, c.at_risk)]
  }))
  const hasErrors = Object.values(errors).some(Boolean)

  const save = async () => {
    if (hasErrors || !isDirty) return
    setSaving(true)
    setError('')
    try {
      const result = await saveThresholds(db, scope, projectRef, buildThresholdRows(signals, edits))
      await load()
      showSuccess({
        recordId: result?.reference || (scope === 'project' ? projectRef : 'Organisation'),
        operation: 'updated',
        message: `Early-warning thresholds saved (${result?.saved || 0} changed, ${result?.removed || 0} reset). The next check uses them.`,
      })
      onSaved?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  if (error && !data) return <ErrorNotice message={error} />
  if (!data) return <p className={`text-sm ${muted}`}>Loading thresholds…</p>

  const groups = ['schedule', 'risk', 'cost', 'activity'].filter((g) => signals.some((s) => s.group === g))

  return (
    <FieldHelpScope helpKeys={helpKeys}>
      <div className="space-y-4">
        <p className={`text-sm ${muted}`}>
          {scope === 'project'
            ? 'Settings for this project only. Leave a value blank to use the organisation setting (or the system default).'
            : 'Settings for every project in your organisation. A project manager can still set their own for one project.'}
          {!canEdit && ' You can view these settings; only the project manager or a PMO admin can change them.'}
        </p>
        <ErrorNotice message={error} />
        {groups.map((g) => (
          <section key={g} className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{GROUP_LABELS[g]}</h3>
            {signals.filter((s) => s.group === g).map((s) => {
              const c = current(s)
              const inh = inherited(s)
              const id = `ew-${scope}-${s.signal_code}`
              const hasOwn = Boolean(s[layerKey]) && !c.inherit
              return (
                <div key={s.signal_code} className={`${card} p-4`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-gray-900 dark:text-gray-100">{s.label}</p>
                      <p className={`text-xs ${muted}`}>{s.description}</p>
                    </div>
                    <span className={`text-xs ${muted}`}>
                      In use: {s.effective?.enabled === false ? 'off' : `Watch ${COMPARE[s.comparison]} ${formatSignalValue(s.effective?.watch, s.unit)}`}
                      {s.effective?.enabled !== false && s.effective?.at_risk != null && ` · At risk ${COMPARE[s.comparison]} ${formatSignalValue(s.effective.at_risk, s.unit)}`}
                      {` (${s.effective?.source || 'system'})`}
                    </span>
                  </div>
                  <fieldset disabled={!canEdit || s.system?.enabled === false} className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <FieldLabelWithHelp helpKey={helpKeys[0]} htmlFor={`${id}-on`} control="checkbox" className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                      <input id={`${id}-on`} type="checkbox" checked={c.enabled} onChange={(e) => setField(s, 'is_enabled', e.target.checked)}
                        className="h-4 w-4 rounded border-gray-300 dark:border-gray-600" />
                      Check this signal
                    </FieldLabelWithHelp>
                    <div>
                      <FieldLabelWithHelp helpKey={helpKeys[1]} htmlFor={`${id}-watch`} className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                        Watch at ({COMPARE[s.comparison]})
                      </FieldLabelWithHelp>
                      <input id={`${id}-watch`} type="number" step="any" inputMode="decimal" value={c.watch ?? ''}
                        placeholder={inh.watch == null ? '' : `${inh.watch} (${inh.from})`}
                        onChange={(e) => setField(s, 'watch_value', e.target.value)}
                        className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100" />
                    </div>
                    <div>
                      <FieldLabelWithHelp helpKey={helpKeys[2]} htmlFor={`${id}-risk`} className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                        At risk at ({COMPARE[s.comparison]})
                      </FieldLabelWithHelp>
                      <input id={`${id}-risk`} type="number" step="any" inputMode="decimal" value={c.at_risk ?? ''}
                        placeholder={inh.at_risk == null ? 'Not used' : `${inh.at_risk} (${inh.from})`}
                        onChange={(e) => setField(s, 'at_risk_value', e.target.value)}
                        className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100" />
                    </div>
                  </fieldset>
                  {s.system?.enabled === false && <p className={`mt-2 text-xs ${muted}`}>This signal is switched off for everyone by the system administrator.</p>}
                  {errors[s.signal_code] && <p className="mt-2 text-xs text-red-700 dark:text-red-300">{errors[s.signal_code]}</p>}
                  {canEdit && (hasOwn || edits[s.signal_code]) && (
                    <button type="button" className="mt-2 text-xs text-blue-700 dark:text-blue-300 hover:underline"
                      onClick={() => setEdits((prev) => {
                        if (!s[layerKey]) { const next = { ...prev }; delete next[s.signal_code]; return next }
                        return { ...prev, [s.signal_code]: { inherit: true } }
                      })}>
                      {c.inherit ? `Will use the ${inh.from} setting` : `Use the ${inh.from} setting`}
                    </button>
                  )}
                </div>
              )
            })}
          </section>
        ))}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryBtn} disabled={!isDirty || hasErrors || saving} onClick={save}>
              {saving ? 'Saving…' : 'Save thresholds'}
            </button>
            <button type="button" className={secondaryBtn} disabled={!isDirty || saving} onClick={() => setEdits({})}>
              Undo changes
            </button>
          </div>
        )}
        {modal}
      </div>
    </FieldHelpScope>
  )
}
