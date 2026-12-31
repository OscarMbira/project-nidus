/**
 * v1369 — Offline field capture: field-level change and clash helpers (F5). Pure.
 *
 * A change carries `base` (the values the phone started from) and `values` (what the person set), in the shape
 *   { title?, description?, status?, field_values: { key: value } }
 * The server compares base with its current values field by field: equal → the person's value is saved,
 * different → a clash for that field. These helpers build the minimal change and resolve a clash the same way.
 */

export const TOP_FIELDS = ['title', 'description', 'status']

/** Empty, null and "" are the same value; objects compare by content. */
export function normalise(v) {
  if (v === undefined || v === null || v === '') return null
  return v
}

export function sameValue(a, b) {
  const x = normalise(a)
  const y = normalise(b)
  if (x === null || y === null) return x === y
  if (typeof x === 'number' || typeof y === 'number') {
    const nx = Number(x)
    const ny = Number(y)
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) return nx === ny
  }
  if (typeof x !== 'object' || typeof y !== 'object') return String(x) === String(y)
  return stableJson(x) === stableJson(y)
}

function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}

/**
 * Only the fields the person changed, with their base values.
 * @returns {{ base: object, values: object, changed: string[] }} changed = keys like 'title' or 'field_values.x'
 */
export function changedValues(original = {}, edited = {}) {
  const base = { field_values: {} }
  const values = { field_values: {} }
  const changed = []
  TOP_FIELDS.forEach((k) => {
    if (k in edited && !sameValue(original[k], edited[k])) {
      base[k] = original[k] ?? null
      values[k] = edited[k] ?? null
      changed.push(k)
    }
  })
  const of = original.field_values || {}
  const ef = edited.field_values || {}
  Object.keys(ef).forEach((k) => {
    if (!sameValue(of[k], ef[k])) {
      base.field_values[k] = of[k] ?? null
      values.field_values[k] = ef[k] ?? null
      changed.push(`field_values.${k}`)
    }
  })
  return { base, values, changed }
}

/** Reads 'title' or 'field_values.x' from a values object. */
export function readPath(obj, path) {
  if (!obj) return undefined
  if (path.startsWith('field_values.')) return (obj.field_values || {})[path.slice('field_values.'.length)]
  return obj[path]
}

function writePath(obj, path, value) {
  if (path.startsWith('field_values.')) {
    obj.field_values = { ...(obj.field_values || {}), [path.slice('field_values.'.length)]: value }
  } else {
    obj[path] = value
  }
}

/**
 * Resolves a clash (F5): for each clashing field the person chose 'mine', 'theirs' or typed a value.
 * The new change is based on the server's current values, so the server saves it unless the field changed again.
 * Choosing 'theirs' drops the field from the change. The value not chosen is kept in `resolved` (history).
 * @param {object} item queued change with item.clashes = [{ field, server, mine }]
 * @param {Record<string, 'mine'|'theirs'|{ value: any }>} choices
 */
export function resolveClash(item, choices = {}) {
  const base = JSON.parse(JSON.stringify(item.base || { field_values: {} }))
  const values = JSON.parse(JSON.stringify(item.values || { field_values: {} }))
  const resolved = []
  ;(item.clashes || []).forEach((c) => {
    const choice = choices[c.field] ?? 'mine'
    let chosen
    if (choice === 'theirs') chosen = c.server
    else if (choice && typeof choice === 'object' && 'value' in choice) chosen = choice.value
    else chosen = c.mine
    const notChosen = sameValue(chosen, c.server) ? c.mine : c.server
    resolved.push({ field: c.field, server: c.server ?? null, mine: c.mine ?? null, chosen: chosen ?? null, not_chosen: notChosen ?? null })
    writePath(base, c.field, c.server ?? null)
    writePath(values, c.field, chosen ?? null)
  })
  return { ...item, base, values, resolved, clashes: [], state: 'waiting', reason: null, message: null }
}

/** Human label for a field path, from the register's fields. */
export function fieldLabel(path, fields = []) {
  if (path === 'title') return 'Title'
  if (path === 'description') return 'Description'
  if (path === 'status') return 'Status'
  if (path === 'status_id') return 'Status'
  if (path === 'percentage_complete') return '% complete'
  const key = path.startsWith('field_values.') ? path.slice('field_values.'.length) : path
  return fields.find((f) => f.field_key === key)?.field_label || key
}
