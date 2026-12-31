/**
 * v1369 — Offline field capture: server calls (SQL v1713). Every call takes the app's database client
 * (useAppConfig().db: platformDb for Platform and Planner, simDb for the Simulator); the same function names exist
 * in both schemas.
 */

import { withTimeout } from '../utils/asyncUtils.js'

export const PHOTO_BUCKET = 'field-capture-photos'
// A call that hangs (e.g. one started just as the signal returned) must not block syncing until the page reloads.
// A timeout counts as a busy server (408): items stay waiting and are resent, which is safe because every change
// carries its own client id and every photo its own path.
const RPC_TIMEOUT_MS = 45000
const UPLOAD_TIMEOUT_MS = 90000

async function limited(promise, ms, what) {
  try {
    return await withTimeout(promise, ms, `${what} took too long`)
  } catch (err) {
    if (/took too long$/.test(String(err?.message))) throw Object.assign(err, { status: 408 })
    throw err
  }
}

async function rpc(db, fn, args, ms = RPC_TIMEOUT_MS) {
  const { data, error } = await limited(db.rpc(fn, args), ms, fn)
  if (error) throw Object.assign(new Error(error.message || 'Request failed'), { code: error.code, details: error })
  return data
}

export const getConfig = (db) => rpc(db, 'field_capture_config', {}, 20000)
export const getProjectChoices = async (db) => (await rpc(db, 'field_capture_project_choices', {})) || []
export const setOfflineProject = (db, projectRef, on) => rpc(db, 'field_capture_set_offline_project', { p_project: projectRef, p_on: !!on })
export const getPack = (db, projectRef) => rpc(db, 'field_capture_pack', { p_project: projectRef })
export const applyChanges = (db, items) => rpc(db, 'field_capture_apply', { p_items: items })
export const getRecordHistory = (db, kind, recordId) => rpc(db, 'field_capture_record_history', { p_kind: kind, p_record: recordId })
export const getDeviceList = async (db) => (await rpc(db, 'field_capture_device_list', {}))?.rows || []
export const getSettings = (db) => rpc(db, 'field_capture_settings_get', {})
export const setSettings = (db, settings, inherit = false) => rpc(db, 'field_capture_settings_set', { p_settings: settings, p_inherit: !!inherit })
export const getRegisterSettings = async (db) => (await rpc(db, 'field_capture_register_settings_list', {}))?.rows || []
export const setRegisterSettings = (db, registerKey, worksOffline, recordLocation, inherit = false) =>
  rpc(db, 'field_capture_register_settings_set', {
    p_register_key: registerKey,
    p_works_offline: !!worksOffline,
    p_record_location: !!recordLocation,
    p_inherit: !!inherit,
  })
export const practiceClash = (db, recordId, field) => rpc(db, 'field_capture_practice_clash', { p_record: recordId, p_field: field || null })

export function reportStatus(db, { app, deviceId, deviceLabel, waiting, attention, oldest, packBytes }) {
  return rpc(db, 'field_capture_report_status', {
    p_app: app,
    p_device: deviceId,
    p_label: deviceLabel || null,
    p_waiting: waiting || 0,
    p_attention: attention || 0,
    p_oldest: oldest || null,
    p_pack_bytes: Math.round(packBytes || 0),
  })
}

/**
 * Uploads one photo. Each photo has its own id and path, so a plain insert is used (an upsert also needs the read
 * and update checks and is several times slower). "Already exists" means an earlier, dropped-looking upload got
 * through, so it counts as sent.
 */
export async function uploadPhoto(db, path, blob) {
  const { error } = await limited(db.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false }), UPLOAD_TIMEOUT_MS, 'Photo upload')
  if (!error) return true
  const status = Number(error.statusCode || error.status) || 0
  if (status === 409 || /already exists|duplicate/i.test(String(error.message || error.error || ''))) return true
  throw Object.assign(new Error(error.message || 'Upload failed'), { status, details: error })
}

export async function signedPhotoUrl(db, path, seconds = 3600) {
  const { data, error } = await db.storage.from(PHOTO_BUCKET).createSignedUrl(path, seconds)
  if (error) return null
  return data?.signedUrl || null
}

/** A busy or timed-out server (5xx, 408, 429): the item stays waiting and goes again on the next sync. */
export function isTransientError(err) {
  if (isNetworkError(err)) return true
  const status = Number(err?.status ?? err?.details?.statusCode) || 0
  return status >= 500 || status === 408 || status === 429
}

/** Network failures leave items waiting; everything else is an answer from the server. */
export function isNetworkError(err) {
  if (!err) return false
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const msg = String(err.message || err).toLowerCase()
  return msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('network request failed')
    || msg.includes('load failed') || err.status === 0 || err.code === 'ECONNRESET'
}
