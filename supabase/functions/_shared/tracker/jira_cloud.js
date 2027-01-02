/**
 * v1375 — Jira Cloud adapter (REST API v3 through api.atlassian.com with an OAuth 2.0 (3LO) access token).
 * conn: { token, site_id (cloud id), site_url (https://<site>.atlassian.net) }.
 *
 * What Nidus sends (PRD T2): Summary, Description (create only), Due date and — when the site has a "Start date"
 * date field — Start date. What comes back: status (with its category: To Do / In Progress / Done), assignee,
 * Summary and dates (only to flag "differs in tracker", T3-2) and the update time.
 */
import { request } from './http.js'

const api = (conn, path) => `https://api.atlassian.com/ex/jira/${conn.site_id}/rest/api/3${path}`
const MAX_PROJECTS = 200
const MAX_PROJECT_DETAIL = 50

export const GROUP_BY_CATEGORY = { new: 'todo', indeterminate: 'doing', done: 'done' }

/** Jira writes offsets as +0000; make them ISO so Postgres and Date agree. */
export const isoTime = (value) => {
  if (!value) return null
  const d = new Date(String(value).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const adf = (text) => ({
  type: 'doc',
  version: 1,
  content: String(text).split(/\r?\n/).filter((line) => line.trim()).map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })),
})

/** The site's "Start date" field id (a date field), looked up once per connection object. */
export async function startField(conn, fetchFn) {
  if (conn._startField !== undefined) return conn._startField
  const fields = await request(fetchFn, api(conn, '/field'), { token: conn.token })
  const found = (fields || []).find((f) => String(f.name || '').trim().toLowerCase() === 'start date' && f.schema?.type === 'date')
  conn._startField = found?.id || null
  return conn._startField
}

/** Projects, their issue types and statuses (for the Link tab and the status map). */
export async function targets(conn, fetchFn) {
  const out = []
  let startAt = 0
  const projects = []
  for (;;) {
    const page = await request(fetchFn, api(conn, `/project/search?maxResults=50&startAt=${startAt}&orderBy=name`), { token: conn.token })
    for (const p of page?.values || []) projects.push(p)
    if (page?.isLast !== false || !(page?.values || []).length || projects.length >= MAX_PROJECTS) break
    startAt += page.values.length
  }
  for (const p of projects) out.push({ kind: 'project', id: String(p.id), name: p.name, extra: { key: p.key } })
  for (const p of projects.slice(0, MAX_PROJECT_DETAIL)) {
    const types = await request(fetchFn, api(conn, `/project/${p.id}/statuses`), { token: conn.token })
    const seen = new Set()
    for (const t of types || []) {
      out.push({ kind: 'item_type', parent_id: String(p.id), id: t.name, name: t.name })
      for (const s of t.statuses || []) {
        if (seen.has(s.id)) continue
        seen.add(s.id)
        out.push({ kind: 'status', parent_id: String(p.id), id: String(s.id), name: s.name,
                   status_group: GROUP_BY_CATEGORY[s.statusCategory?.key] || 'todo' })
      }
    }
  }
  return out
}

async function fieldsFor(conn, task, fetchFn, { create }) {
  const fields = { summary: String(task.name || '').slice(0, 255), duedate: task.finish || null }
  const start = await startField(conn, fetchFn)
  if (start) fields[start] = task.start || null
  if (create && task.description && String(task.description).trim()) fields.description = adf(task.description)
  return fields
}

export async function createItem(conn, target, task, fetchFn) {
  const fields = await fieldsFor(conn, task, fetchFn, { create: true })
  fields.project = { id: String(target.project_id) }
  fields.issuetype = { name: target.item_type || 'Task' }
  const made = await request(fetchFn, api(conn, '/issue'), { method: 'POST', token: conn.token, json: { fields } })
  return { id: String(made.id), key: made.key, url: `${conn.site_url}/browse/${made.key}` }
}

export async function updateItem(conn, itemId, task, _target, fetchFn) {
  const fields = await fieldsFor(conn, task, fetchFn, { create: false })
  await request(fetchFn, api(conn, `/issue/${encodeURIComponent(itemId)}`), { method: 'PUT', token: conn.token, json: { fields } })
  return { id: String(itemId) }
}

export async function addComment(conn, itemId, text, fetchFn) {
  await request(fetchFn, api(conn, `/issue/${encodeURIComponent(itemId)}/comment`), { method: 'POST', token: conn.token, json: { body: adf(text) } })
}

/** One Jira issue in the shape public.ts_w_apply_item expects. */
export function mapItem(conn, issue, start) {
  const f = issue.fields || {}
  const item = {
    id: String(issue.id),
    key: issue.key,
    url: `${conn.site_url}/browse/${issue.key}`,
    title: f.summary ?? null,
    due: f.duedate || '',
    status_id: f.status?.id ? String(f.status.id) : null,
    status_name: f.status?.name || null,
    status_group: GROUP_BY_CATEGORY[f.status?.statusCategory?.key] || 'todo',
    assignee_email: f.assignee?.emailAddress || null,
    assignee_name: f.assignee?.displayName || null,
    updated_at: isoTime(f.updated),
  }
  if (start) item.start = f[start] || ''
  return item
}

const itemFields = (start) => ['summary', 'status', 'assignee', 'duedate', 'updated', ...(start ? [start] : [])]

export async function getItem(conn, itemId, fetchFn) {
  const start = await startField(conn, fetchFn)
  try {
    const issue = await request(fetchFn, api(conn, `/issue/${encodeURIComponent(itemId)}?fields=${itemFields(start).join(',')}`), { token: conn.token })
    return mapItem(conn, issue, start)
  } catch (err) {
    if (err.kind === 'gone') return { id: String(itemId), deleted: true }
    throw err
  }
}

/**
 * Items of the linked projects updated since `since` (backup check, T4). Relative JQL ("-20m") is used so the
 * Jira user's own time zone does not matter.
 */
export async function itemsSince(conn, projects, since, limit, fetchFn, now = Date.now()) {
  const keys = [...new Set((projects || []).map((p) => p.project_key || p.project_id).filter(Boolean))]
  if (!keys.length) return []
  const minutes = Math.max(1, Math.ceil((now - Date.parse(since)) / 60000) + 1)
  const start = await startField(conn, fetchFn)
  const jql = `project in (${keys.map((k) => `"${String(k).replace(/"/g, '')}"`).join(', ')}) AND updated >= -${minutes}m ORDER BY updated ASC`
  const out = []
  let next = null
  do {
    const page = await request(fetchFn, api(conn, '/search/jql'), {
      method: 'POST', token: conn.token,
      json: { jql, fields: itemFields(start), maxResults: Math.min(100, limit - out.length), ...(next ? { nextPageToken: next } : {}) },
    })
    for (const issue of page?.issues || []) out.push(mapItem(conn, issue, start))
    next = page?.isLast === false ? page?.nextPageToken : null
  } while (next && out.length < limit)
  return out
}

/** A dynamic webhook for one project: issue updated / deleted. Jira drops it after 30 days unless refreshed. */
export async function registerHook(conn, target, url, fetchFn) {
  const res = await request(fetchFn, api(conn, '/webhook'), {
    method: 'POST', token: conn.token,
    json: { url, webhooks: [{ events: ['jira:issue_updated', 'jira:issue_deleted'], jqlFilter: `project = "${String(target.project_key || target.project_id).replace(/"/g, '')}"` }] },
  })
  const first = res?.webhookRegistrationResult?.[0] || {}
  if (!first.createdWebhookId) {
    return { ok: false, note: (first.errors || []).join(' ') || 'Jira did not create the webhook' }
  }
  return { ok: true, hook_id: String(first.createdWebhookId) }
}

export async function renewHook(conn, hookId, fetchFn) {
  await request(fetchFn, api(conn, '/webhook/refresh'), { method: 'PUT', token: conn.token, json: { webhookIds: [Number(hookId)] } })
}

export async function removeHook(conn, hookId, fetchFn) {
  await request(fetchFn, api(conn, '/webhook'), { method: 'DELETE', token: conn.token, json: { webhookIds: [Number(hookId)] } })
}
