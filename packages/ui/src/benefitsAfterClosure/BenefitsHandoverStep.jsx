/**
 * v1368 — Benefits handover at closure (B2, B10, B11).
 * Each open benefit of the project gets an owner after closure, its first measurement date and a review-by date.
 * Rows save one at a time (plan §5: no draft queue needed); the unsaved-changes guard covers edits not yet saved.
 * Platform: shown in the closure form's Benefits section, with the derived transition status.
 * Simulator: shown on the Practice "Closing a project" page, with "Advance one period".
 * Renders nothing while the module is off, so the closure form is unchanged (B10: the flag stays hand-set).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FastForward, Save } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import {
  advancePeriod,
  benefitStatusLabel,
  defaultHandoverRow,
  frequencyLabel,
  getHandover,
  saveHandover,
  transitionLabel,
  validateHandoverRow,
} from '@nidus/shared/services/benefitsAfterClosureService'
import FieldLabelWithHelp from '../FieldLabelWithHelp'
import RegionalDateInput from '../RegionalDateInput'
import SelectField from '../SelectField'
import { muted, panel, primaryBtn, secondaryBtn } from './common.jsx'

const TRANSITION_TONES = {
  complete: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  in_progress: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  not_started: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
}

const sameRow = (a, b) =>
  (a?.owner_id || '') === (b?.owner_id || '') &&
  (a?.next_due_date || '') === (b?.next_due_date || '') &&
  (a?.review_by_date || '') === (b?.review_by_date || '')

export default function BenefitsHandoverStep({ projectRef, onStatusChange, className = '' }) {
  const { db, app } = useAppConfig()
  const { available, loading: accessLoading } = useModuleAccess('benefits_after_closure')
  const { showSuccess, modal } = useSuccessModal()
  const [data, setData] = useState(null)
  const [rows, setRows] = useState({})
  const [saved, setSaved] = useState({})
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const schema = app === 'simulator' ? 'sim' : 'public'
  const keys = ['owner_user_id', 'tracking_frequency', 'next_due_date', 'review_by_date'].map((f) => `${schema}.benefit_aftercare.${f}`)

  const apply = useCallback((d) => {
    setData(d)
    const next = {}
    for (const b of d?.benefits || []) next[b.benefit_id] = defaultHandoverRow(b, { today: d.today, defaultReviewBy: d.default_review_by })
    setRows(next)
    setSaved(next)
    onStatusChange?.(d?.transition_status || null)
  }, [onStatusChange])

  const load = useCallback(async () => {
    if (!available || !projectRef) return
    try {
      apply(await getHandover(db, projectRef))
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [db, projectRef, available, apply])

  useEffect(() => {
    // Load after the effect returns (state is set in the callback, not in the effect body).
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  const benefits = useMemo(() => data?.benefits || [], [data])
  const dirtyIds = benefits.filter((b) => !sameRow(rows[b.benefit_id], saved[b.benefit_id])).map((b) => b.benefit_id)
  const pendingIds = benefits.filter((b) => !b.handed_over || dirtyIds.includes(b.benefit_id)).map((b) => b.benefit_id)
  useUnsavedChangesGuard(dirtyIds.length > 0)

  if (accessLoading || !available) return null

  const canEdit = Boolean(data?.can_edit)
  const members = (data?.members || []).map((m) => ({ value: m.id, label: m.name }))
  const set = (id, k, v) => setRows((cur) => ({ ...cur, [id]: { ...cur[id], [k]: v } }))

  const save = async (ids) => {
    const nextErrors = {}
    for (const id of ids) {
      const b = benefits.find((x) => x.benefit_id === id)
      const problem = validateHandoverRow(rows[id], { today: data?.today, frequency: b?.frequency })
      if (problem) nextErrors[id] = problem
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    setBusy(ids.length === 1 ? ids[0] : 'all')
    setError('')
    try {
      const d = await saveHandover(db, projectRef, ids.map((id) => rows[id]))
      apply(d)
      const first = benefits.find((x) => x.benefit_id === ids[0])
      showSuccess({
        recordId: ids.length === 1 ? first?.benefit_ref : `${ids.length} benefits`,
        operation: 'updated',
        message: ids.length === 1 ? `"${first?.name}" is handed over.` : 'The benefits are handed over.',
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  const advance = async () => {
    setBusy('advance')
    setError('')
    try {
      const res = await advancePeriod(db, projectRef)
      await load()
      showSuccess({
        recordId: data?.project?.code || 'Practice project',
        operation: 'updated',
        message: `Moved ${res?.advanced ?? 0} practice benefit(s) one period on. Measurements may now be due on My benefits.`,
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  const status = data?.transition_status
  return (
    <FieldHelpScope helpKeys={keys}>
      <section className={`${panel} p-4 space-y-3 text-gray-900 dark:text-gray-100 ${className}`} aria-label="Benefits handover">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Benefits handover</h3>
            <p className={`text-sm ${muted}`}>
              Give each benefit an owner who keeps measuring it after the project closes, the first measurement date and the date to review tracking.
              {!canEdit && ' Only the project manager or a PMO admin can change this.'}
            </p>
          </div>
          {status && (
            <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TRANSITION_TONES[status] || TRANSITION_TONES.not_started}`}>
              Transition: {transitionLabel(status)}
            </span>
          )}
        </div>

        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {!data && !error && <p className={`text-sm ${muted}`}>Loading…</p>}
        {data && benefits.length === 0 && (
          <p className={`text-sm ${muted}`}>No open benefits on this project. Nothing needs handing over.</p>
        )}

        {benefits.length > 0 && (
          <div className="space-y-3">
            {benefits.map((b) => {
              const r = rows[b.benefit_id] || {}
              const onDemand = b.frequency === 'on_demand'
              const id = `bac-${b.benefit_id}`
              const dirty = !sameRow(r, saved[b.benefit_id])
              return (
                <div key={b.benefit_id} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <span className="font-medium">{b.name}</span>{' '}
                      <span className="font-mono text-xs text-blue-600 dark:text-blue-400">{b.benefit_ref}</span>
                      <span className={`text-xs ml-2 ${muted}`}>{benefitStatusLabel(b.benefit_status)}</span>
                    </div>
                    <span className={`text-xs ${b.handed_over ? 'text-green-700 dark:text-green-300' : muted}`}>
                      {b.handed_over ? 'Handed over' : 'Not handed over yet'}
                    </span>
                  </div>
                  <fieldset disabled={!canEdit || Boolean(busy)} className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div>
                      <FieldLabelWithHelp helpKey={keys[0]} htmlFor={`${id}-owner`} required listOptions={false}>Owner after closure</FieldLabelWithHelp>
                      <SelectField
                        id={`${id}-owner`}
                        options={members}
                        value={r.owner_id || ''}
                        onChange={(v) => set(b.benefit_id, 'owner_id', v)}
                        placeholder="Choose the owner…"
                        forceSearchable={members.length > 8}
                      />
                    </div>
                    <div>
                      <FieldLabelWithHelp helpKey={keys[1]} htmlFor={`${id}-freq`}>Measure every</FieldLabelWithHelp>
                      <p id={`${id}-freq`} className="text-sm py-2">{frequencyLabel(b.frequency)}</p>
                    </div>
                    <div>
                      <FieldLabelWithHelp helpKey={keys[2]} htmlFor={`${id}-due`} required={!onDemand}>First measurement due</FieldLabelWithHelp>
                      {onDemand ? (
                        <p id={`${id}-due`} className={`text-sm py-2 ${muted}`}>Not needed</p>
                      ) : (
                        <RegionalDateInput id={`${id}-due`} value={r.next_due_date || ''} min={data?.today} onChange={(v) => set(b.benefit_id, 'next_due_date', v)} />
                      )}
                    </div>
                    <div>
                      <FieldLabelWithHelp helpKey={keys[3]} htmlFor={`${id}-review`} required>Review tracking by</FieldLabelWithHelp>
                      <RegionalDateInput id={`${id}-review`} value={r.review_by_date || ''} min={data?.today} onChange={(v) => set(b.benefit_id, 'review_by_date', v)} />
                    </div>
                  </fieldset>
                  {errors[b.benefit_id] && <p role="alert" className="text-sm text-red-700 dark:text-red-300 mt-2">{errors[b.benefit_id]}</p>}
                  {canEdit && (
                    <div className="mt-2 flex justify-end">
                      <button type="button" className={secondaryBtn} onClick={() => save([b.benefit_id])} disabled={Boolean(busy) || (!dirty && b.handed_over)}>
                        <Save className="h-4 w-4" aria-hidden="true" />
                        {busy === b.benefit_id ? 'Saving…' : b.handed_over ? 'Save changes' : 'Hand over'}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {canEdit && (pendingIds.length > 1 || app === 'simulator') && (
          <div className="flex flex-wrap gap-2 justify-end">
            {pendingIds.length > 1 && (
              <button type="button" className={primaryBtn} onClick={() => save(pendingIds)} disabled={Boolean(busy)}>
                {busy === 'all' ? 'Saving…' : `Hand over all ${pendingIds.length}`}
              </button>
            )}
            {app === 'simulator' && benefits.some((b) => b.handed_over) && (
              <button type="button" className={secondaryBtn} onClick={advance} disabled={Boolean(busy)}
                title="Practice only: moves the handed-over benefits one tracking period on, so you can practise recording measurements.">
                <FastForward className="h-4 w-4" aria-hidden="true" />
                {busy === 'advance' ? 'Advancing…' : 'Advance one period'}
              </button>
            )}
          </div>
        )}
        {modal}
      </section>
    </FieldHelpScope>
  )
}
