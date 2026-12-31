/**
 * v1371 — Client and donor portal with evidence: team server calls (SQL v1726). Every call takes the app's database
 * client (useAppConfig().db: platformDb for Platform, simDb for the Simulator); the same function names exist in both
 * schemas, except activity and organisation settings (Platform only) and the preview (Simulator only).
 * The functions answer { ok: false, reason } instead of raising; `unwrap` turns that into an Error with a plain message.
 */
import { withTimeout } from '../utils/asyncUtils.js'

const RPC_TIMEOUT_MS = 30000
export const EVIDENCE_BUCKET = 'portal-evidence'
export const MAX_FILE_BYTES = 25 * 1024 * 1024

/** Plain messages for the reasons the portal functions return (shared with the guest page). */
export const REASON_TEXT = {
  not_signed_in: 'Please sign in again.',
  not_found: 'This item could not be found. It may have been removed.',
  module_off: 'The client and donor portal is not switched on for your organisation.',
  not_allowed: 'Only the project manager or a PMO admin can do this.',
  email_invalid: 'Enter a valid email address.',
  expiry_out_of_range: 'Pick an end date within the allowed invitation length.',
  guest_limit: 'This portal already has the most active guests allowed. Revoke a guest first.',
  already_invited: 'This person already has an active invitation.',
  type_invalid: 'Choose a risk or an issue.',
  summary_required: 'Write a short summary for the guest.',
  summary_too_long: 'Keep the summary to 500 characters.',
  title_required: 'Enter a title.',
  title_too_long: 'Keep the title to 200 characters.',
  note_too_long: 'Keep the note to 2,000 characters.',
  milestone_invalid: 'Choose a milestone of this project.',
  file_invalid: 'One of the files cannot be added. Upload it again or pick another.',
  action_invalid: 'That action is not available.',
  no_files: 'Add at least one file before publishing.',
  milestone_not_achieved: 'Only a completed (Achieved) milestone can be sent for sign-off.',
  no_evidence: 'Publish evidence for this milestone before sending it for sign-off.',
  no_guests: 'Invite at least one guest before sending a milestone for sign-off.',
  already_waiting: 'This milestone is already waiting for sign-off.',
  not_waiting: 'This sign-off is no longer waiting.',
  report_invalid: 'Choose a highlight report of this project.',
  kind_invalid: 'Choose a report type.',
  link_invalid: 'This link no longer works. Ask the project manager to send you a new invitation.',
  code_expired: 'The code has run out. Ask for a new code.',
  code_wrong: 'That code is not right. Check the email and try again.',
  too_many_tries: 'Too many wrong codes. Ask for a new code.',
  visit_ended: 'Your visit has ended. Please sign in again.',
  decision_invalid: 'Choose Accept or Reject.',
  comment_required: 'A comment is required with your decision.',
  comment_too_long: 'Keep the comment to 2,000 characters.',
  already_decided: 'This milestone has already been decided.',
}

export function reasonText(reason, extra = {}) {
  if (reason === 'guest_limit' && extra.max_guests) return `This portal already has ${extra.max_guests} active guests, the most allowed. Revoke a guest first.`
  if (reason === 'expiry_out_of_range' && extra.max_days) return `Pick an end date within ${extra.max_days} days from today.`
  return REASON_TEXT[reason] || 'Something went wrong. Please try again.'
}

/** Throws a plain Error for { ok: false } answers; returns the answer otherwise. */
export function unwrap(result) {
  if (result && result.ok === false) {
    throw Object.assign(new Error(reasonText(result.reason, result)), { reason: result.reason, result })
  }
  return result
}

async function rpc(db, fn, args = {}) {
  const { data, error } = await withTimeout(db.rpc(fn, args), RPC_TIMEOUT_MS, `${fn} took too long`)
  if (error) throw Object.assign(new Error(error.message || 'Request failed'), { code: error.code, details: error })
  return unwrap(data)
}

// The portal page
export const getTeamState = (db, portalId) => rpc(db, 'portal_team_state', { p_portal: portalId })

// Guests (P2, P8, P15)
export const getGuestCandidates = async (db, portalId) => (await rpc(db, 'portal_guest_candidates', { p_portal: portalId }))?.candidates || []
export const inviteGuest = (db, portalId, { email, name = null, expiresOn = null, stakeholderId = null, contactId = null }) =>
  rpc(db, 'portal_invite_guest', { p_portal: portalId, p_email: email, p_name: name, p_expires_on: expiresOn, p_stakeholder: stakeholderId, p_contact: contactId })
export const revokeGuest = (db, guestId) => rpc(db, 'portal_revoke_guest', { p_guest: guestId })
export const renewGuest = (db, guestId, expiresOn = null) => rpc(db, 'portal_renew_guest', { p_guest: guestId, p_expires_on: expiresOn })

// Shared risks / issues (P3)
export const shareItem = (db, portalId, type, itemId, summary) =>
  rpc(db, 'portal_share_item', { p_portal: portalId, p_type: type, p_item: itemId, p_summary: summary })
export const unshareItem = (db, sharedId) => rpc(db, 'portal_unshare_item', { p_shared: sharedId })

// Evidence (P6, P10)
export const getPickableFiles = async (db, portalId) => (await rpc(db, 'portal_pickable_files', { p_portal: portalId }))?.files || []
export const getEvidence = (db, portalId, ref) => rpc(db, 'portal_evidence_get', { p_portal: portalId, p_ref: ref })
export const saveEvidence = (db, portalId, { id, milestoneId = null, title, note = null, addFiles = [], removeFileIds = [] }) =>
  rpc(db, 'portal_evidence_save', {
    p_portal: portalId, p_item: id, p_milestone: milestoneId || null, p_title: title, p_note: note,
    p_add_files: addFiles, p_remove_files: removeFileIds.length ? removeFileIds : null,
  })
export const evidenceAction = (db, itemId, action) => rpc(db, 'portal_evidence_action', { p_item: itemId, p_action: action })

// Sign-off (P4, P5)
export const sendForSignoff = (db, portalId, milestoneId) => rpc(db, 'portal_send_for_signoff', { p_portal: portalId, p_milestone: milestoneId })
export const withdrawSignoff = (db, signoffId) => rpc(db, 'portal_withdraw_signoff', { p_signoff: signoffId })
export const getMilestoneSignoff = async (db, milestoneId) => (await rpc(db, 'portal_milestone_signoff', { p_milestone: milestoneId }))?.signoff || null

// Reports (P7)
export const publishReport = (db, portalId, { kind, sourceId = null, title = null, file = null }) =>
  rpc(db, 'portal_publish_report', { p_portal: portalId, p_kind: kind, p_source: sourceId, p_title: title, p_file: file })
export const unpublishReport = (db, reportId) => rpc(db, 'portal_unpublish_report', { p_report: reportId })

// Platform only
export const getActivity = async (db, portalId) => (await rpc(db, 'portal_activity_list', { p_portal: portalId }))?.activity || []
export const getPortalSettings = (db) => rpc(db, 'portal_settings_get')
export const setPortalSettings = (db, values) => rpc(db, 'portal_settings_set', { p_values: values })

// Simulator only (P11)
export const getPreview = (db, portalId) => rpc(db, 'portal_preview', { p_portal: portalId })

/** Storage folder of an evidence item / of a portal's report files: <platform|simulator>/<project>/<item|reports>/. */
export function evidenceFolder(app, projectId, itemId) {
  return `${app === 'simulator' ? 'simulator' : 'platform'}/${projectId}/${itemId}/`
}
export function reportFolder(app, projectId) {
  return `${app === 'simulator' ? 'simulator' : 'platform'}/${projectId}/reports/`
}

/** A safe file name for Storage: letters, digits, dot, dash and underscore. */
export function safeFileName(name) {
  const base = String(name || 'file').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/-\./g, '.').replace(/^[-.]+|[-.]+$/g, '')
  return (base || 'file').slice(-120)
}

/** Uploads one file into a folder of the evidence bucket; returns the file entry for saveEvidence / publishReport. */
export async function uploadPortalFile(db, folder, file) {
  if (!file) throw new Error('Choose a file.')
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 25 MB.`)
  const path = `${folder}${Date.now().toString(36)}-${safeFileName(file.name)}`
  const { error } = await db.storage.from(EVIDENCE_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false })
  if (error) throw new Error(error.message || `${file.name} could not be uploaded.`)
  return { source: 'upload', source_id: null, bucket: EVIDENCE_BUCKET, path, name: file.name, mime_type: file.type || null, size: file.size }
}

/** A 5-minute link for a team member (Storage policies decide access). */
export async function teamFileLink(db, bucket, path, download = null) {
  const { data, error } = await db.storage.from(bucket).createSignedUrl(path, 300, download ? { download } : undefined)
  if (error || !data?.signedUrl) throw new Error(error?.message || 'The file link could not be made.')
  return data.signedUrl
}

/** Label of a sign-off for badges: Client / Donor wording from the catalogue (P5, P7). */
export function signoffLabel(signoff, wording = {}) {
  if (!signoff) return ''
  if (signoff.label && signoff.status !== 'waiting') return signoff.label
  if (signoff.status === 'accepted') return wording.accepted || 'Accepted'
  if (signoff.status === 'rejected') return wording.rejected || 'Rejected'
  if (signoff.status === 'waiting') return `Waiting for ${(wording.party || 'client').toLowerCase()}`
  if (signoff.status === 'withdrawn') return 'Withdrawn'
  return signoff.status || ''
}

/** Evidence items grouped by milestone (unlinked last), keeping each group's order. */
export function groupByMilestone(items = [], milestones = []) {
  const order = new Map(milestones.map((m, i) => [m.id, i]))
  const groups = new Map()
  items.forEach((it) => {
    const key = it.milestone_id && order.has(it.milestone_id) ? it.milestone_id : ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(it)
  })
  return [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : order.get(a) - order.get(b)))
    .map(([key, list]) => ({ milestone: milestones.find((m) => m.id === key) || null, items: list }))
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (value) => UUID_RE.test(String(value || ''))

/**
 * One portal by its name in the address (portal_slug, rule 16.3) or its id. Row-level security limits it to the
 * reader's projects. project_id is the practice project in the Simulator.
 */
export async function resolvePortal(db, key) {
  if (!key) return null
  const q = db.from('client_portal_configs').select('*').eq('is_deleted', false)
  const { data, error } = await withTimeout((isUuid(key) ? q.eq('id', key) : q.eq('portal_slug', key)).maybeSingle(), RPC_TIMEOUT_MS, 'The portal took too long')
  if (error) throw new Error(error.message || 'The portal could not be loaded.')
  if (!data) return null
  return { ...data, project_id: data.project_id ?? data.practice_project_id ?? null }
}

export async function listPortalSections(db, portalId) {
  const { data, error } = await db.from('client_portal_sections').select('*').eq('portal_id', portalId).order('sort_order', { ascending: true })
  if (error) throw new Error(error.message || 'The sections could not be loaded.')
  return data || []
}

/** Shows or hides one section (P3, P7); the row is added the first time a section is switched on. */
export async function setSectionVisible(db, portalId, existing, { key, label, sortOrder = 0 }, visible) {
  const row = (existing || []).find((s) => s.section_key === key)
  const op = row
    ? db.from('client_portal_sections').update({ is_visible: visible }).eq('id', row.id)
    : db.from('client_portal_sections').insert({ portal_id: portalId, section_key: key, section_label: label, is_visible: visible, sort_order: sortOrder })
  const { error } = await op
  if (error) throw new Error(error.message || 'The section could not be changed.')
}

/** Reasons the organisation settings function returns. */
export function settingsReasonText(reason, extra = {}) {
  const max = extra?.max
  const map = {
    invite_days_out_of_range: `Invitation length must be between 1 and ${max} days.`,
    code_minutes_out_of_range: `Code time must be between 5 and ${max} minutes.`,
    code_tries_out_of_range: `Code tries must be between 3 and ${max}.`,
    visit_hours_out_of_range: `Visit length must be between 1 and ${max} hours.`,
    max_guests_out_of_range: `Guests per portal must be between 1 and ${max}.`,
    reminder_days_out_of_range: `Reminder days must be between 1 and ${max}.`,
  }
  return map[reason] || reasonText(reason, extra)
}
