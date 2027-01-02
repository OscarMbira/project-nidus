/** v1375 — Tracker sync: service calls and pure helpers. */
import { describe, expect, it, vi } from 'vitest'
import {
  REASON_TEXT, unwrap, trackerGuardText, getMyProjects, linkProject, sendTasks, changePracticeItem, startJiraSignIn, savePat,
  linkLabel, changesText, differsRows, splitCandidates, targetOptions, statusMapChanges, projectPagePath, connectionsPath,
  providerLabel,
} from '../trackerSyncService.js'

const dbWith = (data, error = null) => ({ rpc: vi.fn(async () => ({ data, error })) })
const fnDb = (data, error = null) => ({ functions: { invoke: vi.fn(async () => ({ data, error })) } })

describe('trackerSyncService — calls', () => {
  it('unwraps ok:false into a plain message with the reason', async () => {
    await expect(sendTasks(dbWith({ ok: false, reason: 'nothing_chosen' }), 'p1', [])).rejects.toMatchObject({ reason: 'nothing_chosen', message: REASON_TEXT.nothing_chosen })
    expect(unwrap({ ok: true, a: 1 })).toEqual({ ok: true, a: 1 })
  })

  it('adds the tracker\'s own words to a tracker_* reason and falls back for unknown reasons', () => {
    expect(() => unwrap({ ok: false, reason: 'tracker_refused', error: 'Field X is required.' })).toThrow(`${REASON_TEXT.tracker_refused} Field X is required.`)
    expect(() => unwrap({ ok: false, reason: 'no_such_reason' })).toThrow('Something went wrong. Please try again.')
  })

  it('turns the TRACKER_MANAGED database guard into its sentence', async () => {
    expect(trackerGuardText({ message: 'TRACKER_MANAGED: Managed in tracker. Unlink the task.' })).toBe('Managed in tracker. Unlink the task.')
    expect(trackerGuardText(new Error('other'))).toBeNull()
    await expect(linkProject(dbWith(null, { message: 'TRACKER_MANAGED: Managed in tracker.' }), 'p1', { connectionId: 'c', targetProjectId: 't' })).rejects.toThrow('Managed in tracker.')
  })

  it('sends the link form with the server parameter names', async () => {
    const db = dbWith({ ok: true })
    await linkProject(db, 'p1', { connectionId: 'c1', targetProjectId: '10001', itemType: 'Task', areaPath: '', halfStepOn: false })
    const [fn, args] = db.rpc.mock.calls[0]
    expect(fn).toBe('ts_link_project')
    expect(args).toMatchObject({ p_project: 'p1', p_connection: 'c1', p_target_project_id: '10001', p_item_type: 'Task', p_half_step_on: false })
  })

  it('returns the project list and the practice change answer', async () => {
    expect(await getMyProjects(dbWith({ ok: true, projects: [{ id: 'a' }] }))).toEqual([{ id: 'a' }])
    expect(await getMyProjects(dbWith({ ok: true }))).toEqual([])
    const db = dbWith({ ok: true, result: 'applied' })
    await changePracticeItem(db, 'i1', { column: 'done' })
    expect(db.rpc).toHaveBeenCalledWith('ts_practice_change', { p_item: 'i1', p_change: { column: 'done' } })
  })

  it('calls tracker-connect and reads a reason from a failed function answer', async () => {
    const ok = fnDb({ ok: true, url: 'https://auth.example/authorize' })
    await startJiraSignIn(ok, 'c1', 'planner')
    expect(ok.functions.invoke).toHaveBeenCalledWith('tracker-connect', { body: { action: 'start', connection_id: 'c1', app: 'planner' } })
    const bad = fnDb(null, { message: 'Edge error', context: { json: async () => ({ reason: 'pat_expiry_invalid' }) } })
    await expect(savePat(bad, 'c1', 'x', '2020-01-01')).rejects.toMatchObject({ reason: 'pat_expiry_invalid' })
  })
})

describe('trackerSyncService — helpers', () => {
  it('labels a link by its most urgent state', () => {
    expect(linkLabel(null)).toBeNull()
    expect(linkLabel({ state: 'linked', send_state: 'failed' })).toEqual({ label: 'Send failed', tone: 'red' })
    expect(linkLabel({ link_state: 'pending' }).label).toBe('Waiting to send')
    expect(linkLabel({ state: 'linked', differs: { name: 'X' } }).label).toBe('Differs in tracker')
    expect(linkLabel({ state: 'linked', differs: true }).label).toBe('Differs in tracker')
    expect(linkLabel({ state: 'linked', differs: {} }).label).toBe('Linked')
  })

  it('writes log changes as readable text', () => {
    expect(changesText({ status: 'Done', percentage_complete: 100, skipped: null })).toBe('Status: Done · % complete: 100')
    expect(changesText({ differs_in_tracker: { name: 'New name', finish: '' } })).toBe('Differs in tracker — Name: New name, Finish: (blank)')
    expect(changesText(null)).toBe('')
  })

  it('pairs tracker and Nidus values for the differs note', () => {
    expect(differsRows({ name: 'Theirs', finish: '2027-02-01' }, { name: 'Ours', finish: '2027-01-31' })).toEqual([
      { field: 'name', label: 'Name', tracker: 'Theirs', nidus: 'Ours' },
      { field: 'finish', label: 'Finish', tracker: '2027-02-01', nidus: '2027-01-31' },
    ])
    expect(differsRows(null, null)).toEqual([])
  })

  it('splits send candidates into sendable and the rest with a reason', () => {
    const { sendable, other } = splitCandidates([
      { id: 'a' }, { id: 'b', not_sendable: 'milestone' }, { id: 'c', link_state: 'linked' },
    ])
    expect(sendable.map((t) => t.id)).toEqual(['a'])
    expect(other.map((t) => t.why)).toEqual(['Milestone', 'Linked'])
  })

  it('filters tracker targets by kind and parent', () => {
    const targets = [
      { kind: 'project', id: '1', name: 'Website', parent_id: '', extra: { key: 'WEB' } },
      { kind: 'item_type', id: 'Task', name: 'Task', parent_id: '1' },
      { kind: 'item_type', id: 'Bug', name: 'Bug', parent_id: '2' },
    ]
    expect(targetOptions(targets, 'project')).toEqual([{ value: '1', label: 'WEB — Website' }])
    expect(targetOptions(targets, 'item_type', '1')).toEqual([{ value: 'Task', label: 'Task' }])
  })

  it('keeps only changed status-map rows', () => {
    const before = [{ tracker_status_id: 's1', nidus_status_id: 'a' }, { tracker_status_id: 's2', nidus_status_id: 'b' }]
    const after = [{ tracker_status_id: 's1', nidus_status_id: 'a', tracker_status_name: 'To Do' }, { tracker_status_id: 's2', nidus_status_id: 'c' }]
    expect(statusMapChanges(before, after)).toEqual([{ tracker_status_id: 's2', nidus_status_id: 'c' }])
  })

  it('builds page paths per app', () => {
    expect(projectPagePath('platform', 'PRJ-0001', 'send')).toBe('/pm/tracker-sync?projectId=PRJ-0001&tab=send')
    expect(projectPagePath('simulator')).toBe('/simulator/practice-tracker-sync')
    expect(projectPagePath('planner', 'P1')).toBe('/app/schedule/tracker-sync?projectId=P1')
    expect(connectionsPath('planner')).toBe('/app/settings/integrations/tracker-sync')
    expect(connectionsPath('platform')).toBe('/platform/organisation/integrations/tracker-sync')
    expect(providerLabel('azure_devops')).toBe('Azure DevOps')
    expect(providerLabel(null)).toBe('—')
  })
})
