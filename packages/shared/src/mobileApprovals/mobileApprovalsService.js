/**
 * v1370 — Approvals and updates on the move: server calls (SQL v1718, v1720). Every call takes the app's database
 * client (useAppConfig().db: platformDb for Platform, simDb for the Simulator); the same function names exist in
 * both schemas, except the organisation settings change (Platform only) and the phone preview (Simulator only).
 */
import { withTimeout } from '../utils/asyncUtils.js'

const RPC_TIMEOUT_MS = 30000

async function rpc(db, fn, args = {}) {
  const { data, error } = await withTimeout(db.rpc(fn, args), RPC_TIMEOUT_MS, `${fn} took too long`)
  if (error) throw Object.assign(new Error(error.message || 'Request failed'), { code: error.code, details: error })
  return data
}

// Approvals (M1, M2, M12, M14; rule 53)
export const getInbox = (db) => rpc(db, 'mobile_approvals_inbox')
export const getItem = (db, type, ref) => rpc(db, 'mobile_approvals_item', { p_type: type, p_ref: ref })
export const decide = (db, type, ref, decision, justification) =>
  rpc(db, 'mobile_approvals_decide', { p_type: type, p_ref: ref, p_decision: decision, p_justification: justification })

// My channels, number and consent (M3, M5, M13)
export const getContact = (db) => rpc(db, 'mobile_approvals_contact_get')
export const setContact = (db, contact) => rpc(db, 'mobile_approvals_contact_set', { p: contact })
export const startNumber = (db, phone, channel) => rpc(db, 'mobile_approvals_number_start', { p_phone: phone, p_channel: channel })
export const confirmNumber = (db, code) => rpc(db, 'mobile_approvals_number_confirm', { p_code: code })
export const removeNumber = (db) => rpc(db, 'mobile_approvals_number_remove')

// Organisation settings (M5, M7, M10)
export const getSettings = (db) => rpc(db, 'mobile_approvals_settings_get')
export const setSettings = (db, settings) => rpc(db, 'mobile_approvals_settings_set', { p: settings })

// Quick updates (M8, M9)
export const getMyProjects = async (db) => (await rpc(db, 'mobile_approvals_my_projects')) || []
export const createStatusUpdate = (db, projectId, rag, note) =>
  rpc(db, 'project_status_update_create', { p_project: projectId, p_rag: rag, p_note: note })
export const listStatusUpdates = async (db, projectId) => (await rpc(db, 'project_status_update_list', { p_project: projectId })) || []
export const deleteStatusUpdate = (db, id) => rpc(db, 'project_status_update_delete', { p_id: id })
export const createQuickDraft = (db, projectId, kind, title, description) =>
  rpc(db, 'mobile_approvals_quick_draft', { p_project: projectId, p_kind: kind, p_title: title, p_description: description })

// Simulator phone preview (M13)
export const getPreview = (db) => rpc(db, 'mobile_approvals_preview_list')
export const markPreviewRead = (db, id) => rpc(db, 'mobile_approvals_preview_read', { p_id: id })

/** The latest status update of a project, as the starting point of a highlight report (M9). */
export async function getLatestStatusUpdate(db, projectId) {
  if (!projectId) return null
  try {
    const rows = await listStatusUpdates(db, projectId)
    return rows[0] || null
  } catch {
    return null // module off or no access: the report simply starts empty
  }
}
