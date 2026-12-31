/**
 * v1370 — PMO › Approvals on the move (M5, M7, M10): switch WhatsApp / SMS on for the organisation (with the notice),
 * the reminder working days, and this month's message allowance. Platform only: /pmo/oversight/approvals-on-the-move
 * PMO admins change it; others who can open the page see it read-only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import * as api from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import { ErrorLine, MODULE_CODE, ModuleOff, PageTitle, formatWhen, inputClass, muted, panel, primaryBtn, secondaryBtn } from './common.jsx'

export const NOTICE_TEXT = [
  'WhatsApp and SMS messages are sent through an outside message provider and count against your monthly allowance.',
  'Each person still chooses for themselves, confirms their own number and gives their own consent, which they can withdraw at any time.',
  'Messages show only the type of approval, its reference and the project code, with a link; people sign in to see the details.',
  'Your organisation is responsible for having a lawful basis to contact its people this way.',
].join('\n\n')

const HELP_KEYS = [
  'public.mobile_approvals_settings.messaging_enabled',
  'public.mobile_approvals_settings.reminder_working_days',
]

/** Allowance gauge: used of (monthly + top-ups). */
export function allowanceView(a) {
  const total = (Number(a?.monthly) || 0) + (Number(a?.topups) || 0)
  const used = Number(a?.used) || 0
  const pct = total > 0 ? Math.min(100, Math.round((100 * used) / total)) : 0
  return { total, used, left: Math.max(0, Number(a?.left) || 0), pct, tone: pct >= 100 ? 'red' : pct >= 80 ? 'amber' : 'green' }
}

const BAR = { green: 'bg-green-600', amber: 'bg-amber-500', red: 'bg-red-600' }

export default function ApprovalsOnTheMovePmoPage() {
  const { db } = useAppConfig()
  const access = useModuleAccess(MODULE_CODE)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const [data, setData] = useState(null)
  const [values, setValues] = useState(null)
  const [tab, setTab] = useState('details')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      setData(await api.getSettings(db))
      setValues(null)
    } catch (e) {
      setError(e.message)
    }
  }, [db])

  useEffect(() => {
    if (!access.available || !db) return undefined
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [access.available, db, load])

  const start = useMemo(() => ({
    messaging_enabled: Boolean(data?.effective?.messaging_enabled),
    reminder_working_days: Number(data?.effective?.reminder_working_days) || 2,
  }), [data])
  const current = values || start
  const dirty = Boolean(values) && (current.messaging_enabled !== start.messaging_enabled
    || Number(current.reminder_working_days) !== start.reminder_working_days)
  useUnsavedChangesGuard(dirty)
  const canEdit = Boolean(data?.can_edit)
  const org = data?.organisation
  const gauge = allowanceView(data?.allowance)

  const save = async () => {
    setError('')
    const days = Number(current.reminder_working_days)
    if (!Number.isInteger(days) || days < 1 || days > 20) { setError('Reminder days must be a whole number from 1 to 20.'); return }
    let noticeAccepted = false
    if (current.messaging_enabled && !start.messaging_enabled) {
      noticeAccepted = await confirm({ title: 'Switch on WhatsApp and SMS?', message: NOTICE_TEXT, confirmLabel: 'I accept — switch on' })
      if (!noticeAccepted) return
    }
    setSaving(true)
    try {
      const res = await api.setSettings(db, { messaging_enabled: current.messaging_enabled, reminder_working_days: days, notice_accepted: noticeAccepted })
      setData(res)
      setValues(null)
      showSuccess({ recordId: 'Approvals on the move', operation: 'updated', message: 'The new settings apply straight away.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <PageTitle title="Approvals on the move" subtitle="WhatsApp and SMS for your organisation, reminders, and this month's message allowance." />
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error} />
        {access.available && data && (
          <>
            <section className={`${panel} p-4 space-y-2`} aria-label="Allowance">
              <h2 className="text-sm font-semibold">WhatsApp and SMS this month</h2>
              <div className="h-3 w-full rounded-full bg-gray-200 dark:bg-gray-700" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={gauge.pct} aria-label="Allowance used">
                <div className={`h-3 rounded-full ${BAR[gauge.tone]}`} style={{ width: `${gauge.pct}%` }} />
              </div>
              <p className={`text-sm ${muted}`}>
                {gauge.total > 0
                  ? `${gauge.used} of ${gauge.total} messages used (${gauge.pct}%), ${gauge.left} left. When it is used up, WhatsApp and SMS pause until next month; phone notifications and email carry on.`
                  : 'Your plan has no WhatsApp or SMS allowance. Phone notifications and email still work.'}
              </p>
            </section>
            <DetailAuditTabList activeTab={tab} onChange={setTab} />
            {tab === 'audit' && (
              org ? (
                <AuditDetailsPanel>
                  <AuditCard title="Identity"><AuditField label="Record" value="Organisation approvals on the move settings" /></AuditCard>
                  <AuditCard title="Classification">
                    <AuditField label="Notice accepted" value={org.notice_accepted_at ? `${formatWhen(org.notice_accepted_at)} by ${org.notice_accepted_by_name || '—'}` : 'Not yet'} />
                  </AuditCard>
                  <AuditCard title="Record history">
                    <AuditField label="Created" value={formatWhen(org.created_at)} />
                    <AuditField label="Last changed" value={formatWhen(org.updated_at)} />
                    <AuditField label="Changed by" value={org.updated_by_name} />
                  </AuditCard>
                </AuditDetailsPanel>
              ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after your organisation saves its own settings. Until then the system defaults apply.</p>
            )}
            {tab === 'details' && (
              <FieldHelpScope helpKeys={HELP_KEYS} formKey="mobile-approvals-settings">
                <form className={`${panel} p-4 space-y-4`} onSubmit={(e) => { e.preventDefault(); save() }} noValidate>
                  {!canEdit && <p className={`text-sm ${muted}`}>Only a PMO admin can change these settings.</p>}
                  <div className="flex items-center gap-3">
                    <input
                      id="ma-messaging"
                      type="checkbox"
                      className="h-4 w-4"
                      disabled={!canEdit || saving}
                      checked={current.messaging_enabled}
                      onChange={(e) => setValues({ ...current, messaging_enabled: e.target.checked })}
                    />
                    <FieldLabelWithHelp helpKey="public.mobile_approvals_settings.messaging_enabled" htmlFor="ma-messaging" control="checkbox" className="text-sm font-medium">
                      WhatsApp and SMS for approvals
                    </FieldLabelWithHelp>
                  </div>
                  <div className="max-w-xs">
                    <FieldLabelWithHelp helpKey="public.mobile_approvals_settings.reminder_working_days" htmlFor="ma-days" control="number" min={1} max={20} required className="block text-sm font-medium mb-1">
                      Reminder after (working days)
                    </FieldLabelWithHelp>
                    <input
                      id="ma-days"
                      type="number"
                      min={1}
                      max={20}
                      step={1}
                      className={inputClass}
                      disabled={!canEdit || saving}
                      value={current.reminder_working_days}
                      onChange={(e) => setValues({ ...current, reminder_working_days: e.target.value })}
                    />
                    <p className={`text-xs ${muted} mt-1`}>The approver is reminded once after this many working days; after twice as many, the requester is told it is still waiting.</p>
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <button type="submit" className={primaryBtn} disabled={saving || !dirty}>Save</button>
                      {dirty && <button type="button" className={secondaryBtn} disabled={saving} onClick={() => setValues(null)}>Cancel</button>}
                    </div>
                  )}
                </form>
              </FieldHelpScope>
            )}
          </>
        )}
      </div>
      {dialog}
      {modal}
    </div>
  )
}
