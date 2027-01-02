/**
 * v1375 — a project's Tracker sync page (T2–T6, T9, T10).
 *   Platform  /pm/tracker-sync?projectId=<code>&tab=link|send|log|audit
 *   Simulator /simulator/practice-tracker-sync?projectId=<code>&tab=link|send|board|log|audit
 *   Planner   /app/schedule/tracker-sync?projectId=<code>&tab=…
 * Link: one tracker project per Nidus project, the item type (and Azure DevOps area path), the 50 % step and the
 * status map. Send tasks: choose leaf tasks to create in the tracker. Sync log: what went each way. The Simulator
 * adds a practice board the learner moves cards on. The project manager (PMO admin; Planner: anyone on the plan;
 * Simulator: the learner) changes things; others see them read-only. The server checks every call.
 */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppConfig } from '@nidus/shared/context/AppConfigContext.jsx'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useSuccessModal } from '@nidus/shared/hooks/useSuccessModal'
import { useModuleAccess } from '@nidus/shared/hooks/useModuleAccess.js'
import { useUnsavedChangesGuard } from '@nidus/shared/context/UnsavedChangesContext'
import * as api from '@nidus/shared/trackerSync/trackerSyncService.js'
import SimpleRecordList from '../SimpleRecordList'
import SelectField from '../SelectField.jsx'
import FieldLabelWithHelp from '../FieldLabelWithHelp.jsx'
import AuditDetailsPanel from '../AuditDetailsPanel.jsx'
import AuditCard from '../AuditCard.jsx'
import AuditField from '../AuditField.jsx'
import { useConfirmDialog } from '../ConfirmDialog.jsx'
import ProjectPicker, { useMyProjects } from '../mobileApprovals/ProjectPicker.jsx'
import PracticeBoardTab from './PracticeBoardTab.jsx'
import {
  Chip, ConnectionChip, ErrorLine, LinkChip, ModuleOff, PageTitle, TabBar, inputClass, muted, panel, primaryBtn,
  secondaryBtn, smallBtn, useHelpSchema, useTrackerLoad, useWhen,
} from './common.jsx'

// ── Link ─────────────────────────────────────────────────────────────────────
function LinkTab({ projectId, overview, reloadOverview }) {
  const { db, app } = useAppConfig()
  const schema = useHelpSchema()
  const link = overview.link
  const canEdit = overview.can_edit
  const connections = (overview.connections || []).filter((c) => ['connected', 'paused'].includes(c.status))
  const startForm = () => ({
    connectionId: link?.connection_id || connections[0]?.id || '',
    targetProjectId: link?.target_project_id || '',
    itemType: link?.item_type || 'Task',
    areaPath: link?.area_path || '',
    halfStepOn: link?.half_step_on ?? true,
  })
  const [form, setForm] = useState(startForm)
  const [formFrom, setFormFrom] = useState(overview)
  if (formFrom !== overview) { setFormFrom(overview); setForm(startForm()) }
  const targets = useTrackerLoad((d) => (form.connectionId ? api.getTargets(d, projectId, form.connectionId) : Promise.resolve(null)), [projectId, form.connectionId], canEdit)
  const statusRows = overview.status_map || []
  const [map, setMap] = useState(statusRows)
  const [mapFrom, setMapFrom] = useState(statusRows)
  if (mapFrom !== statusRows) { setMapFrom(statusRows); setMap(statusRows) }
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const { when } = useWhen()

  const conn = (overview.connections || []).find((c) => c.id === form.connectionId)
  const list = targets.data?.targets || []
  const projectOptions = api.targetOptions(list, 'project')
  const typeOptions = api.targetOptions(list, 'item_type', form.targetProjectId || null)
  const areaOptions = api.targetOptions(list, 'area_path', form.targetProjectId || null)
  const formDirty = JSON.stringify(form) !== JSON.stringify(startForm())
  const mapChanges = api.statusMapChanges(statusRows, map)
  useUnsavedChangesGuard(canEdit && (formDirty || mapChanges.length > 0))

  async function act(key, fn) {
    setBusy(key); setActionError('')
    try { await fn() } catch (e) { setActionError(e.message) } finally { setBusy('') }
  }
  const save = () => act('link', async () => {
    await api.linkProject(db, projectId, form)
    reloadOverview()
    showSuccess({ recordId: overview.project_name, operation: link ? 'updated' : 'created', message: link ? 'The tracker link has been saved.' : 'The project is linked. Choose tasks to send on the Send tasks tab.' })
  })
  const refresh = () => act('targets', async () => {
    const res = await api.refreshTargets(db, form.connectionId, projectId)
    targets.reload()
    showSuccess({ recordId: conn?.reference || conn?.name, operation: 'updated', message: `${res.saved} projects, item types and statuses read from the tracker.` })
  })
  const unlink = async () => {
    const ok = await confirm({
      title: 'Unlink this project?',
      message: 'Every task is unlinked and keeps its last synced values. Nothing is deleted in the tracker. Status, progress and assignee become editable in Nidus again.',
      confirmLabel: 'Unlink', danger: true,
    })
    if (!ok) return
    act('unlink', async () => {
      const res = await api.unlinkProject(db, projectId)
      reloadOverview()
      showSuccess({ recordId: overview.project_name, operation: 'deleted', message: `The project is unlinked; ${res.unlinked} task${res.unlinked === 1 ? ' was' : 's were'} unlinked.` })
    })
  }
  const saveMap = () => act('map', async () => {
    const res = await api.saveStatusMap(db, projectId, mapChanges)
    reloadOverview()
    showSuccess({ recordId: overview.project_name, operation: 'updated', message: `${res.saved} status${res.saved === 1 ? '' : 'es'} mapped.` })
  })

  const statusOptions = (overview.statuses || []).map((s) => ({ value: s.id, label: s.name }))
  const key = (c) => `${schema}.tracker_project_links.${c}`
  return (
    <div className="space-y-4">
      {link && (
        <div className={`${panel} p-4 space-y-2 max-w-3xl`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">
              Linked to {link.target_project_key ? `${link.target_project_key} — ` : ''}{link.target_project_name}
            </h2>
            <ConnectionChip status={link.connection_status} />
          </div>
          <dl className="grid sm:grid-cols-2 gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-gray-300">
            <dt className={muted}>Connection</dt><dd>{link.connection_name} ({api.providerLabel(link.provider)})</dd>
            <dt className={muted}>Item type</dt><dd>{link.item_type}</dd>
            {link.area_path && <><dt className={muted}>Area path</dt><dd>{link.area_path}</dd></>}
            <dt className={muted}>Updates from the tracker</dt>
            <dd>{api.HOOK_STATE[link.hook_state] || link.hook_state}{link.provider !== 'practice' ? ` · backup check every ${link.check_minutes} minutes` : ''}</dd>
            <dt className={muted}>Last update taken</dt><dd>{when(link.last_applied_at)}</dd>
          </dl>
          {link.hook_note && <p className={`text-xs ${muted}`}>{link.hook_note}</p>}
          {canEdit && <button type="button" className={`${smallBtn} text-red-700 dark:text-red-300`} disabled={busy === 'unlink'} onClick={unlink}>Unlink project</button>}
        </div>
      )}

      {canEdit && (
        <FieldHelpScope helpKeys={['connection_id', 'target_project_id', 'item_type', 'area_path', 'half_step_on'].map(key)} formKey="tracker-link">
          <div className={`${panel} p-4 space-y-3 max-w-3xl`}>
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">{link ? 'Change the link' : 'Link this project'}</h2>
            {connections.length === 0 ? (
              <p className={`text-sm ${muted}`}>
                {app === 'simulator'
                  ? 'The practice tracker is being prepared. Reload the page in a moment.'
                  : 'No tracker is connected for your organisation yet. Ask your account owner or PMO admin to add one on Integrations & Security › Tracker sync.'}
              </p>
            ) : (
              <>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabelWithHelp helpKey={key('connection_id')} htmlFor="ts-l-conn" className="block text-sm font-medium mb-1" required listOptions={false}>Connection</FieldLabelWithHelp>
                    <SelectField id="ts-l-conn" forceNative options={connections.map((c) => ({ value: c.id, label: `${c.name} (${api.providerLabel(c.provider)})` }))} value={form.connectionId} onChange={(v) => setForm({ ...form, connectionId: v, targetProjectId: '', areaPath: '' })} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={key('target_project_id')} htmlFor="ts-l-target" className="block text-sm font-medium mb-1" required listOptions={false}>Tracker project</FieldLabelWithHelp>
                    <SelectField id="ts-l-target" forceSearchable options={projectOptions} value={form.targetProjectId} onChange={(v) => setForm({ ...form, targetProjectId: v, areaPath: '' })} placeholder={targets.loading ? 'Loading…' : 'Choose a project…'} />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey={key('item_type')} htmlFor="ts-l-type" className="block text-sm font-medium mb-1" required listOptions={false}>Item type</FieldLabelWithHelp>
                    {typeOptions.length > 0
                      ? <SelectField id="ts-l-type" options={typeOptions} value={form.itemType} onChange={(v) => setForm({ ...form, itemType: v })} />
                      : <input id="ts-l-type" className={inputClass} maxLength={120} value={form.itemType} onChange={(e) => setForm({ ...form, itemType: e.target.value })} />}
                  </div>
                  {conn?.provider === 'azure_devops' && (
                    <div>
                      <FieldLabelWithHelp helpKey={key('area_path')} htmlFor="ts-l-area" className="block text-sm font-medium mb-1" listOptions={false}>Area path</FieldLabelWithHelp>
                      {areaOptions.length > 0
                        ? <SelectField id="ts-l-area" forceSearchable options={[{ value: '', label: 'The project\'s default' }, ...areaOptions]} value={form.areaPath} onChange={(v) => setForm({ ...form, areaPath: v })} />
                        : <input id="ts-l-area" className={inputClass} maxLength={400} value={form.areaPath} onChange={(e) => setForm({ ...form, areaPath: e.target.value })} />}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <input id="ts-l-half" type="checkbox" checked={form.halfStepOn} onChange={(e) => setForm({ ...form, halfStepOn: e.target.checked })} />
                  <FieldLabelWithHelp helpKey={key('half_step_on')} htmlFor="ts-l-half">Show In progress as 50 % complete</FieldLabelWithHelp>
                </div>
                <ErrorLine message={targets.error || actionError} />
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={primaryBtn} disabled={busy === 'link' || !form.connectionId || !form.targetProjectId} onClick={save}>{link ? 'Save link' : 'Link project'}</button>
                  {conn && conn.provider !== 'practice' && <button type="button" className={secondaryBtn} disabled={busy === 'targets'} onClick={refresh}>Refresh projects</button>}
                </div>
              </>
            )}
          </div>
        </FieldHelpScope>
      )}

      {link && statusRows.length > 0 && (
        <FieldHelpScope helpKeys={[`${schema}.tracker_status_map.nidus_status_id`]} formKey="tracker-status-map">
          <div className={`${panel} p-4 space-y-3 max-w-3xl`}>
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">Status map</h2>
            <p className={`text-sm ${muted}`}>Which Nidus status each tracker status sets on a linked task.</p>
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {map.map((r, i) => {
                const id = `ts-map-${i}`
                return (
                  <div key={r.tracker_status_id} className="grid sm:grid-cols-3 gap-2 py-2 items-center">
                    <FieldLabelWithHelp helpKey={`${schema}.tracker_status_map.nidus_status_id`} htmlFor={id} className="text-sm text-gray-800 dark:text-gray-200">{r.tracker_status_name}</FieldLabelWithHelp>
                    <span className={`text-xs ${muted}`}>{api.GROUP_LABELS[r.status_group]}</span>
                    <SelectField id={id} forceNative options={statusOptions} value={r.nidus_status_id || ''} disabled={!canEdit}
                      onChange={(v) => setMap(map.map((x, j) => (j === i ? { ...x, nidus_status_id: v } : x)))} />
                  </div>
                )
              })}
            </div>
            {canEdit && <button type="button" className={primaryBtn} disabled={busy === 'map' || mapChanges.length === 0} onClick={saveMap}>Save status map</button>}
          </div>
        </FieldHelpScope>
      )}
      {dialog}
      {modal}
    </div>
  )
}

// ── Send tasks ───────────────────────────────────────────────────────────────
function SendTab({ projectId, overview, reloadOverview }) {
  const { db } = useAppConfig()
  const { data, error, loading, reload } = useTrackerLoad((d) => api.getSendCandidates(d, projectId), [projectId])
  const [chosen, setChosen] = useState(() => new Set())
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const { showSuccess, modal } = useSuccessModal()
  const { confirm, dialog } = useConfirmDialog()
  const { date } = useWhen()
  const canEdit = overview.can_edit && !!overview.link
  const { sendable } = useMemo(() => api.splitCandidates(data?.tasks), [data])
  const rows = data?.tasks || []

  const toggle = (id) => {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id); else next.add(id)
    setChosen(next)
  }
  async function act(key, fn) {
    setBusy(key); setActionError('')
    try { await fn() } catch (e) { setActionError(e.message) } finally { setBusy('') }
  }
  const send = () => act('send', async () => {
    const res = await api.sendTasks(db, projectId, [...chosen])
    setChosen(new Set()); reload(); reloadOverview()
    const skipped = res.skipped?.length ? ` ${res.skipped.length} could not be sent (milestones, tasks with sub-tasks or already linked).` : ''
    const waiting = res.connection_status && res.connection_status !== 'connected' ? ' The connection is not working just now; they are sent when it is.' : ''
    showSuccess({ recordId: overview.project_name, operation: 'created', message: `${res.sent} task${res.sent === 1 ? ' is' : 's are'} being sent to the tracker.${skipped}${waiting}` })
  })
  const again = (t) => act(t.id, async () => {
    await api.sendAgain(db, t.id)
    reload()
    showSuccess({ recordId: t.code || t.name, operation: 'updated', message: 'The task will be sent again shortly.' })
  })
  const unlink = async (t) => {
    const ok = await confirm({ title: `Unlink ${t.name}?`, message: 'The task keeps its last synced values and becomes fully editable in Nidus. The tracker item is not changed.', confirmLabel: 'Unlink', danger: true })
    if (!ok) return
    act(t.id, async () => {
      await api.unlinkTask(db, t.id)
      reload(); reloadOverview()
      showSuccess({ recordId: t.code || t.name, operation: 'deleted', message: 'The task is unlinked from the tracker.' })
    })
  }

  if (!overview.link) return <p className={`text-sm ${muted}`}>Link the project to a tracker first (Link tab).</p>
  return (
    <div className="space-y-4">
      <p className={`text-sm ${muted}`}>
        Only tasks without sub-tasks can be sent; milestones stay in Nidus. Sent tasks take status, % complete, actual
        dates and assignee from the tracker; their name and planned dates are sent again whenever they change here.
      </p>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={secondaryBtn} disabled={!sendable.length} onClick={() => setChosen(new Set(sendable.map((t) => t.id)))}>Choose all {sendable.length} not sent</button>
          {chosen.size > 0 && <button type="button" className={secondaryBtn} onClick={() => setChosen(new Set())}>Clear</button>}
          <button type="button" className={primaryBtn} disabled={busy === 'send' || chosen.size === 0} onClick={send}>Send {chosen.size || ''} task{chosen.size === 1 ? '' : 's'}</button>
        </div>
      )}
      <ErrorLine message={actionError} />
      <SimpleRecordList
        pageId="tracker-send"
        loading={loading}
        error={error}
        rows={rows}
        emptyText="This project has no tasks yet."
        searchPlaceholder="Search tasks"
        exportBaseName="tracker-tasks"
        columns={[
          ...(canEdit ? [{
            key: 'choose', label: 'Send',
            render: (t) => (!t.not_sendable && !t.link_state
              ? <input type="checkbox" aria-label={`Choose ${t.name}`} data-help="exempt" checked={chosen.has(t.id)} onChange={() => toggle(t.id)} />
              : ''),
            sortValue: (t) => (chosen.has(t.id) ? 0 : 1),
          }] : []),
          { key: 'code', label: 'Task ID', render: (t) => <span className="font-mono text-blue-600 dark:text-blue-400">{t.code || '—'}</span> },
          { key: 'name', label: 'Task', primary: true },
          { key: 'parent_name', label: 'Under' },
          { key: 'start', label: 'Start', render: (t) => date(t.start), sortValue: (t) => t.start },
          { key: 'finish', label: 'Finish', render: (t) => date(t.finish), sortValue: (t) => t.finish },
          {
            key: 'state', label: 'Tracker',
            render: (t) => (t.link_state ? <LinkChip link={t} /> : t.not_sendable ? <span className={`text-xs ${muted}`}>{api.NOT_SENDABLE[t.not_sendable]}</span> : <span className={`text-xs ${muted}`}>Not sent</span>),
            sortValue: (t) => (t.link_state ? api.linkLabel(t)?.label : api.NOT_SENDABLE[t.not_sendable] || 'Not sent'),
          },
          { key: 'item_key', label: 'Item', render: (t) => (t.item_key ? <span className="font-mono">{t.item_key}</span> : '—') },
          ...(canEdit ? [{
            key: 'actions', label: 'Actions',
            render: (t) => (t.link_state ? (
              <div className="flex flex-wrap gap-1">
                {t.send_state === 'failed' && <button type="button" className={smallBtn} disabled={busy === t.id} onClick={() => again(t)}>Send again</button>}
                <button type="button" className={smallBtn} disabled={busy === t.id} onClick={() => unlink(t)}>Unlink</button>
              </div>
            ) : ''),
          }] : []),
        ]}
      />
      {dialog}
      {modal}
    </div>
  )
}

// ── Sync log ─────────────────────────────────────────────────────────────────
function LogTab({ projectId }) {
  const { data, error, loading } = useTrackerLoad((d) => api.getLog(d, projectId), [projectId])
  const { when } = useWhen()
  return (
    <SimpleRecordList
      pageId="tracker-log"
      loading={loading}
      error={error}
      rows={data?.rows || []}
      emptyText="Nothing has been synced yet."
      searchPlaceholder="Search the log"
      exportBaseName="tracker-sync-log"
      columns={[
        { key: 'at', label: 'When', render: (r) => when(r.at), sortValue: (r) => r.at },
        { key: 'task_name', label: 'Task', primary: true, render: (r) => (r.task_code ? `${r.task_code} — ${r.task_name || ''}` : r.task_name || '—') },
        { key: 'item_key', label: 'Item', render: (r) => (r.item_key ? <span className="font-mono">{r.item_key}</span> : '—') },
        { key: 'direction', label: 'Direction', render: (r) => api.DIRECTION[r.direction] || r.direction, sortValue: (r) => api.DIRECTION[r.direction] },
        { key: 'result', label: 'Result', render: (r) => <Chip tone={r.result === 'ok' ? 'green' : 'red'}>{r.result === 'ok' ? 'Done' : 'Failed'}</Chip> },
        { key: 'message', label: 'What happened' },
        { key: 'changes', label: 'Changes', render: (r) => api.changesText(r.changes) || '—', sortValue: (r) => api.changesText(r.changes) },
      ]}
    />
  )
}

// ── Audit details (rule 63.1) ────────────────────────────────────────────────
function AuditTab({ overview }) {
  const { when } = useWhen()
  const link = overview.link
  if (!link) return <p className={`text-sm ${muted}`}>Audit details appear after this project is linked.</p>
  return (
    <AuditDetailsPanel description="Who linked this project to a tracker and when it last changed.">
      <AuditCard title="Identity">
        <AuditField label="Project" value={overview.project_name} />
        <AuditField label="Connection" value={link.connection_reference ? `${link.connection_reference} — ${link.connection_name}` : link.connection_name} />
        <AuditField label="Tracker project" value={link.target_project_key ? `${link.target_project_key} — ${link.target_project_name}` : link.target_project_name} />
      </AuditCard>
      <AuditCard title="Classification">
        <AuditField label="Tracker" value={api.providerLabel(link.provider)} />
        <AuditField label="Item type" value={link.item_type} />
        <AuditField label="Updates from the tracker" value={api.HOOK_STATE[link.hook_state] || link.hook_state} />
      </AuditCard>
      <AuditCard title="Record history">
        <AuditField label="Linked" value={when(link.linked_at)} />
        <AuditField label="Linked by" value={link.linked_by || '—'} />
        <AuditField label="Last changed" value={when(link.updated_at)} />
        <AuditField label="Last changed by" value={link.updated_by || '—'} />
      </AuditCard>
    </AuditDetailsPanel>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────
function ProjectBody({ project }) {
  const { app } = useAppConfig()
  const sim = app === 'simulator'
  const [params, setParams] = useSearchParams()
  const overview = useTrackerLoad((d) => api.getOverview(d, project.id), [project.id])
  const tabs = [
    { value: 'link', label: 'Link' },
    { value: 'send', label: 'Send tasks' },
    ...(sim ? [{ value: 'board', label: 'Practice board' }] : []),
    { value: 'log', label: 'Sync log' },
    { value: 'audit', label: 'Audit details' },
  ]
  const tab = tabs.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'link'
  const setTab = (value) => {
    const next = new URLSearchParams(params)
    next.set('tab', value)
    setParams(next, { replace: true })
  }
  const data = overview.data
  const counts = data?.counts || {}

  if (overview.reason === 'module_off') return <ModuleOff />
  return (
    <div className="space-y-4">
      <ErrorLine message={overview.error} />
      {data && (counts.failed > 0 || counts.differs > 0) && (
        <div role="status" className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/30 p-3 text-sm text-amber-900 dark:text-amber-100">
          {counts.failed > 0 && <span>{counts.failed} task{counts.failed === 1 ? '' : 's'} failed to send. </span>}
          {counts.differs > 0 && <span>{counts.differs} task{counts.differs === 1 ? ' differs' : 's differ'} in the tracker (name or dates changed there). </span>}
          <button type="button" className="underline" onClick={() => setTab('send')}>Open Send tasks</button>
        </div>
      )}
      <TabBar tabs={tabs} value={tab} onChange={setTab} label="Tracker sync" />
      {overview.loading && !data ? <p className={`text-sm ${muted}`}>Loading…</p> : data && (
        <>
          {tab === 'link' && <LinkTab projectId={project.id} overview={data} reloadOverview={overview.reload} />}
          {tab === 'send' && <SendTab projectId={project.id} overview={data} reloadOverview={overview.reload} />}
          {tab === 'board' && sim && <PracticeBoardTab projectId={project.id} overview={data} />}
          {tab === 'log' && <LogTab projectId={project.id} />}
          {tab === 'audit' && <AuditTab overview={data} />}
        </>
      )}
    </div>
  )
}

export default function TrackerSyncPage() {
  const { app } = useAppConfig()
  const access = useModuleAccess(api.MODULE_CODE)
  const { projects, chosen, choose, error, loading } = useMyProjects(access.available, null, api.getMyProjects)
  const sim = app === 'simulator'

  return (
    <div className="w-full px-3 sm:px-4 lg:px-5 xl:px-6 py-6 space-y-4 text-gray-900 dark:text-gray-100">
      <PageTitle
        title="Tracker sync"
        subtitle={sim
          ? 'Practise linking a project to a tracker board: send tasks, move the cards and watch the plan follow.'
          : 'Link this project to Jira or Azure DevOps. Nidus sends task names and planned dates; progress comes back from the tracker.'}
      />
      {!access.loading && !access.available ? <ModuleOff /> : (
        <>
          <div className="max-w-md">
            <label htmlFor="ts-project" data-help="exempt" className="block text-sm font-medium mb-1 text-gray-800 dark:text-gray-200">Project</label>
            <ProjectPicker id="ts-project" projects={projects} value={chosen?.id} onChange={choose} disabled={loading} />
          </div>
          <ErrorLine message={error} />
          {loading && <p className={`text-sm ${muted}`}>Loading…</p>}
          {!loading && projects && projects.length === 0 && <p className={`text-sm ${muted}`}>You are not on any project yet.</p>}
          {chosen && <ProjectBody key={chosen.id} project={chosen} />}
        </>
      )}
    </div>
  )
}
