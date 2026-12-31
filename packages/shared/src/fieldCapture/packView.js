/**
 * v1369 — Offline field capture: what the phone shows for a project = its pack plus the changes still queued. Pure.
 */

/** Records of one register: pack records with queued edits applied, plus queued new records first. */
export function registerRecords(pack, items, registerId) {
  if (!pack) return []
  const queued = (items || []).filter((i) => i.project_id === pack.project?.id && i.state !== 'sent')
  const edits = new Map()
  queued.filter((i) => i.kind === 'register_edit').forEach((i) => {
    const prev = edits.get(i.record_id) || []
    edits.set(i.record_id, [...prev, i])
  })
  const created = queued
    .filter((i) => i.kind === 'register_create' && i.register_id === registerId)
    .map((i) => ({
      id: i.record_id,
      register_id: i.register_id,
      display_id: null,
      title: i.values.title,
      description: i.values.description,
      status: i.values.status,
      field_values: i.values.field_values || {},
      updated_at: i.created_at,
      created_at: i.created_at,
      pending: i.state,
      client_id: i.client_id,
    }))
  const fromPack = (pack.records || [])
    .filter((r) => r.register_id === registerId)
    .map((r) => overlay(r, edits.get(r.id)))
  return [...created, ...fromPack]
}

function overlay(record, edits) {
  if (!edits || edits.length === 0) return record
  let out = { ...record, field_values: { ...(record.field_values || {}) } }
  edits.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).forEach((e) => {
    ;['title', 'description', 'status'].forEach((k) => { if (e.values && k in e.values) out[k] = e.values[k] })
    out.field_values = { ...out.field_values, ...(e.values?.field_values || {}) }
    out.pending = e.state
  })
  return out
}

/** One record by id (queued new record or pack record with edits). */
export function findRecord(pack, items, recordId) {
  if (!pack) return null
  for (const reg of pack.registers || []) {
    const hit = registerRecords(pack, items, reg.id).find((r) => r.id === recordId)
    if (hit) return { record: hit, register: reg }
  }
  return null
}

/** My open tasks with queued updates applied. */
export function packTasks(pack, items) {
  if (!pack) return []
  const updates = (items || []).filter((i) => i.kind === 'task_update' && i.project_id === pack.project?.id && i.state !== 'sent')
  return (pack.tasks || []).map((t) => {
    const mine = updates.filter((u) => u.task_id === t.id)
    if (mine.length === 0) return t
    const last = mine.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    let out = { ...t }
    last.forEach((u) => { out = { ...out, ...u.values, pending: u.state } })
    return out
  })
}

export function statusLabel(register, key) {
  const wf = Array.isArray(register?.status_workflow) ? register.status_workflow : []
  return wf.find((s) => s.key === key)?.label || key || ''
}
