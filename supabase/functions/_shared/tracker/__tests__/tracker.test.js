/* global Buffer */
// v1375 — tracker sync: adapters, worker logic and the connect / hook handlers, with a fake fetch and fake RPCs.
import { describe, expect, it } from 'vitest'
import { TrackerError, kindForStatus, request } from '../http.js'
import * as jira from '../jira_cloud.js'
import * as ado from '../azure_devops.js'
import { tokenBox, sendLink, applyOne, checkConnection, hookAction, hookUrl, sha256Hex, REMOVED_COMMENT } from '../trackerJob.js'
import { handleTrackerConnect, handleTrackerHook, parseHook } from '../connect.js'
import { makeTokenBox } from '../../crypto/tokenBox.js'

const KEY = Buffer.from(new Uint8Array(32).fill(7)).toString('base64')
const env = (name) => ({
  TRACKER_TOKEN_KEY: KEY, TRACKER_JIRA_CLIENT_ID: 'cid', TRACKER_JIRA_CLIENT_SECRET: 'sec',
  TRACKER_REDIRECT_URL: 'https://platform.example/platform/organisation/integrations/tracker-sync/connected',
  SUPABASE_URL: 'https://db.example',
}[name])

/** A fake fetch: routes is [matcher(url, init) → { status, body }]. Calls are recorded. */
function fakeFetch(routes) {
  const calls = []
  const fn = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined })
    for (const [match, reply] of routes) {
      if (match(url, init)) {
        const r = typeof reply === 'function' ? reply(url, init) : reply
        const status = r.status ?? 200
        return { ok: status >= 200 && status < 300, status, text: async () => (r.body === undefined ? '' : JSON.stringify(r.body)) }
      }
    }
    return { ok: false, status: 599, text: async () => '' }
  }
  fn.calls = calls
  return fn
}

function fakeCtx(answers) {
  const calls = []
  return {
    calls,
    env,
    log: () => {},
    rpc: async (fn, args) => {
      calls.push({ fn, args })
      const a = answers[fn]
      return { data: typeof a === 'function' ? a(args) : (a ?? null), error: null }
    },
  }
}

const jiraConn = { id: 'c1', provider: 'jira_cloud', status: 'connected', site_id: 'cloud1', site_url: 'https://example.atlassian.net', scope_id: 'a1' }
const future = () => new Date(Date.now() + 3600_000).toISOString()

describe('http + token box', () => {
  it('maps statuses to kinds', () => {
    expect(kindForStatus(401)).toBe('auth')
    expect(kindForStatus(203)).toBe('auth')
    expect(kindForStatus(404)).toBe('gone')
    expect(kindForStatus(429)).toBe('retry')
    expect(kindForStatus(400)).toBe('refused')
  })

  it('treats an Azure DevOps 203 sign-in page as a refused token', async () => {
    const f = fakeFetch([[() => true, { status: 203 }]])
    await expect(request(f, 'https://dev.azure.com/x/_apis/projects')).rejects.toMatchObject({ kind: 'auth' })
  })

  it('reads Jira error messages', async () => {
    const f = fakeFetch([[() => true, { status: 400, body: { errorMessages: [], errors: { summary: 'Summary is required' } } }]])
    await expect(request(f, 'https://x')).rejects.toThrow('Summary is required')
  })

  it('seals and opens with its own key name', async () => {
    const box = await tokenBox.seal({ pat: 'abc' }, KEY)
    expect(await tokenBox.open(box, KEY)).toEqual({ pat: 'abc' })
    await expect(makeTokenBox('TRACKER_TOKEN_KEY').seal({}, '')).rejects.toThrow('TRACKER_TOKEN_KEY is not set')
  })
})

describe('Jira Cloud adapter', () => {
  it('maps an issue (status category, assignee, start field, ISO time)', () => {
    const item = jira.mapItem({ site_url: 'https://example.atlassian.net' }, {
      id: '10001', key: 'PT-1',
      fields: { summary: 'Site survey', duedate: '2027-02-01', customfield_10015: '2027-01-20', updated: '2027-01-05T10:00:00.000+0000',
                status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
                assignee: { displayName: 'Site Engineer', emailAddress: 'site.engineer@company.example' } },
    }, 'customfield_10015')
    expect(item).toMatchObject({ id: '10001', key: 'PT-1', url: 'https://example.atlassian.net/browse/PT-1', status_group: 'doing',
                                  start: '2027-01-20', due: '2027-02-01', assignee_email: 'site.engineer@company.example',
                                  updated_at: '2027-01-05T10:00:00.000Z' })
  })

  it('creates an issue with summary, due date, start field and description', async () => {
    const f = fakeFetch([
      [(u) => u.endsWith('/field'), { body: [{ id: 'customfield_10015', name: 'Start date', schema: { type: 'date' } }] }],
      [(u, i) => u.endsWith('/issue') && i.method === 'POST', { status: 201, body: { id: '10001', key: 'PT-1' } }],
    ])
    const made = await jira.createItem({ token: 't', site_id: 'cloud1', site_url: 'https://example.atlassian.net' },
      { project_id: '100', item_type: 'Task' }, { name: 'Site survey', description: 'Walk the site', start: '2027-01-20', finish: '2027-02-01' }, f)
    expect(made).toEqual({ id: '10001', key: 'PT-1', url: 'https://example.atlassian.net/browse/PT-1' })
    const sent = f.calls[1].body.fields
    expect(sent).toMatchObject({ summary: 'Site survey', duedate: '2027-02-01', customfield_10015: '2027-01-20', project: { id: '100' }, issuetype: { name: 'Task' } })
    expect(sent.description.type).toBe('doc')
  })

  it('returns deleted for a missing issue', async () => {
    const f = fakeFetch([[(u) => u.endsWith('/field'), { body: [] }], [() => true, { status: 404 }]])
    expect(await jira.getItem({ token: 't', site_id: 'c', site_url: 's' }, '9', f)).toEqual({ id: '9', deleted: true })
  })

  it('searches with relative JQL so the Jira user time zone does not matter', async () => {
    const f = fakeFetch([
      [(u) => u.endsWith('/field'), { body: [] }],
      [(u) => u.endsWith('/search/jql'), { body: { issues: [{ id: '1', key: 'PT-1', fields: { status: { statusCategory: { key: 'done' } } } }], isLast: true } }],
    ])
    const now = Date.parse('2027-01-05T10:00:00Z')
    const items = await jira.itemsSince({ token: 't', site_id: 'c', site_url: 's' }, [{ project_key: 'PT' }], '2027-01-05T09:45:00Z', 500, f, now)
    expect(items).toHaveLength(1)
    expect(items[0].status_group).toBe('done')
    expect(f.calls[1].body.jql).toBe('project in ("PT") AND updated >= -16m ORDER BY updated ASC')
  })

  it('reads projects, issue types and statuses as targets', async () => {
    const f = fakeFetch([
      [(u) => u.includes('/project/search'), { body: { values: [{ id: '100', key: 'PT', name: 'Pilot' }], isLast: true } }],
      [(u) => u.includes('/project/100/statuses'), { body: [{ name: 'Task', statuses: [{ id: '1', name: 'To Do', statusCategory: { key: 'new' } }, { id: '3', name: 'Done', statusCategory: { key: 'done' } }] }] }],
    ])
    const list = await jira.targets({ token: 't', site_id: 'c' }, f)
    expect(list).toEqual(expect.arrayContaining([
      { kind: 'project', id: '100', name: 'Pilot', extra: { key: 'PT' } },
      { kind: 'item_type', parent_id: '100', id: 'Task', name: 'Task' },
      { kind: 'status', parent_id: '100', id: '3', name: 'Done', status_group: 'done' },
    ]))
  })
})

describe('Azure DevOps adapter', () => {
  const conn = { basic: 'Basic x', site_url: 'https://dev.azure.com/example-org' }

  it('reads the organisation name and area paths', () => {
    expect(ado.orgName('https://dev.azure.com/example-org')).toBe('example-org')
    expect(ado.orgName('https://example-org.visualstudio.com')).toBe('example-org')
    expect(ado.areaPath('\\Pilot\\Area\\Team A')).toBe('Pilot\\Team A')
  })

  it('creates a work item with a JSON patch', async () => {
    const f = fakeFetch([[(u, i) => u.includes('/_apis/wit/workitems/$Task') && i.method === 'POST', { body: { id: 42, fields: { 'System.TeamProject': 'Pilot' } } }]])
    const made = await ado.createItem(conn, { project_id: 'p1', project_key: 'Pilot', item_type: 'Task', area_path: 'Pilot\\Team A' },
      { name: 'Site survey', description: 'a < b', start: '2027-01-20', finish: '2027-02-01' }, f)
    expect(made).toEqual({ id: '42', key: '#42', url: 'https://dev.azure.com/example-org/Pilot/_workitems/edit/42' })
    expect(f.calls[0].init.headers['Content-Type']).toBe('application/json-patch+json')
    const paths = f.calls[0].body.map((o) => o.path)
    expect(paths).toEqual(['/fields/System.Title', '/fields/Microsoft.VSTS.Scheduling.StartDate', '/fields/Microsoft.VSTS.Scheduling.TargetDate',
                           '/fields/System.Description', '/fields/System.AreaPath'])
    expect(f.calls[0].body[3].value).toBe('a &lt; b')
  })

  it('maps a work item with real work and the state category', async () => {
    const f = fakeFetch([[(u) => u.includes('/states'), { body: { value: [{ name: 'Active', category: 'InProgress' }] } }]])
    const item = await ado.mapItem(conn, { id: 42, fields: {
      'System.Title': 'Site survey', 'System.State': 'Active', 'System.WorkItemType': 'Task', 'System.TeamProject': 'Pilot',
      'System.AssignedTo': { displayName: 'Site Engineer', uniqueName: 'site.engineer@company.example' },
      'Microsoft.VSTS.Scheduling.CompletedWork': 6, 'Microsoft.VSTS.Scheduling.RemainingWork': 2,
      'System.ChangedDate': '2027-01-05T10:00:00Z' } }, f)
    expect(item).toMatchObject({ status_group: 'doing', work_done: 6, work_left: 2, assignee_email: 'site.engineer@company.example', key: '#42' })
  })

  it('adds the removal comment through System.History', async () => {
    const f = fakeFetch([[() => true, { body: {} }]])
    await ado.addComment(conn, '42', REMOVED_COMMENT, f)
    expect(f.calls[0].body).toEqual([{ op: 'add', path: '/fields/System.History', value: REMOVED_COMMENT }])
  })
})

describe('worker', () => {
  async function sendCtx(op, extra = {}) {
    return fakeCtx({
      ts_w_send_context: { connection: jiraConn, token_box: await tokenBox.seal({ access_token: 'a', refresh_token: 'r', expires_at: future() }, KEY),
                           op, link: { id: 'l1', item_id: op === 'create' ? null : '10001' }, task: { name: 'Site survey', start: '2027-01-20', finish: '2027-02-01' },
                           target: { project_id: '100', project_key: 'PT', item_type: 'Task' } },
      ts_w_send_result: { final: true, status: 'ok' },
      ...extra,
    })
  }
  const adapters = (over) => ({ jira_cloud: { ...jira, ...over } })

  it('creates the item and records what was sent', async () => {
    const ctx = await sendCtx('create')
    const out = await sendLink({ link_id: 'l1' }, ctx, { adapters: adapters({ createItem: async () => ({ id: '10001', key: 'PT-1', url: 'u' }) }) })
    expect(out.status).toBe('ok')
    const res = ctx.calls.find((c) => c.fn === 'ts_w_send_result').args
    expect(res).toMatchObject({ p_outcome: 'ok', p_item_id: '10001', p_item_key: 'PT-1', p_sent: { name: 'Site survey', start: '2027-01-20', finish: '2027-02-01' } })
  })

  it('unlinks when the item was deleted in the tracker', async () => {
    const ctx = await sendCtx('update')
    const out = await sendLink({ link_id: 'l1' }, ctx, { adapters: adapters({ updateItem: async () => { throw new TrackerError('gone', 'not found', 404) } }) })
    expect(out.status).toBe('unlinked')
    expect(ctx.calls.find((c) => c.fn === 'ts_w_send_result').args.p_outcome).toBe('gone')
  })

  it('asks the queue to try again while tries remain', async () => {
    const ctx = await sendCtx('update', { ts_w_send_result: { final: false, status: 'retry' } })
    const out = await sendLink({ link_id: 'l1' }, ctx, { adapters: adapters({ updateItem: async () => { throw new TrackerError('retry', 'busy', 503) } }) })
    expect(out.error).toMatch('Will try again')
  })

  it('marks the connection when the token is refused and leaves the send waiting', async () => {
    const ctx = await sendCtx('update')
    const out = await sendLink({ link_id: 'l1' }, ctx, { adapters: adapters({ updateItem: async () => { throw new TrackerError('auth', 'no', 401) } }) })
    expect(out.status).toBe('needs_reconnect')
    expect(ctx.calls.some((c) => c.fn === 'ts_w_connection_problem' && c.args.p_kind === 'auth')).toBe(true)
    expect(ctx.calls.some((c) => c.fn === 'ts_w_send_result')).toBe(false)
  })

  it('adds the comment for a task removed from the plan', async () => {
    const ctx = await sendCtx('removed')
    let comment = null
    await sendLink({ link_id: 'l1' }, ctx, { adapters: adapters({ addComment: async (_c, _id, text) => { comment = text } }) })
    expect(comment).toBe(REMOVED_COMMENT)
  })

  it('renews an expiring Jira token and saves it sealed', async () => {
    const ctx = fakeCtx({
      ts_w_connection_context: { connection: jiraConn, token_box: await tokenBox.seal({ access_token: 'old', refresh_token: 'r1', expires_at: new Date().toISOString() }, KEY) },
      ts_w_apply_items: { applied: 1 },
    })
    const f = fakeFetch([[(u) => u.includes('auth.atlassian.com/oauth/token'), { body: { access_token: 'new', refresh_token: 'r2', expires_in: 3600 } }]])
    let used = null
    await applyOne({ connection_id: 'c1', item_id: '10001' }, ctx, { fetch: f, adapters: adapters({ getItem: async (conn) => { used = conn.token; return { id: '10001' } } }) })
    expect(used).toBe('new')
    const saved = ctx.calls.find((c) => c.fn === 'ts_w_token_save').args
    expect((await tokenBox.open(saved.p_token_box, KEY)).refresh_token).toBe('r2')
  })

  it('runs the backup check and records the check time', async () => {
    const ctx = fakeCtx({
      ts_w_check_context: { connection: jiraConn, token_box: await tokenBox.seal({ access_token: 'a', refresh_token: 'r', expires_at: future() }, KEY),
                            since: '2027-01-05T09:45:00Z', limit: 500, targets: [{ project_key: 'PT' }] },
      ts_w_apply_items: { applied: 2, ignored: 0 },
    })
    const out = await checkConnection('c1', ctx, { adapters: adapters({ itemsSince: async () => [{ id: '1' }, { id: '2' }] }) })
    expect(out).toMatchObject({ read: 2, applied: 2 })
    expect(ctx.calls.map((c) => c.fn)).toEqual(expect.arrayContaining(['ts_w_check_done', 'ts_w_connection_ok']))
  })

  it('registers a webhook and stores only the hash of its secret', async () => {
    const ctx = fakeCtx({
      ts_w_hook_context: { connection: jiraConn, token_box: await tokenBox.seal({ access_token: 'a', refresh_token: 'r', expires_at: future() }, KEY),
                           target: { project_id: '100', project_key: 'PT' } },
    })
    let url = null
    await hookAction({ action: 'register', project_id: 'p1' }, ctx, { adapters: adapters({ registerHook: async (_c, _t, u) => { url = u; return { ok: true, hook_id: '7' } } }) })
    const secret = new URL(url).searchParams.get('s')
    const res = ctx.calls.find((c) => c.fn === 'ts_w_hook_result').args
    expect(res).toMatchObject({ p_state: 'active', p_hook_id: '7', p_secret_hash: await sha256Hex(secret) })
    expect(url.startsWith('https://db.example/functions/v1/tracker-hook?p=jira&s=')).toBe(true)
  })

  it('falls back to the backup check when webhooks are not allowed', async () => {
    const ctx = fakeCtx({
      ts_w_hook_context: { connection: jiraConn, token_box: await tokenBox.seal({ access_token: 'a', refresh_token: 'r', expires_at: future() }, KEY), target: { project_id: '100' } },
    })
    const out = await hookAction({ action: 'register', project_id: 'p1' }, ctx, { adapters: adapters({ registerHook: async () => { throw new TrackerError('refused', 'forbidden', 400) } }) })
    expect(out.status).toBe('backup_only')
  })

  it('builds the hook address per provider', () => {
    expect(hookUrl(env, 'azure_devops', 'abc')).toBe('https://db.example/functions/v1/tracker-hook?p=ado&s=abc')
  })
})

describe('connect and hook handlers', () => {
  it('starts a Jira sign-in with the state from the database', async () => {
    const out = await handleTrackerConnect({ action: 'start', connection_id: 'c1' }, {
      userRpc: async () => ({ data: { ok: true, provider: 'jira_cloud', state: 'jira_cloud.s1' } }), adminRpc: async () => ({}), authUserId: 'u1', env,
    })
    const url = new URL(out.body.url)
    expect(url.origin).toBe('https://auth.atlassian.com')
    expect(url.searchParams.get('state')).toBe('jira_cloud.s1')
    expect(url.searchParams.get('scope')).toContain('manage:jira-webhook')
  })

  it('checks an Azure DevOps token, seals it and fetches the lists', async () => {
    const admin = []
    const f = fakeFetch([
      [(u) => u.includes('_apis/projects?$top=1'), { body: { value: [] } }],
      [(u) => u.includes('_apis/projects?$top=200'), { body: { value: [] } }],
    ])
    const out = await handleTrackerConnect({ action: 'pat', connection_id: 'c2', token: 'x'.repeat(52), expires_on: '2027-06-30' }, {
      userRpc: async () => ({ data: { ok: true, provider: 'azure_devops', state: 'azure_devops.s2', site_url: 'https://dev.azure.com/example-org' } }),
      adminRpc: async (fn, args) => { admin.push({ fn, args }); return { data: fn === 'ts_connect_complete' ? { ok: true, connection_id: 'c2' } : { ok: true, saved: 0 } } },
      authUserId: 'u1', env, fetch: f,
    })
    expect(out.body.ok).toBe(true)
    const done = admin.find((a) => a.fn === 'ts_connect_complete').args
    expect(done).toMatchObject({ p_site_name: 'example-org', p_pat_expires_on: '2027-06-30' })
    expect(await tokenBox.open(done.p_token_box, KEY)).toEqual({ pat: 'x'.repeat(52) })
    expect(f.calls[0].init.headers.Authorization.startsWith('Basic ')).toBe(true)
  })

  it('refuses a short token without calling the database', async () => {
    const out = await handleTrackerConnect({ action: 'pat', connection_id: 'c2', token: 'short', expires_on: '2027-06-30' }, {
      userRpc: async () => { throw new Error('should not be called') }, adminRpc: async () => ({}), authUserId: 'u1', env,
    })
    expect(out.body.reason).toBe('token_invalid')
  })

  it('parses Jira and Azure DevOps webhook bodies', () => {
    expect(parseHook('jira', { webhookEvent: 'jira:issue_deleted', issue: { id: '5', fields: {} }, timestamp: 1 })).toEqual({ item_id: '5', updated: '1', deleted: true })
    expect(parseHook('ado', { eventType: 'workitem.updated', resource: { workItemId: 42, revisedDate: '2027-01-05T10:00:00Z' } }))
      .toEqual({ item_id: '42', updated: '2027-01-05T10:00:00Z', deleted: false })
    expect(parseHook('ado', { eventType: 'workitem.deleted', resource: { id: 42 } }).deleted).toBe(true)
    expect(parseHook('other', {})).toBeNull()
  })

  it('passes a webhook hint on by the secret hash and answers 200 to unknown calls', async () => {
    const seen = []
    const adminRpc = async (fn, args) => { seen.push(args); return { data: { ok: true } } }
    expect((await handleTrackerHook({ provider: 'jira', secret: 'abc', body: { issue: { id: '5', fields: { updated: 't' } } } }, { adminRpc })).status).toBe(200)
    expect(seen[0]).toMatchObject({ p_secret_hash: await sha256Hex('abc'), p_item_id: '5', p_deleted: false })
    expect((await handleTrackerHook({ provider: 'jira', secret: '', body: {} }, { adminRpc })).status).toBe(200)
    expect(seen).toHaveLength(1)
  })
})
