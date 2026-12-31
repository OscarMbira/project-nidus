/**
 * v1370 — Approval alerts (M3, M5, M13): how I am told about approvals — phone notification, WhatsApp, SMS, email —
 * my mobile number (confirmed with a one-time code) and my own consent, which I can withdraw at any time.
 * Platform /platform/approval-alerts · Simulator /simulator/approval-alerts (practice: the code is shown on screen
 * and messages land in the phone preview).
 * Props: pushControl — the app's own device switch for phone notifications (PushNotificationToggle), Platform only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import * as api from '@nidus/shared/mobileApprovals/mobileApprovalsService.js'
import { looksLikeE164 } from '@nidus/shared/mobileApprovals/approvalLinks.js'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import DetailAuditTabList from '../DetailAuditTabList.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  BackButton, ErrorLine, MODULE_CODE, ModuleOff, PageTitle, formatWhen, inputClass, muted, panel, primaryBtn, secondaryBtn,
  useHelpSchema,
} from './common.jsx'

const CHANNELS = [
  { key: 'push_on', label: 'Phone notification' },
  { key: 'email_on', label: 'Email' },
  { key: 'whatsapp_on', label: 'WhatsApp' },
  { key: 'sms_on', label: 'SMS' },
]

export const CONSENT_TEXT =
  'I agree to receive approval messages by WhatsApp or SMS on this number. Messages show only the type, reference and project code, with a link. I can withdraw this at any time by switching them off.'

export default function ApprovalAlertsPage({ pushControl = null }) {
  const { db, app } = useAppConfig()
  const sim = app === 'simulator'
  const schema = useHelpSchema()
  const access = useModuleAccess(MODULE_CODE)
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const [contact, setContactState] = useState(null)
  const [values, setValues] = useState(null)
  const [consent, setConsent] = useState(false)
  const [phone, setPhone] = useState('')
  const [codeChannel, setCodeChannel] = useState('sms')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(null)
  const [tab, setTab] = useState('details')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const helpKeys = useMemo(() => [
    ...CHANNELS.map((c) => `${schema}.mobile_approvals_contacts.${c.key}`),
    `${schema}.mobile_approvals_contacts.phone_e164`,
    `${schema}.mobile_approvals_contacts.consent`,
    `${schema}.mobile_approvals_codes.code`,
  ], [schema])

  const load = useCallback(async () => {
    setError('')
    try {
      const c = await api.getContact(db)
      setContactState(c)
      setValues(null)
      setConsent(false)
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

  const start = useMemo(() => Object.fromEntries(CHANNELS.map((c) => [c.key, Boolean(contact?.[c.key])])), [contact])
  const current = values || start
  const dirty = Boolean(values) && CHANNELS.some((c) => current[c.key] !== start[c.key])
  useUnsavedChangesGuard(dirty || phone.trim() !== '' || code.trim() !== '')

  const messagingAllowed = sim || Boolean(contact?.messaging_enabled)
  const verified = Boolean(contact?.phone_verified)
  const turningOnMessages = (current.whatsapp_on && !(start.whatsapp_on && contact?.whatsapp_consent))
    || (current.sms_on && !(start.sms_on && contact?.sms_consent))

  const toggle = (key) => setValues({ ...current, [key]: !current[key] })

  const save = async () => {
    setError('')
    if (turningOnMessages && !consent) { setError('Tick the consent box to receive WhatsApp or SMS messages.'); return }
    setBusy(true)
    try {
      const res = await api.setContact(db, { ...current, consent })
      setContactState(res)
      setValues(null)
      setConsent(false)
      showSuccess({ recordId: 'Approval alerts', operation: 'updated', message: 'Your choices apply to the next approval.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const sendCode = async () => {
    setError('')
    if (!looksLikeE164(phone)) { setError('Enter the mobile number with its country code, for example +44 20 7946 0123.'); return }
    setBusy(true)
    try {
      const res = await api.startNumber(db, phone, codeChannel)
      setCodeSent(res)
      setCode('')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const confirmCode = async () => {
    setError('')
    if (!/^\d{6}$/.test(code.trim())) { setError('Enter the 6-digit code.'); return }
    setBusy(true)
    try {
      const res = await api.confirmNumber(db, code.trim())
      setContactState(res)
      setCodeSent(null)
      setCode('')
      setPhone('')
      showSuccess({ recordId: res?.phone || 'Mobile number', operation: 'updated', message: 'Your mobile number is confirmed. You can now switch on WhatsApp or SMS.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const removeNumber = async () => {
    const ok = await confirm({
      title: 'Remove your mobile number?',
      message: 'WhatsApp and SMS are switched off and your consent is withdrawn. Phone notifications and email are not affected.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.removeNumber(db)
      setContactState(res)
      showSuccess({ recordId: 'Mobile number', operation: 'deleted', message: 'Your number and WhatsApp / SMS consent are removed.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-2xl mx-auto space-y-4">
        <BackButton />
        <PageTitle
          title="Approval alerts"
          subtitle={sim
            ? 'Practise choosing how you are told about approvals. Nothing leaves Nidus: every message lands in the phone preview.'
            : 'Choose how you are told when an approval is waiting for you.'}
        >
          {sim && <Link to="/simulator/phone-preview" className={secondaryBtn}>Phone preview</Link>}
        </PageTitle>
        {!access.loading && !access.available && <ModuleOff />}
        <ErrorLine message={error} />
        {access.available && contact && (
          <>
            <DetailAuditTabList activeTab={tab} onChange={setTab} />
            {tab === 'audit' && (
              contact.updated_at ? (
                <AuditDetailsPanel>
                  <AuditCard title="Identity"><AuditField label="Record" value="Your approval alert choices" /></AuditCard>
                  <AuditCard title="Classification">
                    <AuditField label="Mobile number" value={contact.phone || 'None'} />
                    <AuditField label="Number confirmed" value={verified ? 'Yes' : 'No'} />
                  </AuditCard>
                  <AuditCard title="Record history">
                    <AuditField label="Created" value={formatWhen(contact.created_at || contact.updated_at)} />
                    <AuditField label="Last changed" value={formatWhen(contact.updated_at)} />
                  </AuditCard>
                </AuditDetailsPanel>
              ) : <p className={`${panel} p-4 text-sm ${muted}`}>Audit details appear after you save your choices.</p>
            )}
            {tab === 'details' && (
              <FieldHelpScope helpKeys={helpKeys} formKey="mobile-approvals-alerts">
                <section className={`${panel} p-4 space-y-3`} aria-label="Channels">
                  <h2 className="text-sm font-semibold">How you are told</h2>
                  {!messagingAllowed && (
                    <p className={`text-sm ${muted}`}>WhatsApp and SMS are switched off for your organisation. A PMO admin can switch them on.</p>
                  )}
                  {CHANNELS.map((c) => {
                    const msg = c.key === 'whatsapp_on' || c.key === 'sms_on'
                    const disabled = busy || (msg && (!messagingAllowed || !verified) && !current[c.key])
                    return (
                      <div key={c.key} className="flex items-center gap-3">
                        <input
                          id={`ma-${c.key}`}
                          type="checkbox"
                          className="h-4 w-4"
                          checked={Boolean(current[c.key])}
                          disabled={disabled}
                          onChange={() => toggle(c.key)}
                        />
                        <FieldLabelWithHelp helpKey={`${schema}.mobile_approvals_contacts.${c.key}`} htmlFor={`ma-${c.key}`} control="checkbox" className="text-sm">
                          {c.label}
                        </FieldLabelWithHelp>
                        {msg && !verified && <span className={`text-xs ${muted}`}>Confirm your number first</span>}
                      </div>
                    )
                  })}
                  {current.push_on && pushControl && <div className="pl-7">{pushControl}</div>}
                  {current.push_on && !sim && (
                    <p className={`text-xs ${muted} pl-7`}>
                      On an iPhone, phone notifications work after you add Nidus to your Home Screen (Share → Add to Home Screen) and open it from there.
                    </p>
                  )}
                  {turningOnMessages && (
                    <div className="flex items-start gap-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 p-3">
                      <input id="ma-consent" type="checkbox" className="h-4 w-4 mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                      <FieldLabelWithHelp helpKey={`${schema}.mobile_approvals_contacts.consent`} htmlFor="ma-consent" control="checkbox" required className="text-sm text-amber-900 dark:text-amber-100">
                        {CONSENT_TEXT}
                      </FieldLabelWithHelp>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button type="button" className={primaryBtn} disabled={busy || !dirty} onClick={save}>Save</button>
                    {dirty && <button type="button" className={secondaryBtn} disabled={busy} onClick={() => { setValues(null); setConsent(false) }}>Cancel</button>}
                  </div>
                </section>

                <section className={`${panel} p-4 space-y-3`} aria-label="Mobile number">
                  <h2 className="text-sm font-semibold">Mobile number</h2>
                  {contact.phone ? (
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      <span className="font-mono">{contact.phone}</span>
                      <span className={verified ? 'text-green-700 dark:text-green-300' : muted}>{verified ? 'Confirmed' : 'Not confirmed'}</span>
                      <button type="button" className={secondaryBtn} disabled={busy} onClick={removeNumber}>Remove number</button>
                    </div>
                  ) : <p className={`text-sm ${muted}`}>No number yet. Add one to get WhatsApp or SMS messages.</p>}

                  <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                    <div>
                      <FieldLabelWithHelp helpKey={`${schema}.mobile_approvals_contacts.phone_e164`} htmlFor="ma-phone" className="block text-sm font-medium mb-1">
                        {contact.phone ? 'Change number' : 'Mobile number'}
                      </FieldLabelWithHelp>
                      <input id="ma-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+44 20 7946 0123" className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor="ma-code-channel" data-help="exempt" className="block text-sm font-medium mb-1">Send the code by</label>
                      <select id="ma-code-channel" className={inputClass} value={codeChannel} onChange={(e) => setCodeChannel(e.target.value)}>
                        <option value="sms">SMS</option>
                        <option value="whatsapp">WhatsApp</option>
                      </select>
                    </div>
                  </div>
                  <button type="button" className={secondaryBtn} disabled={busy || !phone.trim() || !messagingAllowed} onClick={sendCode}>Send code</button>

                  {(codeSent || contact.pending_phone) && (
                    <div className="space-y-2 rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                      {sim && (codeSent?.code || contact.pending_code) && (
                        <p role="status" className="text-sm">Practice: your code is <span className="font-mono font-semibold">{codeSent?.code || contact.pending_code}</span>. The real system sends it to your phone.</p>
                      )}
                      {!sim && <p role="status" className="text-sm">We sent a 6-digit code to {codeSent?.phone || contact.pending_phone}. It works for 10 minutes.</p>}
                      <FieldLabelWithHelp helpKey={`${schema}.mobile_approvals_codes.code`} htmlFor="ma-code" required className="block text-sm font-medium">Code</FieldLabelWithHelp>
                      <div className="flex gap-2">
                        <input id="ma-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={`${inputClass} max-w-[10rem] font-mono`} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                        <button type="button" className={primaryBtn} disabled={busy || code.length !== 6} onClick={confirmCode}>Confirm</button>
                      </div>
                    </div>
                  )}
                </section>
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
