/**
 * v1375 — Tracker sync: server calls (SQL v1761) and pure helpers, shared by Platform, Simulator and Planner.
 * Every call takes the app's database client (useAppConfig().db): platformDb calls public.ts_*, simDb calls sim.ts_*.
 * The functions answer { ok: false, reason } instead of raising; `unwrap` turns that into an Error with a plain message.
 * Jira sign-in and Azure DevOps tokens go through the tracker-connect Edge Function (tokens never reach the browser).
 */
import { withTimeout } from '../utils/asyncUtils.js'

const RPC_TIMEOUT_MS = 30000
export const MODULE_CODE = 'tracker_sync'

export const REASON_TEXT = {
  not_signed_in: 'Please sign in again.',
  no_organisation: 'Join or create an organisation first.',
  module_off: 'Tracker sync is not switched on for your organisation.',
  not_allowed: 'Only the account owner or a PMO admin can manage tracker connections.',
  not_allowed_project: 'Only the project manager (or a PMO admin) can change this project\'s tracker link.',
  not_found: 'This item could not be found, or you cannot see it.',
  name_invalid: 'Enter a name of up to 120 characters.',
  name_taken: 'Another connection already has this name.',
  provider_invalid: 'Choose Jira Cloud or Azure DevOps.',
  provider_no_sign_in: 'Azure DevOps connects with a personal access token, not a sign-in.',
  site_url_invalid: 'Enter the Azure DevOps address, for example https://dev.azure.com/example-org.',
  site_already_connected: 'This Jira site is already connected for your organisation.',
  state_invalid: 'The sign-in link is not valid any more. Start again from Tracker sync.',
  token_missing: 'The tracker did not return a sign-in. Start again.',
  token_invalid: 'Paste the whole personal access token.',
  pat_expiry_invalid: 'Enter the token\'s expiry date (today or later).',
  no_jira_site: 'This Atlassian account cannot reach a Jira site.',
  connection_unknown: 'Choose one of your tracker connections.',
  connection_not_ready: 'The connection is not connected. Fix it on Integrations & Security › Tracker sync first.',
  connection_removed: 'This tracker connection was removed.',
  not_paused: 'The connection is not paused.',
  target_unknown: 'Choose a project from the tracker. If it is missing, use Refresh projects.',
  link_has_items: 'Tasks are still linked to the current tracker project. Unlink the project first, then link the new one.',
  not_linked: 'This project is not linked to a tracker.',
  nothing_chosen: 'Choose at least one task to send.',
  too_many_tasks: 'Send up to 500 tasks at a time.',
  status_unknown: 'Choose one of the Nidus statuses.',
  not_failed: 'Only a failed send can be sent again.',
  value_invalid: 'Check the values entered.',
  tracker_refused_sign_in: 'The tracker refused the sign-in or token.',
  tracker_unavailable: 'The tracker is not answering just now. Try again in a few minutes.',
  tracker_refused: 'The tracker refused the request.',
}

export function reasonText(reason) {
  return REASON_TEXT[reason] || 'Something went wrong. Please try again.'
}

/** Throws a plain Error for { ok: false } answers; returns the answer otherwise. */
export function unwrap(result) {
  if (result && result.ok === false) {
    const message = result.error && /^tracker_/.test(result.reason || '') ? `${reasonText(result.reason)} ${result.error}` : reasonText(result.reason)
    throw Object.assign(new Error(message), { reason: result.reason, result })
  }
  return result
}

/** The database guard on tracker-owned task fields raises "TRACKER_MANAGED: …"; answers the sentence, or null. */
export function trackerGuardText(error) {
  const text = String(error?.message || error || '')
  const m = text.match(/TRACKER_MANAGED:\s*(.+)$/s)
  return m ? m[1].trim() : null
}

async function rpc(db, fn, args = {}) {
  const { data, error } = await withTimeout(db.rpc(fn, args), RPC_TIMEOUT_MS, `${fn} took too long`)
  if (error) throw Object.assign(new Error(trackerGuardText(error) || error.message || 'Request failed'), { code: error.code, details: error })
  return unwrap(data)
}

// ── Organisation connections (Platform / Planner) ────────────────────────────
export const getConnections = (db) => rpc(db, 'ts_connections')
export const createConnection = (db, { name, provider, siteUrl = null }) =>
  rpc(db, 'ts_connection_create', { p_name: name, p_provider: provider, p_site_url: siteUrl || null })
export const renameConnection = (db, id, name) => rpc(db, 'ts_connection_rename', { p_connection: id, p_name: name })
export const setPaused = (db, id, paused) => rpc(db, 'ts_connection_set_paused', { p_connection: id, p_paused: !!paused })
export const removeConnection = (db, id) => rpc(db, 'ts_connection_remove', { p_connection: id })
export const syncNow = (db, id) => rpc(db, 'ts_sync_now', { p_connection: id })

async function connectCall(db, body) {
  const { data, error } = await withTimeout(db.functions.invoke('tracker-connect', { body }), RPC_TIMEOUT_MS, 'tracker-connect took too long')
  if (error) {
    let payload = null
    try { payload = await error.context?.json?.() } catch { payload = null }
    if (payload?.reason) unwrap({ ok: false, reason: payload.reason, error: payload.error })
    throw new Error(error.message || 'Request failed')
  }
  return unwrap(data)
}
export const startJiraSignIn = (db, connectionId, app = 'platform') => connectCall(db, { action: 'start', connection_id: connectionId, app })
export const finishJiraSignIn = (db, code, state, app = 'platform') => connectCall(db, { action: 'callback', code, state, app })
export const savePat = (db, connectionId, token, expiresOn) => connectCall(db, { action: 'pat', connection_id: connectionId, token, expires_on: expiresOn })
export const refreshTargets = (db, connectionId, projectId = null) =>
  connectCall(db, { action: 'targets', connection_id: connectionId, project_id: projectId || null })

// ── Project page ─────────────────────────────────────────────────────────────
export const getMyProjects = async (db) => (await rpc(db, 'ts_my_projects'))?.projects || []
export const getOverview = (db, projectId) => rpc(db, 'ts_project_overview', { p_project: projectId })
export const getTargets = (db, projectId, connectionId) => rpc(db, 'ts_targets', { p_project: projectId, p_connection: connectionId })
export const linkProject = (db, projectId, { connectionId, targetProjectId, itemType = null, areaPath = null, halfStepOn = true }) =>
  rpc(db, 'ts_link_project', {
    p_project: projectId, p_connection: connectionId, p_target_project_id: targetProjectId,
    p_item_type: itemType || null, p_area_path: areaPath || null, p_half_step_on: !!halfStepOn,
  })
export const unlinkProject = (db, projectId) => rpc(db, 'ts_unlink_project', { p_project: projectId })
export const saveStatusMap = (db, projectId, rows) => rpc(db, 'ts_set_status_map', { p_project: projectId, p_rows: rows })
export const getSendCandidates = (db, projectId) => rpc(db, 'ts_send_candidates', { p_project: projectId })
export const sendTasks = (db, projectId, taskIds) => rpc(db, 'ts_send_tasks', { p_project: projectId, p_task_ids: taskIds })
export const getLog = (db, projectId) => rpc(db, 'ts_log_list', { p_project: projectId })

// ── Task page / grid ─────────────────────────────────────────────────────────
export const getTaskState = (db, taskId) => rpc(db, 'ts_task_state', { p_task: taskId })
export const getProjectTaskLinks = (db, projectId) => rpc(db, 'ts_project_task_links', { p_project: projectId })
export const unlinkTask = (db, taskId) => rpc(db, 'ts_unlink_task', { p_task: taskId })
export const sendAgain = (db, taskId) => rpc(db, 'ts_send_again', { p_task: taskId })

// ── Simulator practice board (T9) ────────────────────────────────────────────
export const getPracticeBoard = (db, projectId) => rpc(db, 'ts_practice_board', { p_project: projectId })
export const changePracticeItem = (db, itemId, change) => rpc(db, 'ts_practice_change', { p_item: itemId, p_change: change })
export const busyWeek = (db, projectId) => rpc(db, 'ts_practice_busy_week', { p_project: projectId })

// ── Labels ───────────────────────────────────────────────────────────────────
export const PROVIDER_LABELS = { jira_cloud: 'Jira Cloud', azure_devops: 'Azure DevOps', practice: 'Practice tracker' }
export const CONNECTION_STATUS = {
  pending: 'Not connected yet', connected: 'Connected', needs_attention: 'Needs attention', needs_token: 'Needs a new token',
  paused: 'Paused', removed: 'Removed',
}
export const CONNECTION_TONES = { pending: 'amber', connected: 'green', needs_attention: 'red', needs_token: 'red', paused: 'grey', removed: 'grey' }
export const HOOK_STATE = { none: 'Not set up', waiting: 'Being set up', active: 'Live updates on', backup_only: 'Backup check only' }
export const GROUP_LABELS = { todo: 'To do', doing: 'In progress', done: 'Done' }
export const COLUMN_LABELS = GROUP_LABELS
export const SEND_STATE = { idle: 'Sent', waiting: 'Waiting to send', failed: 'Failed' }
export const NOT_SENDABLE = { milestone: 'Milestone', has_subtasks: 'Has sub-tasks', task_missing: 'Removed', already_linked: 'Already linked' }
export const DIRECTION = { out: 'To tracker', in: 'From tracker' }
export const FIELD_LABELS = {
  name: 'Name', start: 'Start', finish: 'Finish', status: 'Status', percentage_complete: '% complete', actual_start: 'Actual start',
  actual_finish: 'Actual finish', assignee: 'Assignee', assignee_matched_by: 'Matched by', comment: 'Comment',
}

export const providerLabel = (p) => PROVIDER_LABELS[p] || p || '—'

/** The state of one task's link as a short label and tone (task page chip, grid column, send picker). */
export function linkLabel(link) {
  if (!link) return null
  if (link.send_state === 'failed') return { label: 'Send failed', tone: 'red' }
  if (link.state === 'pending' || link.link_state === 'pending') return { label: 'Waiting to send', tone: 'amber' }
  if (link.differs === true || (link.differs && typeof link.differs === 'object' && Object.keys(link.differs).length)) {
    return { label: 'Differs in tracker', tone: 'amber' }
  }
  if (link.send_state === 'waiting') return { label: 'Waiting to send', tone: 'amber' }
  return { label: 'Linked', tone: 'green' }
}

/** A log row's changes as readable text: "Status: In Progress · % complete: 50". */
export function changesText(changes) {
  if (!changes || typeof changes !== 'object') return ''
  const parts = []
  for (const [k, v] of Object.entries(changes)) {
    if (k === 'differs_in_tracker' && v && typeof v === 'object') {
      parts.push(`Differs in tracker — ${Object.entries(v).map(([f, x]) => `${FIELD_LABELS[f] || f}: ${x || '(blank)'}`).join(', ')}`)
      continue
    }
    if (v === null || v === undefined || typeof v === 'object') continue
    parts.push(`${FIELD_LABELS[k] || k}: ${v === '' ? '(blank)' : v}`)
  }
  return parts.join(' · ')
}

/** What the "differs in tracker" note on a task says: [{ field, label, tracker, nidus }]. */
export function differsRows(differs, sent) {
  const map = { name: 'name', start: 'start', finish: 'finish' }
  return Object.entries(differs || {}).map(([field, tracker]) => ({
    field, label: FIELD_LABELS[field] || field, tracker: tracker || '', nidus: sent?.[map[field]] ?? '',
  }))
}

/** Candidate tasks grouped for the send picker: sendable first (no link yet), then the rest with a reason. */
export function splitCandidates(tasks) {
  const sendable = []
  const other = []
  for (const t of tasks || []) {
    if (!t.not_sendable && !t.link_state) sendable.push(t)
    else other.push({ ...t, why: t.link_state ? (linkLabel(t)?.label || 'Linked') : (NOT_SENDABLE[t.not_sendable] || t.not_sendable) })
  }
  return { sendable, other }
}

/** The tracker's lists filtered for the link form. */
export function targetOptions(targets, kind, parentId = null) {
  return (targets || [])
    .filter((t) => t.kind === kind && (parentId == null || t.parent_id === parentId || t.parent_id === ''))
    .map((t) => ({ value: t.id, label: t.kind === 'project' && t.extra?.key && t.extra.key !== t.name ? `${t.extra.key} — ${t.name}` : t.name }))
}

/** Only the status-map rows whose Nidus status changed: [{ tracker_status_id, nidus_status_id }]. */
export function statusMapChanges(before, after) {
  const old = new Map((before || []).map((r) => [r.tracker_status_id, r.nidus_status_id]))
  return (after || []).filter((r) => old.get(r.tracker_status_id) !== r.nidus_status_id)
    .map((r) => ({ tracker_status_id: r.tracker_status_id, nidus_status_id: r.nidus_status_id }))
}

/** Page paths per app. */
export function projectPagePath(app, projectKey = null, tab = null) {
  const base = app === 'simulator' ? '/simulator/practice-tracker-sync' : app === 'planner' ? '/app/schedule/tracker-sync' : '/pm/tracker-sync'
  const q = new URLSearchParams()
  if (projectKey) q.set('projectId', projectKey)
  if (tab) q.set('tab', tab)
  const s = q.toString()
  return s ? `${base}?${s}` : base
}
export function connectionsPath(app) {
  return app === 'planner' ? '/app/settings/integrations/tracker-sync' : '/platform/organisation/integrations/tracker-sync'
}

/** T8: integration catalogue codes that now mean Tracker sync. Answers the connections page, or null for other codes. */
export const TRACKER_CATALOGUE_CODES = ['jira', 'jira_cloud', 'azure_devops', 'azure_boards']
export function trackerCatalogueTarget(code, app = 'platform') {
  return TRACKER_CATALOGUE_CODES.includes(String(code || '').toLowerCase()) ? connectionsPath(app) : null
}
