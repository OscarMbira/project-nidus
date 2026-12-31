/**
 * v1369 — Offline & sync (F2, F6, F7, F9).
 *   - Which projects this device keeps for working without a signal (up to the organisation's limit).
 *   - Every queued change: waiting, sent or needing attention (a clash or an error), with Retry, Resolve, Discard.
 *   - Sync now, storage used against the cap, "photos on Wi-Fi only", and in the Simulator "Practise offline".
 * Platform /platform/offline-sync · Simulator /simulator/offline-sync · Planner /app/offline-sync.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CloudUpload, FlaskConical, HardDrive, RefreshCw, Trash2, WifiOff } from 'lucide-react'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { useFieldCapture } from '@nidus/shared/fieldCapture/FieldCaptureContext.jsx'
import { getProjectChoices, practiceClash } from '@nidus/shared/fieldCapture/fieldCaptureService.js'
import { KIND_LABELS, STATE_LABELS } from '@nidus/shared/fieldCapture/outbox.js'
import { budgetPercent, formatBytes } from '@nidus/shared/fieldCapture/storageBudget.js'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import SimpleRecordList from '../SimpleRecordList'
import DashboardStatCard from '../DashboardStatCard'
import SelectField from '../SelectField'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import { ModuleOff, OfflineBanner, StateBadge, formatWhen, muted, offlineBase, panel, primaryBtn, secondaryBtn, smallBtn } from './common.jsx'

const HELP_KEYS = ['public.field_capture_offline_projects.project_id', 'public.field_capture_meta.wifi_only', 'public.field_capture_meta.practise_offline']
const TABS = ['waiting', 'attention', 'sent', 'all']
const TAB_LABELS = { waiting: 'Waiting to sync', attention: 'Needs attention', sent: 'Sent', all: 'All' }

/**
 * Loads the other offline pages while there is a signal, so they open later without one even when the service
 * worker has not cached them yet (a module already loaded is never fetched again).
 */
function warmOfflinePages() {
  Promise.all([
    import('./OfflineProjectPage.jsx'),
    import('./OfflineRecordPage.jsx'),
    import('./OfflineTaskPage.jsx'),
    import('./ClashPage.jsx'),
  ]).catch(() => {})
}

export default function OfflineSyncPage() {
  const { db, app } = useAppConfig()
  const fc = useFieldCapture()
  const navigate = useNavigate()
  const base = offlineBase(app)

  useEffect(() => { if (navigator.onLine !== false) warmOfflinePages() }, [])
  const { confirm, dialog } = useConfirmDialog()
  const { showSuccess, modal } = useSuccessModal()
  const [tab, setTab] = useState('waiting')
  const [choices, setChoices] = useState([])
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!fc.moduleOn || fc.offlineMode || !db) return undefined
    let cancelled = false
    getProjectChoices(db).then((c) => { if (!cancelled) setChoices(c) }).catch(() => {})
    return () => { cancelled = true }
  }, [db, fc.moduleOn, fc.offlineMode])

  const offlineIds = useMemo(() => new Set(fc.offlineProjects.map((p) => String(p.id))), [fc.offlineProjects])
  const addable = choices.filter((c) => !offlineIds.has(String(c.id))).map((c) => ({ value: c.id, label: c.code ? `${c.name} (${c.code})` : c.name }))
  const max = fc.settings?.max_offline_projects || 5
  const projectName = (id) => fc.offlineProjects.find((p) => String(p.id) === String(id))?.name
    || fc.packs.find((p) => String(p.project?.id) === String(id))?.project?.name || '—'

  const run = async (fn) => {
    setBusy(true)
    setError('')
    try { return await fn() } catch (e) { setError(e.message); return null } finally { setBusy(false) }
  }

  const addProject = () => pick && run(async () => {
    await fc.setProjectOffline(pick, true)
    const name = choices.find((c) => c.id === pick)?.name || 'Project'
    setPick('')
    showSuccess({ recordId: name, operation: 'updated', message: 'This project is now available offline on this device.' })
  })

  const removeProject = async (p) => {
    const waiting = fc.items.filter((i) => String(i.project_id) === String(p.id) && i.state !== 'sent').length
    const ok = await confirm({
      title: 'Stop keeping this project offline?',
      message: waiting > 0
        ? `${waiting} change(s) for ${p.name} are still waiting. They stay queued and sync as normal; only the project's offline copy is removed.`
        : `The offline copy of ${p.name} is removed from this device.`,
      confirmLabel: 'Remove',
    })
    if (ok) run(() => fc.setProjectOffline(p.id, false))
  }

  const discard = async (item) => {
    const ok = await confirm({
      title: 'Discard this change?',
      message: 'It is removed from this device and is never sent. This cannot be undone.',
      confirmLabel: 'Discard',
      danger: true,
    })
    if (ok) await fc.discardItem(item.client_id)
  }

  const clearAll = async () => {
    const unsynced = fc.summary.unsynced
    const ok = await confirm({
      title: 'Clear all offline data on this device?',
      message: unsynced > 0
        ? `${unsynced} change(s) have not synced and will be lost. Sync first if you want to keep them.`
        : 'Offline projects are downloaded again on the next sync.',
      confirmLabel: 'Clear',
      danger: unsynced > 0,
    })
    if (ok) await fc.wipeAll()
  }

  const tryClash = () => run(async () => {
    const edit = fc.items.find((i) => i.kind === 'register_edit' && i.state === 'waiting')
    if (!edit) throw new Error('Change a practice record first (while practising offline), then try a clash.')
    const field = Object.keys(edit.values || {}).find((k) => k !== 'field_values')
      || `field_values.${Object.keys(edit.values?.field_values || {})[0]}`
    const res = await practiceClash(db, edit.record_id, field)
    showSuccess({ recordId: edit.display_id || edit.label || 'Practice record', operation: 'updated', message: `A scenario event changed ${res?.field || 'a field'} of this record. Sync to see the clash.` })
  })

  const rows = useMemo(() => fc.items
    .filter((i) => (tab === 'all' ? true : tab === 'waiting' ? i.state === 'waiting' || i.state === 'sending' : i.state === tab))
    .map((i) => ({ ...i, project_name: projectName(i.project_id) })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [fc.items, tab, fc.offlineProjects, fc.packs])

  const columns = useMemo(() => [
    { key: 'label', label: 'Item', primary: true, render: (r) => (
      <span>{r.label || KIND_LABELS[r.kind]}{r.display_id ? <span className="ml-1 font-mono text-blue-600 dark:text-blue-400">{r.display_id}</span> : null}</span>
    ) },
    { key: 'kind', label: 'Type', sortValue: (r) => KIND_LABELS[r.kind], render: (r) => KIND_LABELS[r.kind] || r.kind },
    { key: 'project_name', label: app === 'simulator' ? 'Practice project' : 'Project' },
    { key: 'state', label: 'Status', sortValue: (r) => STATE_LABELS[r.state], render: (r) => (
      <span className="space-y-1">
        <StateBadge state={r.state} />
        {r.message && <span className={`block text-xs ${muted}`}>{r.message}</span>}
      </span>
    ) },
    { key: 'created_at', label: 'Saved on device', sortValue: (r) => r.created_at, render: (r) => formatWhen(r.created_at) },
    { key: 'actions', label: 'Actions', sortValue: () => '', render: (r) => (
      <span className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
        {r.reason === 'clash' && <Link className={smallBtn} to={`${base}/clash/${r.client_id}`}>Resolve</Link>}
        {r.state === 'attention' && r.reason !== 'clash' && <button type="button" className={smallBtn} onClick={() => fc.retryItem(r.client_id)}>Retry</button>}
        {r.state !== 'sent' && (
          <button type="button" className={`${smallBtn} text-red-700 dark:text-red-300`} onClick={() => discard(r)} aria-label="Discard this change">
            <Trash2 className="h-3 w-3" aria-hidden="true" /> Discard
          </button>
        )}
      </span>
    ) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [app, base, fc.retryItem])

  const counts = { waiting: fc.summary.waiting, attention: fc.summary.attention, sent: fc.summary.sent, all: fc.items.length }
  const pct = budgetPercent(fc.usage.total, fc.settings?.storage_cap_mb)

  return (
    <FieldHelpScope helpKeys={HELP_KEYS} formKey="offline-sync">
    <div className="text-gray-900 dark:text-gray-100 px-4 py-6">
      <div className="max-w-7xl mx-auto space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Offline &amp; sync</h1>
            <p className={`text-sm ${muted}`}>
              Keep projects on this device to work without a signal. Changes wait here and sync when the signal returns.
            </p>
          </div>
          {fc.moduleOn && (
            <div className="flex items-center gap-2">
              <span className={`text-xs ${muted}`}>{fc.lastSync ? `Last sync ${formatWhen(fc.lastSync)}` : ''}</span>
              <button type="button" className={primaryBtn} onClick={() => fc.syncNow()} disabled={fc.offlineMode || fc.syncing} data-testid="fc-sync-now">
                <RefreshCw className={`h-4 w-4 ${fc.syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                {fc.syncing ? 'Syncing…' : 'Sync now'}
              </button>
            </div>
          )}
        </div>

        {!fc.moduleOn && !fc.offlineMode && <ModuleOff />}
        {!fc.moduleOn && fc.offlineMode && (
          <p className={`${panel} p-4 text-sm`}>Open this page once with a connection to set up offline work on this device.</p>
        )}

        {fc.moduleOn && (
          <>
            {fc.offlineMode && <OfflineBanner practise={fc.practiseOffline && fc.online} />}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            {fc.lastResult?.photosHeld && (
              <p role="status" className="text-sm text-amber-800 dark:text-amber-200">Photos are waiting for Wi-Fi (Photos on Wi-Fi only is on).</p>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {TABS.map((t) => (
                <DashboardStatCard
                  key={t}
                  label={TAB_LABELS[t]}
                  value={counts[t]}
                  icon={t === 'attention' ? WifiOff : CloudUpload}
                  onClick={() => setTab(t)}
                  borderClassName={tab === t ? 'border-blue-500 dark:border-blue-400' : undefined}
                />
              ))}
            </div>

            <section className={`${panel} p-4 space-y-3`} aria-label="Offline projects">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Projects on this device</h2>
                <span className={`text-xs ${muted}`}>{fc.offlineProjects.length} of {max}</span>
              </div>
              {fc.offlineProjects.length === 0 && (
                <p className={`text-sm ${muted}`}>No projects yet. Add the projects you will work on without a signal, while you still have one.</p>
              )}
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {fc.offlineProjects.map((p) => {
                  const pack = fc.getPack(p.id)
                  return (
                    <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
                      <div className="flex-1 min-w-0">
                        <Link to={`${base}/project/${p.code || p.id}`} className="font-medium text-blue-700 dark:text-blue-300 hover:underline" data-testid="fc-open-project">
                          {p.name}
                        </Link>
                        {p.code && <span className="ml-2 font-mono text-xs text-blue-600 dark:text-blue-400">{p.code}</span>}
                        <p className={`text-xs ${muted}`}>
                          {pack
                            ? `${(pack.registers || []).length} offline register(s) · ${(pack.records || []).length} record(s) · ${(pack.tasks || []).length} task(s) · updated ${formatWhen(pack.refreshed_at || pack.generated_at)}`
                            : 'Not downloaded yet — sync with a connection.'}
                        </p>
                      </div>
                      <button type="button" className={smallBtn} disabled={fc.offlineMode || busy} onClick={() => removeProject(p)}>Remove</button>
                    </li>
                  )
                })}
              </ul>
              {!fc.offlineMode && fc.offlineProjects.length < max && (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-[16rem] flex-1">
                    <FieldLabelWithHelp helpKey="public.field_capture_offline_projects.project_id" htmlFor="fc-add-project" listOptions={false} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Add a project</FieldLabelWithHelp>
                    <SelectField id="fc-add-project" options={addable} value={pick} onChange={setPick} placeholder="Choose a project…" searchPlaceholder="Search projects…" forceSearchable />
                  </div>
                  <button type="button" className={primaryBtn} disabled={!pick || busy} onClick={addProject} data-testid="fc-add-project">Make available offline</button>
                </div>
              )}
            </section>

            <section className={`${panel} p-4 space-y-3`} aria-label="Storage and settings">
              <h2 className="text-base font-semibold flex items-center gap-2"><HardDrive className="h-4 w-4" aria-hidden="true" /> This device</h2>
              <div>
                <div className="flex justify-between text-xs">
                  <span>{formatBytes(fc.usage.total)} of {fc.settings?.storage_cap_mb || 500} MB used</span>
                  <span>{pct}%</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-gray-200 dark:bg-gray-700" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Offline storage used">
                  <div className={`h-2 rounded-full ${fc.level === 'full' ? 'bg-red-600' : fc.level === 'warn' ? 'bg-amber-500' : 'bg-blue-600'}`} style={{ width: `${pct}%` }} />
                </div>
                {fc.level === 'warn' && <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">Offline storage is over 80% full. Sync soon.</p>}
                {fc.level === 'full' && <p className="mt-1 text-xs text-red-700 dark:text-red-300">Offline storage is full. New photos are paused until this device syncs.</p>}
                <p className={`mt-1 text-xs ${muted}`}>
                  {fc.persisted === true ? 'The browser keeps this data even when the device is short of space.'
                    : fc.persisted === false ? 'The browser may clear this data if the device runs short of space. Sync often.'
                      : ''}
                  {' '}On iPhone and iPad, sync runs while the app is open.
                </p>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <input id="fc-wifi-only" type="checkbox" checked={fc.wifiOnly} onChange={(e) => fc.setWifiOnly(e.target.checked)} />
                <FieldLabelWithHelp helpKey="public.field_capture_meta.wifi_only" htmlFor="fc-wifi-only" control="checkbox">Photos on Wi-Fi only</FieldLabelWithHelp>
              </div>
              {fc.canPractise && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg bg-gray-50 dark:bg-gray-800 p-3">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <input id="fc-practise-offline" type="checkbox" checked={fc.practiseOffline} onChange={(e) => {
                      fc.setPractiseOffline(e.target.checked)
                      if (!e.target.checked) setTimeout(() => fc.syncNow(), 0)
                    }} data-testid="fc-practise-offline" />
                    <FlaskConical className="h-4 w-4" aria-hidden="true" />
                    <FieldLabelWithHelp helpKey="public.field_capture_meta.practise_offline" htmlFor="fc-practise-offline" control="checkbox">Practise offline</FieldLabelWithHelp>
                  </div>
                  <span className={`text-xs ${muted}`}>Behave as if there were no signal. Turn it off to sync.</span>
                  <button type="button" className={smallBtn} onClick={tryClash} disabled={busy || fc.offlineMode && !fc.online}>Try a clash</button>
                </div>
              )}
              <button type="button" className={`${secondaryBtn} text-red-700 dark:text-red-300`} onClick={clearAll}>
                <Trash2 className="h-4 w-4" aria-hidden="true" /> Clear offline data
              </button>
            </section>

            <section className="space-y-2" aria-label="Changes on this device">
              <h2 className="text-base font-semibold">{TAB_LABELS[tab]}</h2>
              <SimpleRecordList
                pageId={`offline-sync-${app}`}
                columns={columns}
                rows={rows}
                emptyText={tab === 'waiting' ? 'Nothing is waiting to sync.' : 'Nothing to show.'}
                searchPlaceholder="Search changes…"
                exportBaseName="Offline changes"
                rowKey={(r) => r.client_id}
                onRowClick={(r) => (r.reason === 'clash' ? navigate(`${base}/clash/${r.client_id}`) : undefined)}
              />
            </section>
          </>
        )}
        {dialog}
        {modal}
      </div>
    </div>
    </FieldHelpScope>
  )
}
