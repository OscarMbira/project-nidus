/**
 * v1369 — Offline field capture: queued changes (the outbox). Pure builders and summaries.
 *
 * Item kinds: register_create, register_edit, task_update (sent to field_capture_apply) and photo (uploaded to
 * the field-capture-photos bucket). States: waiting → sending → sent, or attention (a clash or an error).
 */
import { changedValues } from './mergeFields.js'

export const STATES = ['waiting', 'sending', 'sent', 'attention']
export const RECORD_KINDS = ['register_create', 'register_edit', 'task_update']

export function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // RFC 4122 v4 fallback.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

/** Path of a photo in the bucket (SQL v1712): <platform|simulator>/<project>/<photo>.jpg. Planner uses platform. */
export function photoPath(app, projectId, photoId) {
  return `${app === 'simulator' ? 'simulator' : 'platform'}/${projectId}/${photoId}.jpg`
}

function common({ capturedAt, location, deviceLabel, projectId, label }) {
  return {
    client_id: newId(),
    state: 'waiting',
    reason: null,
    message: null,
    created_at: new Date().toISOString(),
    captured_at: capturedAt || new Date().toISOString(),
    location: location || null,
    device_label: deviceLabel || null,
    project_id: projectId,
    label: label || null,
  }
}

/** A new register record made on the phone. The record id is made here, so photos and retries can refer to it. */
export function makeRegisterCreate({ register, projectId, values, capturedAt, location, deviceLabel, recordId }) {
  return {
    ...common({ capturedAt, location, deviceLabel, projectId, label: values?.title }),
    kind: 'register_create',
    record_id: recordId || newId(),
    register_id: register.id,
    is_system: register.is_system ?? null,
    register_label: register.label,
    values: {
      title: values?.title || '',
      description: values?.description || null,
      status: values?.status || null,
      field_values: values?.field_values || {},
    },
  }
}

/** An edit of a record from the pack: only the changed fields, with the values the phone started from. */
export function makeRegisterEdit({ record, register, projectId, edited, capturedAt, location, deviceLabel }) {
  const { base, values, changed } = changedValues(record, edited)
  if (changed.length === 0) return null
  return {
    ...common({ capturedAt, location, deviceLabel, projectId, label: edited?.title || record.title }),
    kind: 'register_edit',
    record_id: record.id,
    register_id: record.register_id,
    register_label: register?.label || null,
    display_id: record.display_id || null,
    base_updated_at: record.updated_at || null,
    base,
    values,
  }
}

/** My task: status and % complete, plus an optional note with photos (F8). */
export function makeTaskUpdate({ task, projectId, statusId, percentComplete, note, photos, capturedAt, location, deviceLabel }) {
  const base = {}
  const values = {}
  if (statusId !== undefined && statusId !== task.status_id) {
    base.status_id = task.status_id ?? null
    values.status_id = statusId
  }
  if (percentComplete !== undefined && percentComplete !== null && Number(percentComplete) !== Number(task.percentage_complete ?? 0)) {
    base.percentage_complete = task.percentage_complete ?? null
    values.percentage_complete = Number(percentComplete)
  }
  const hasNote = Boolean(note && String(note).trim()) || (photos && photos.length > 0)
  if (Object.keys(values).length === 0 && !hasNote) return null
  return {
    ...common({ capturedAt, location, deviceLabel, projectId, label: task.task_name }),
    kind: 'task_update',
    task_id: task.id,
    base_updated_at: task.updated_at || null,
    base,
    values,
    note: note ? String(note).trim() : null,
    photos: photos || [],
  }
}

/** One photo upload (the blob lives in the photos store under the same id). */
export function makePhotoItem({ photoId, path, projectId, bytes, recordLabel }) {
  return {
    client_id: photoId,
    kind: 'photo',
    state: 'waiting',
    reason: null,
    message: null,
    created_at: new Date().toISOString(),
    project_id: projectId,
    path,
    bytes: bytes || 0,
    label: recordLabel ? `Photo — ${recordLabel}` : 'Photo',
  }
}

/** The part of an item the server needs. */
export function toApplyPayload(item) {
  const { state, reason, message, created_at, label, register_label, sent_at, clashes, server_updated_at, attempts, ...rest } = item
  return rest
}

/** Counts for the badge, the Sync page and the device report (F6, F7). */
export function summariseOutbox(items = []) {
  let waiting = 0
  let attention = 0
  let sent = 0
  let photosWaiting = 0
  let oldest = null
  items.forEach((i) => {
    if (i.state === 'sent') { sent += 1; return }
    if (i.state === 'attention') attention += 1
    else waiting += 1
    if (i.kind === 'photo' && i.state !== 'attention') photosWaiting += 1
    if (!oldest || i.created_at < oldest) oldest = i.created_at
  })
  return { waiting, attention, sent, photosWaiting, unsynced: waiting + attention, oldest }
}

/** The item after the server's answer for it. */
export function applyResult(item, result) {
  if (!result) return { ...item, state: 'waiting' }
  if (result.result === 'clash') {
    return {
      ...item,
      state: 'attention',
      reason: 'clash',
      message: 'Someone else changed the same field. Choose which value to keep.',
      clashes: result.clashes || [],
      server_updated_at: result.server_updated_at || null,
    }
  }
  if (result.result === 'error') {
    return { ...item, state: 'attention', reason: 'error', message: result.message || 'The change could not be saved.' }
  }
  return {
    ...item,
    state: 'sent',
    reason: null,
    message: result.result === 'merged' ? 'Merged with changes made by someone else to other fields.' : null,
    display_id: result.display_id || item.display_id || null,
    sent_at: new Date().toISOString(),
    result: result.result,
  }
}

export const STATE_LABELS = {
  waiting: 'Waiting to sync',
  sending: 'Sending',
  sent: 'Sent',
  attention: 'Needs attention',
}

export const KIND_LABELS = {
  register_create: 'New record',
  register_edit: 'Record change',
  task_update: 'Task update',
  photo: 'Photo',
}

/** Sent items older than this are removed from the list. */
export const SENT_KEEP_DAYS = 7

export function isPrunable(item, now = Date.now()) {
  return item.state === 'sent' && item.sent_at && now - new Date(item.sent_at).getTime() > SENT_KEEP_DAYS * 86400000
}
