/**
 * v1375 — organisation tracker connections (T6, T7): Integrations & Security › Tracker sync (Platform) and
 * Settings › Tracker sync (Planner). Account owner / PMO admin only (the server checks, ts_gate).
 * Jira Cloud: add, then sign in with Atlassian. Azure DevOps: add with the organisation address, then paste a
 * service account's personal access token and its expiry date. Each card: status, site, projects and tasks linked,
 * last check; Refresh projects, Sync now, Pause / Resume, Rename, Remove.
 */
import { useState } from 'react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import * as api from '@nidus/shared/trackerSync/trackerSyncService.js'
import SelectField from '../SelectField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import RegionalDateInput from '../RegionalDateInput.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import {
  ConnectionChip, ErrorLine, ModuleOff, NotAllowed, inputClass, muted, panel, primaryBtn, smallBtn, useTrackerLoad, useWhen,
} from './common.jsx'

const HELP = ['name', 'provider', 'site_url', 'pat_token', 'pat_expires_on'].map((c) => `public.tracker_connections.${c}`)
const EMPTY = { name: '', provider: 'jira_cloud', siteUrl: '' }
const todayIso = () => new Date().toISOString().slice(0, 10)

function TokenForm({ connection, onDone, onCancel }) {
  const { db } = useAppConfig()
  const [form, setForm] = useState({ token: '', expiresOn: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useUnsavedChangesGuard(!!(form.token || form.expiresOn))
  async function save() {
    setBusy(true); setError('')
    try {
      const res = await api.savePat(db, connection.id, form.token.trim(), form.expiresOn)
      setForm({ token: '', expiresOn: '' })
      onDone(res)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const id = `ts-pat-${connection.id}`
  return (
    <div className="space-y-2 rounded-md border border-gray-200 dark:border-gray-700 p-3">
      <div>
        <FieldLabelWithHelp helpKey="public.tracker_connections.pat_token" htmlFor={id} className="block text-sm font-medium mb-1" required>Personal access token</FieldLabelWithHelp>
        <input id={id} type="password" autoComplete="off" className={inputClass} value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} />
      </div>
      <div>
        <FieldLabelWithHelp helpKey="public.tracker_connections.pat_expires_on" htmlFor={`${id}-exp`} className="block text-sm font-medium mb-1" required>Token expires on</FieldLabelWithHelp>
        <RegionalDateInput id={`${id}-exp`} value={form.expiresOn} min={todayIso()} onChange={(v) => setForm({ ...form, expiresOn: v })} className={inputClass} required />
      </div>
      <ErrorLine message={error} />
      <div className="flex gap-2">
        <button type="button" className={primaryBtn} disabled={busy || !form.token.trim() || !form.expiresOn} onClick={save}>{busy ? 'Checking…' : 'Save token'}</button>
        <button type="button" className={smallBtn} onClick={() => { setForm({ token: '', expiresOn: '' }); onCancel() }}>Cancel</button>
      </div>
    </div>
  )
}

export default function ConnectionsPanel() {
  const { db, app } = useAppConfig()
  const { data, error, reason, loading, reload } = useTrackerLoad((d) => api.getConnections(d), [])
  const [form, setForm] = useState(EMPTY)
  const [editing, setEditing] = useState(null)
  const [tokenFor, setTokenFor] = useState(null)
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const { date, when } = useWhen()
  const dirty = !!(form.name || form.siteUrl) || !!editing
  useUnsavedChangesGuard(dirty)

  if (reason === 'module_off') return <ModuleOff />
  if (reason === 'not_allowed') return <NotAllowed />
  const connections = data?.connections || []

  async function act(id, fn) {
    setBusy(id); setActionError('')
    try { await fn() } catch (e) { setActionError(e.message) } finally { setBusy('') }
  }
  const signIn = (c) => act(c.id, async () => {
    const start = await api.startJiraSignIn(db, c.id, app === 'planner' ? 'planner' : 'platform')
    window.location.assign(start.url)
  })
  const add = () => act('new', async () => {
    const res = await api.createConnection(db, { name: form.name.trim(), provider: form.provider, siteUrl: form.siteUrl.trim() })
    const provider = form.provider
    setForm(EMPTY)
    reload()
    if (provider === 'jira_cloud') {
      const start = await api.startJiraSignIn(db, res.id, app === 'planner' ? 'planner' : 'platform')
      window.location.assign(start.url)
      return
    }
    setTokenFor(res.id)
    showSuccess({ recordId: res.reference, operation: 'created', message: 'The connection has been added. Enter the service account\'s personal access token to connect it.' })
  })
  const rename = (c) => act(c.id, async () => {
    await api.renameConnection(db, c.id, editing.name.trim())
    setEditing(null); reload()
    showSuccess({ recordId: c.reference, operation: 'updated', message: 'The connection has been renamed.' })
  })
  const pause = (c, paused) => act(c.id, async () => {
    const res = await api.setPaused(db, c.id, paused)
    reload()
    showSuccess({ recordId: c.reference, operation: 'updated', message: paused ? 'Syncing is paused. Changes wait until you resume.' : `Syncing has resumed${res.requeued ? `; ${res.requeued} waiting change${res.requeued === 1 ? ' is' : 's are'} being sent` : ''}.` })
  })
  const sync = (c) => act(c.id, async () => {
    await api.syncNow(db, c.id)
    showSuccess({ recordId: c.reference, operation: 'updated', message: 'Updates from the tracker will be read in the next minute.' })
  })
  const targets = (c) => act(c.id, async () => {
    const res = await api.refreshTargets(db, c.id)
    reload()
    showSuccess({ recordId: c.reference, operation: 'updated', message: `${res.saved} projects, item types and statuses read from the tracker.` })
  })
  const remove = async (c) => {
    const ok = await confirm({
      title: `Remove ${c.name}?`,
      message: `${c.projects} project${c.projects === 1 ? '' : 's'} will be unlinked. Tasks keep their last synced values and nothing is deleted in the tracker.`,
      confirmLabel: 'Remove', danger: true,
    })
    if (!ok) return
    act(c.id, async () => {
      const res = await api.removeConnection(db, c.id)
      reload()
      showSuccess({ recordId: c.reference, operation: 'deleted', message: `The connection has been removed; ${res.projects_unlinked} project${res.projects_unlinked === 1 ? ' was' : 's were'} unlinked.` })
    })
  }

  return (
    <FieldHelpScope helpKeys={HELP} formKey="tracker-connection">
      <div className="space-y-4">
        <p className={`text-sm ${muted}`}>
          Connect your organisation's Jira Cloud site or Azure DevOps organisation once. Project managers then link each
          project to a tracker project on the project's Tracker sync page. Nidus sends task names and planned dates;
          status, progress, actual dates and assignee come back from the tracker.
        </p>
        <div className={`${panel} p-4 space-y-3 max-w-3xl`}>
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Add a connection</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <FieldLabelWithHelp helpKey="public.tracker_connections.name" htmlFor="ts-c-name" className="block text-sm font-medium mb-1" required>Name</FieldLabelWithHelp>
              <input id="ts-c-name" className={inputClass} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <FieldLabelWithHelp helpKey="public.tracker_connections.provider" htmlFor="ts-c-provider" className="block text-sm font-medium mb-1" required>Tracker</FieldLabelWithHelp>
              <SelectField id="ts-c-provider" forceNative options={[{ value: 'jira_cloud', label: 'Jira Cloud' }, { value: 'azure_devops', label: 'Azure DevOps' }]} value={form.provider} onChange={(v) => setForm({ ...form, provider: v })} />
            </div>
            {form.provider === 'azure_devops' && (
              <div className="sm:col-span-2">
                <FieldLabelWithHelp helpKey="public.tracker_connections.site_url" htmlFor="ts-c-url" className="block text-sm font-medium mb-1" required>Azure DevOps address</FieldLabelWithHelp>
                <input id="ts-c-url" className={inputClass} maxLength={300} placeholder="https://dev.azure.com/example-org" value={form.siteUrl} onChange={(e) => setForm({ ...form, siteUrl: e.target.value })} />
              </div>
            )}
          </div>
          <p className={`text-sm ${muted}`}>
            {form.provider === 'jira_cloud'
              ? 'After adding, you sign in with Atlassian and come back here.'
              : 'After adding, paste the personal access token of a service account (Work Items read & write, Service Hooks read & write).'}
          </p>
          <button type="button" className={primaryBtn} disabled={busy === 'new' || !form.name.trim() || (form.provider === 'azure_devops' && !form.siteUrl.trim())} onClick={add}>Add connection</button>
        </div>
        <ErrorLine message={error || actionError} />
        {loading && !data ? <p className={`text-sm ${muted}`}>Loading…</p> : connections.length === 0 && <p className={`text-sm ${muted}`}>No connections yet.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {connections.map((c) => (
            <div key={c.id} className={`${panel} p-4 space-y-2`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  {editing?.id === c.id ? (
                    <div className="flex gap-2">
                      <input aria-label="Connection name" data-help="exempt" className={inputClass} maxLength={120} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                      <button type="button" className={smallBtn} disabled={!editing.name.trim()} onClick={() => rename(c)}>Save</button>
                      <button type="button" className={smallBtn} onClick={() => setEditing(null)}>Cancel</button>
                    </div>
                  ) : (
                    <p className="font-medium text-gray-900 dark:text-white break-words">{c.name}</p>
                  )}
                  <p className={`text-xs ${muted}`}>
                    <span className="font-mono">{c.reference}</span> · {api.providerLabel(c.provider)}{c.site_name ? ` · ${c.site_name}` : c.site_url ? ` · ${c.site_url}` : ''}
                  </p>
                </div>
                <ConnectionChip status={c.status} />
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-gray-700 dark:text-gray-300">
                <dt className={muted}>Projects linked</dt><dd>{c.projects}</dd>
                <dt className={muted}>Tasks linked</dt><dd>{c.linked_tasks}</dd>
                <dt className={muted}>Last check</dt><dd>{when(c.last_check_at)}</dd>
                <dt className={muted}>Last worked</dt><dd>{when(c.last_success_at)}</dd>
                {c.provider === 'azure_devops' && <><dt className={muted}>Token expires</dt><dd>{date(c.pat_expires_on)}</dd></>}
              </dl>
              {c.last_error && <p className="text-xs text-red-700 dark:text-red-300">{c.last_error}</p>}
              {tokenFor === c.id && (
                <TokenForm
                  connection={c}
                  onCancel={() => setTokenFor(null)}
                  onDone={(res) => {
                    setTokenFor(null); reload()
                    showSuccess({ recordId: c.reference, operation: 'updated', message: `Connected. ${res.targets || 0} projects, item types and statuses read${res.requeued ? `; ${res.requeued} waiting change${res.requeued === 1 ? ' is' : 's are'} being sent` : ''}.` })
                  }}
                />
              )}
              <div className="flex flex-wrap gap-2">
                {c.provider === 'jira_cloud' && c.status !== 'connected' && c.status !== 'paused' && (
                  <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => signIn(c)}>{c.status === 'pending' ? 'Sign in' : 'Reconnect'}</button>
                )}
                {c.provider === 'azure_devops' && tokenFor !== c.id && (
                  <button type="button" className={smallBtn} onClick={() => setTokenFor(c.id)}>{c.status === 'pending' ? 'Enter token' : 'Enter a new token'}</button>
                )}
                {['connected', 'paused'].includes(c.status) && <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => targets(c)}>Refresh projects</button>}
                {c.status === 'connected' && <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => sync(c)}>Sync now</button>}
                {c.status === 'connected' && <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => pause(c, true)}>Pause</button>}
                {c.status === 'paused' && <button type="button" className={smallBtn} disabled={busy === c.id} onClick={() => pause(c, false)}>Resume</button>}
                <button type="button" className={smallBtn} onClick={() => setEditing({ id: c.id, name: c.name })}>Rename</button>
                <button type="button" className={`${smallBtn} text-red-700 dark:text-red-300`} disabled={busy === c.id} onClick={() => remove(c)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        {dialog}
        {modal}
      </div>
    </FieldHelpScope>
  )
}
