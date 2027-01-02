/**
 * v1375 — Azure DevOps adapter (REST API 7.1 with a service account's personal access token, PRD T7).
 * conn: { basic (Basic header from the PAT), site_url (https://dev.azure.com/<org> or https://<org>.visualstudio.com) }.
 *
 * What Nidus sends (T2): Title, Description (create only), Start Date, Target Date, Area Path. What comes back:
 * State (with its category), Assigned To, Completed / Remaining Work (real % complete), Title and dates (only to
 * flag "differs in tracker") and the change time. A comment is added through System.History.
 */
import { request } from './http.js'

const V = 'api-version=7.1'
const PATCH = 'application/json-patch+json'
const MAX_PROJECTS = 200
const MAX_PROJECT_DETAIL = 50

export const GROUP_BY_CATEGORY = { Proposed: 'todo', InProgress: 'doing', Resolved: 'doing', Completed: 'done', Removed: 'done' }

const base = (conn) => String(conn.site_url || '').replace(/\/+$/, '')
const call = (fetchFn, conn, url, opts = {}) => request(fetchFn, url, { basic: conn.basic, ...opts })

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The organisation name from the site address. */
export function orgName(siteUrl) {
  const url = String(siteUrl || '')
  const m = url.match(/dev\.azure\.com\/([^/]+)/i) || url.match(/https:\/\/([^.]+)\.visualstudio\.com/i)
  return m ? decodeURIComponent(m[1]) : url
}

/** Check the token works; returns the site facts for ts_connect_complete. */
export async function site(conn, fetchFn) {
  await call(fetchFn, conn, `${base(conn)}/_apis/projects?$top=1&${V}`)
  const name = orgName(conn.site_url)
  return { site_id: name.toLowerCase(), site_name: name, site_url: base(conn) }
}

/** "\\Project\\Area\\Team A" → "Project\\Team A" (the form System.AreaPath takes). */
export function areaPath(nodePath) {
  const parts = String(nodePath || '').split('\\').filter(Boolean)
  if (parts.length >= 2 && parts[1].toLowerCase() === 'area') parts.splice(1, 1)
  return parts.join('\\')
}

function walkAreas(node, projectId, out) {
  if (!node) return
  const path = areaPath(node.path)
  if (path) out.push({ kind: 'area_path', parent_id: projectId, id: path, name: path })
  for (const child of node.children || []) walkAreas(child, projectId, out)
}

export async function targets(conn, fetchFn) {
  const out = []
  const list = await call(fetchFn, conn, `${base(conn)}/_apis/projects?$top=${MAX_PROJECTS}&${V}`)
  const projects = (list?.value || []).sort((a, b) => String(a.name).localeCompare(String(b.name)))
  for (const p of projects) out.push({ kind: 'project', id: String(p.id), name: p.name, extra: { key: p.name } })
  for (const p of projects.slice(0, MAX_PROJECT_DETAIL)) {
    const types = await call(fetchFn, conn, `${base(conn)}/${p.id}/_apis/wit/workitemtypes?${V}`)
    const seen = new Set()
    for (const t of types?.value || []) {
      if (t.isDisabled) continue
      out.push({ kind: 'item_type', parent_id: String(p.id), id: t.name, name: t.name })
      for (const s of t.states || []) {
        if (seen.has(s.name)) continue
        seen.add(s.name)
        out.push({ kind: 'status', parent_id: String(p.id), id: s.name, name: s.name, status_group: GROUP_BY_CATEGORY[s.category] || 'todo' })
      }
    }
    try {
      const areas = await call(fetchFn, conn, `${base(conn)}/${p.id}/_apis/wit/classificationnodes/Areas?$depth=3&${V}`)
      walkAreas(areas, String(p.id), out)
    } catch {
      // Area paths are optional on the Link tab.
    }
  }
  return out
}

const dateValue = (d) => (d ? `${d}T00:00:00Z` : null)

function ops(task, { create, areaPath: area }) {
  const list = [{ op: 'add', path: '/fields/System.Title', value: String(task.name || '').slice(0, 255) }]
  if (task.start) list.push({ op: 'add', path: '/fields/Microsoft.VSTS.Scheduling.StartDate', value: dateValue(task.start) })
  if (task.finish) list.push({ op: 'add', path: '/fields/Microsoft.VSTS.Scheduling.TargetDate', value: dateValue(task.finish) })
  if (create && task.description && String(task.description).trim()) {
    list.push({ op: 'add', path: '/fields/System.Description', value: escapeHtml(task.description).replace(/\r?\n/g, '<br>') })
  }
  if (create && area) list.push({ op: 'add', path: '/fields/System.AreaPath', value: area })
  return list
}

const itemUrl = (conn, project, id) => `${base(conn)}/${encodeURIComponent(project || '')}/_workitems/edit/${id}`

export async function createItem(conn, target, task, fetchFn) {
  const type = encodeURIComponent(target.item_type || 'Task')
  const made = await call(fetchFn, conn, `${base(conn)}/${target.project_id}/_apis/wit/workitems/$${type}?${V}`, {
    method: 'POST', json: ops(task, { create: true, areaPath: target.area_path }), contentType: PATCH,
  })
  return { id: String(made.id), key: `#${made.id}`, url: itemUrl(conn, made.fields?.['System.TeamProject'] || target.project_key, made.id) }
}

export async function updateItem(conn, itemId, task, _target, fetchFn) {
  await call(fetchFn, conn, `${base(conn)}/_apis/wit/workitems/${encodeURIComponent(itemId)}?${V}`, {
    method: 'PATCH', json: ops(task, { create: false }), contentType: PATCH,
  })
  return { id: String(itemId) }
}

export async function addComment(conn, itemId, text, fetchFn) {
  await call(fetchFn, conn, `${base(conn)}/_apis/wit/workitems/${encodeURIComponent(itemId)}?${V}`, {
    method: 'PATCH', json: [{ op: 'add', path: '/fields/System.History', value: escapeHtml(text) }], contentType: PATCH,
  })
}

/** State categories per project + work item type, looked up once per connection object. */
async function stateGroup(conn, project, type, state, fetchFn) {
  conn._states = conn._states || {}
  const k = `${project}|${type}`
  if (!conn._states[k]) {
    try {
      const res = await call(fetchFn, conn, `${base(conn)}/${encodeURIComponent(project)}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/states?${V}`)
      conn._states[k] = Object.fromEntries((res?.value || []).map((s) => [s.name, GROUP_BY_CATEGORY[s.category] || 'todo']))
    } catch {
      conn._states[k] = {}
    }
  }
  return conn._states[k][state] || 'todo'
}

const dateOnly = (v) => (v ? String(v).slice(0, 10) : '')

export async function mapItem(conn, wi, fetchFn) {
  const f = wi.fields || {}
  const who = f['System.AssignedTo']
  const project = f['System.TeamProject']
  return {
    id: String(wi.id),
    key: `#${wi.id}`,
    url: itemUrl(conn, project, wi.id),
    title: f['System.Title'] ?? null,
    start: dateOnly(f['Microsoft.VSTS.Scheduling.StartDate']),
    due: dateOnly(f['Microsoft.VSTS.Scheduling.TargetDate']),
    status_id: f['System.State'] || null,
    status_name: f['System.State'] || null,
    status_group: await stateGroup(conn, project, f['System.WorkItemType'], f['System.State'], fetchFn),
    assignee_email: (who && typeof who === 'object' ? who.uniqueName : null) || null,
    assignee_name: (who && typeof who === 'object' ? who.displayName : who) || null,
    work_done: f['Microsoft.VSTS.Scheduling.CompletedWork'] ?? '',
    work_left: f['Microsoft.VSTS.Scheduling.RemainingWork'] ?? '',
    updated_at: f['System.ChangedDate'] || null,
  }
}

export const ITEM_FIELDS = ['System.Id', 'System.Title', 'System.State', 'System.WorkItemType', 'System.TeamProject', 'System.AssignedTo',
  'System.ChangedDate', 'Microsoft.VSTS.Scheduling.StartDate', 'Microsoft.VSTS.Scheduling.TargetDate',
  'Microsoft.VSTS.Scheduling.CompletedWork', 'Microsoft.VSTS.Scheduling.RemainingWork']

export async function getItem(conn, itemId, fetchFn) {
  try {
    const wi = await call(fetchFn, conn, `${base(conn)}/_apis/wit/workitems/${encodeURIComponent(itemId)}?fields=${ITEM_FIELDS.join(',')}&${V}`)
    return mapItem(conn, wi, fetchFn)
  } catch (err) {
    if (err.kind === 'gone') return { id: String(itemId), deleted: true }
    throw err
  }
}

export async function itemsSince(conn, projects, since, limit, fetchFn) {
  const names = [...new Set((projects || []).map((p) => p.project_key).filter(Boolean))]
  if (!names.length) return []
  const quoted = names.map((n) => `'${String(n).replace(/'/g, "''")}'`).join(', ')
  const query = `SELECT [System.Id] FROM workitems WHERE [System.TeamProject] IN (${quoted}) AND [System.ChangedDate] >= '${new Date(since).toISOString()}' ORDER BY [System.ChangedDate] ASC`
  const found = await call(fetchFn, conn, `${base(conn)}/_apis/wit/wiql?timePrecision=true&$top=${limit}&${V}`, { method: 'POST', json: { query } })
  const ids = (found?.workItems || []).map((w) => w.id).slice(0, limit)
  const out = []
  for (let i = 0; i < ids.length; i += 200) {
    const batch = await call(fetchFn, conn, `${base(conn)}/_apis/wit/workitemsbatch?${V}`, {
      method: 'POST', json: { ids: ids.slice(i, i + 200), fields: ITEM_FIELDS },
    })
    for (const wi of batch?.value || []) out.push(await mapItem(conn, wi, fetchFn))
  }
  return out
}

/** Two service hooks per project (updated, deleted); their ids are kept together as "a,b". */
export async function registerHook(conn, target, url, fetchFn) {
  const ids = []
  for (const eventType of ['workitem.updated', 'workitem.deleted']) {
    const sub = await call(fetchFn, conn, `${base(conn)}/_apis/hooks/subscriptions?${V}`, {
      method: 'POST',
      json: { publisherId: 'tfs', eventType, resourceVersion: '1.0', consumerId: 'webHooks', consumerActionId: 'httpRequest',
              publisherInputs: { projectId: String(target.project_id) }, consumerInputs: { url } },
    })
    if (sub?.id) ids.push(sub.id)
  }
  if (!ids.length) return { ok: false, note: 'Azure DevOps did not create the service hook' }
  return { ok: true, hook_id: ids.join(',') }
}

export async function renewHook() {
  // Azure DevOps service hooks do not expire.
}

export async function removeHook(conn, hookId, fetchFn) {
  for (const id of String(hookId || '').split(',').filter(Boolean)) {
    try {
      await call(fetchFn, conn, `${base(conn)}/_apis/hooks/subscriptions/${encodeURIComponent(id)}?${V}`, { method: 'DELETE' })
    } catch (err) {
      if (err.kind !== 'gone') throw err
    }
  }
}
