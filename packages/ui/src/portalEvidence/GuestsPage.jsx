/**
 * v1371 — guests of a portal (P2, P8, P15), routed at <portal>/guests. Pick a stakeholder or client contact, or type
 * an email; a warning shows when the email belongs to the organisation's own staff. Platform guests are emailed a
 * personal link (only its hash is kept — nobody, not even the project manager, sees it). Simulator guests are kept
 * for practice and never emailed (P11).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { UserPlus } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { getGuestCandidates, getTeamState, inviteGuest, renewGuest, resolvePortal, revokeGuest } from '@nidus/shared/portalEvidence/portalService.js'
import SimpleRecordList from '../SimpleRecordList'
import SelectField from '../SelectField'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import RegionalDateInput from '../RegionalDateInput'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  BackButton, Chip, ErrorLine, ModuleOff, PageTitle, accessEndDate, daysFromToday, inputClass, muted, panel, primaryBtn, smallBtn, useDates,
  useHelpSchema,
} from './common.jsx'

const EMPTY = { source: '', email: '', name: '', expiresOn: '' }
const STATUS_TONES = { active: 'green', expired: 'amber', revoked: 'grey' }

export default function GuestsPage() {
  const { id } = useParams()
  const { db, app } = useAppConfig()
  const sim = app === 'simulator'
  const schema = useHelpSchema()
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const [portal, setPortal] = useState(undefined)
  const [state, setState] = useState(null)
  const [candidates, setCandidates] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [renewing, setRenewing] = useState(null)
  const [renewDate, setRenewDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moduleOff, setModuleOff] = useState(false)
  const dates = useDates(sim ? null : portal?.project_id)

  const load = useCallback(async () => {
    setError('')
    try {
      const p = await resolvePortal(db, id)
      setPortal(p)
      if (!p) return
      const team = await getTeamState(db, p.id)
      setState(team)
      if (team.can_manage) setCandidates(await getGuestCandidates(db, p.id))
    } catch (e) {
      if (e.reason === 'module_off') setModuleOff(true)
      else setError(e.message)
      setPortal((prev) => (prev === undefined ? null : prev))
    }
  }, [db, id])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => { if (!cancelled) load() })
    return () => { cancelled = true }
  }, [load])

  useUnsavedChangesGuard(Boolean(form.email.trim() || form.name.trim() || form.source))

  const limits = state?.limits || {}
  const defaultEnd = daysFromToday(limits.invite_days_default || 90)
  const maxEnd = daysFromToday(limits.invite_days_max || 365)
  const tomorrow = daysFromToday(1)
  const candidateOptions = useMemo(() => candidates.map((c) => ({
    value: `${c.source}:${c.id}`,
    label: `${c.name || c.email}${c.organisation ? ` · ${c.organisation}` : ''} (${c.source === 'stakeholder' ? 'stakeholder' : 'client contact'})`,
  })), [candidates])
  const chosen = candidates.find((c) => `${c.source}:${c.id}` === form.source) || null
  const typedIsStaff = chosen?.is_staff
  const activeCount = (state?.guests || []).filter((g) => g.status === 'active').length
  const full = activeCount >= (limits.max_guests || 25)

  const pick = (value) => {
    const c = candidates.find((x) => `${x.source}:${x.id}` === value)
    setForm((f) => ({ ...f, source: value, email: c?.email || '', name: c?.name || '' }))
  }

  const invite = async () => {
    setError('')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError('Enter a valid email address.'); return }
    if (typedIsStaff) {
      const ok = await confirm({
        title: 'This email belongs to your own organisation',
        message: `${form.email.trim()} is a member of your organisation. Guests are meant for people outside it. Invite anyway?`,
        confirmLabel: 'Invite anyway',
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      const res = await inviteGuest(db, portal.id, {
        email: form.email.trim(),
        name: form.name.trim() || null,
        expiresOn: form.expiresOn || null,
        stakeholderId: chosen?.source === 'stakeholder' ? chosen.id : null,
        contactId: chosen?.source === 'contact' ? chosen.id : null,
      })
      setForm(EMPTY)
      await load()
      showSuccess({
        recordId: form.email.trim(),
        operation: 'created',
        message: `${sim ? 'Practice guest added — the Simulator never sends emails.' : 'An invitation with a personal link has been emailed.'} Access ends after ${dates.date(res?.expires_on)}.${res?.is_staff ? ' Note: this email belongs to your own organisation.' : ''}`,
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (g) => {
    const ok = await confirm({ title: `Revoke access for ${g.name || g.email}?`, message: 'Their link and any open visit stop working at once.', confirmLabel: 'Revoke', danger: true })
    if (!ok) return
    setBusy(true)
    setError('')
    try {
      await revokeGuest(db, g.id)
      await load()
      showSuccess({ recordId: g.email, operation: 'updated', message: 'Access is revoked.' })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const renew = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await renewGuest(db, renewing.id, renewDate || null)
      const who = renewing.email
      setRenewing(null)
      await load()
      showSuccess({
        recordId: who,
        operation: 'updated',
        message: `${sim ? 'Access renewed.' : 'A new personal link has been emailed; the old link no longer works.'} Access ends after ${dates.date(res?.expires_on)}.`,
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (portal === undefined && !moduleOff) return <div className={`p-8 ${muted}`}>Loading…</div>
  if (moduleOff) return <div className="px-4 py-6 max-w-4xl mx-auto"><BackButton /><ModuleOff /></div>
  if (!portal || !state) {
    return (
      <div className="px-4 py-6 max-w-4xl mx-auto">
        <BackButton />
        <ErrorLine message={error} />
        <p className={`text-sm ${muted}`}>This portal could not be found, or you are not on its project.</p>
      </div>
    )
  }

  const columns = [
    { key: 'name', label: 'Guest', primary: true, render: (g) => g.name || g.email, sortValue: (g) => (g.name || g.email || '').toLowerCase() },
    { key: 'email', label: 'Email' },
    { key: 'status', label: 'Status', render: (g) => <Chip tone={STATUS_TONES[g.status]}>{g.status.charAt(0).toUpperCase() + g.status.slice(1)}</Chip> },
    { key: 'expires_at', label: 'Access ends', render: (g) => (g.expires_at ? dates.date(accessEndDate(g.expires_at)) : '—'), sortValue: (g) => g.expires_at || '' },
    { key: 'last_visit_at', label: 'Last visit', render: (g) => (g.last_visit_at ? dates.when(g.last_visit_at) : '—'), sortValue: (g) => g.last_visit_at || '' },
    {
      key: 'actions',
      label: 'Actions',
      sortValue: () => '',
      render: (g) => (state.can_manage && !g.is_practice_client ? (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()} role="presentation">
          <button type="button" className={smallBtn} disabled={busy} onClick={() => { setRenewing(g); setRenewDate(defaultEnd) }}>Renew</button>
          {g.status === 'active' && <button type="button" className={smallBtn} disabled={busy} onClick={() => revoke(g)}>Revoke</button>}
        </div>
      ) : null),
    },
  ]

  const helpKeys = ['guest_email', 'guest_name', 'expires_at', 'source'].map((c) => `${schema}.client_portal_guests.${c}`)

  return (
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <BackButton label={`Back to ${portal.portal_name}`} />
        <PageTitle
          title={`Guests — ${portal.portal_name}`}
          subtitle={sim
            ? 'Practice guests. The Simulator never sends emails; use View as client to see the portal.'
            : `${activeCount} of ${limits.max_guests} active guests. Guests sign in with their personal link and a code sent to their email.`}
        />
        <ErrorLine message={error} />

        {state.can_manage && (
          <FieldHelpScope helpKeys={helpKeys} formKey="portal-guest-invite">
            <section className={`${panel} p-4 space-y-3`} aria-label="Invite a guest">
              <h2 className="text-sm font-semibold">Invite a guest</h2>
              {full && <p className="text-sm text-amber-800 dark:text-amber-200">This portal already has {limits.max_guests} active guests, the most allowed. Revoke a guest first.</p>}
              <fieldset disabled={busy || full} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <FieldLabelWithHelp helpKey={`${schema}.client_portal_guests.source`} htmlFor="pe-guest-source" className="block text-sm font-medium mb-1" listOptions={false}>Pick a stakeholder or client contact</FieldLabelWithHelp>
                  {candidateOptions.length
                    ? <SelectField id="pe-guest-source" options={[{ value: '', label: 'Type an email instead' }, ...candidateOptions]} value={form.source} onChange={pick} forceSearchable placeholder="Type an email instead" />
                    : <p className={`text-sm ${muted}`}>No stakeholders or client contacts with an email on this project. Type an email below.</p>}
                </div>
                <div>
                  <FieldLabelWithHelp helpKey={`${schema}.client_portal_guests.guest_email`} htmlFor="pe-guest-email" className="block text-sm font-medium mb-1" required>Email</FieldLabelWithHelp>
                  <input id="pe-guest-email" type="email" required className={inputClass} value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value, source: f.source && e.target.value === chosen?.email ? f.source : '' }))} />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey={`${schema}.client_portal_guests.guest_name`} htmlFor="pe-guest-name" className="block text-sm font-medium mb-1">Name</FieldLabelWithHelp>
                  <input id="pe-guest-name" className={inputClass} maxLength={255} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey={`${schema}.client_portal_guests.expires_at`} htmlFor="pe-guest-end" className="block text-sm font-medium mb-1">Access ends after</FieldLabelWithHelp>
                  <RegionalDateInput id="pe-guest-end" value={form.expiresOn || defaultEnd} min={tomorrow} max={maxEnd} onChange={(v) => setForm((f) => ({ ...f, expiresOn: v }))} />
                </div>
              </fieldset>
              {typedIsStaff && <p className="text-sm text-amber-800 dark:text-amber-200">This person is a member of your own organisation. Guests are meant for people outside it.</p>}
              <button type="button" className={primaryBtn} disabled={busy || full || !form.email.trim()} onClick={invite}>
                <UserPlus className="h-4 w-4" aria-hidden="true" /> {sim ? 'Add practice guest' : 'Send invitation'}
              </button>
            </section>
          </FieldHelpScope>
        )}

        {renewing && (
          <section className={`${panel} p-4 space-y-3`} aria-label="Renew access">
            <h2 className="text-sm font-semibold">Renew access for {renewing.name || renewing.email}</h2>
            <div className="max-w-xs">
              <label htmlFor="pe-renew-end" data-help="exempt" className="block text-sm font-medium mb-1">Access ends after</label>
              <RegionalDateInput id="pe-renew-end" value={renewDate} min={tomorrow} max={maxEnd} onChange={setRenewDate} />
            </div>
            {!sim && <p className={`text-xs ${muted}`}>A new personal link is emailed. The old link stops working.</p>}
            <div className="flex gap-2">
              <button type="button" className={primaryBtn} disabled={busy} onClick={renew}>Renew</button>
              <button type="button" className={smallBtn} disabled={busy} onClick={() => setRenewing(null)}>Cancel</button>
            </div>
          </section>
        )}

        <SimpleRecordList
          pageId={`${app}-portal-guests`}
          columns={columns}
          rows={state.guests}
          emptyText="No guests invited yet."
          searchPlaceholder="Search guests…"
          exportBaseName={`Guests ${portal.portal_name}`}
        />
      </div>
      {dialog}
      {modal}
    </div>
  )
}
