/**
 * v1369 — Offline field capture: the phone's storage cap (F6). Pure.
 *
 * The engine counts what it stores itself (packs and queued changes as JSON, photo blobs by size) against the
 * organisation's cap: a warning at 80 %, and at 100 % no new photos until the phone has synced.
 */

export const WARN_AT = 0.8

export function jsonBytes(value) {
  if (value === undefined || value === null) return 0
  try {
    return new globalThis.TextEncoder().encode(JSON.stringify(value)).length
  } catch {
    return String(JSON.stringify(value) || '').length
  }
}

/** Bytes used by packs, queued changes and photos. */
export function usedBytes({ packs = [], items = [], photos = [] } = {}) {
  const p = packs.reduce((n, x) => n + jsonBytes(x), 0)
  const i = items.reduce((n, x) => n + jsonBytes(x), 0)
  const f = photos.reduce((n, x) => n + (x?.bytes || x?.blob?.size || 0), 0)
  return { packs: p, items: i, photos: f, total: p + i + f }
}

/** 'ok' | 'warn' | 'full' */
export function budgetLevel(used, capMb) {
  const cap = Math.max(1, Number(capMb) || 500) * 1024 * 1024
  const ratio = used / cap
  if (ratio >= 1) return 'full'
  if (ratio >= WARN_AT) return 'warn'
  return 'ok'
}

export function budgetPercent(used, capMb) {
  const cap = Math.max(1, Number(capMb) || 500) * 1024 * 1024
  return Math.min(100, Math.round((used / cap) * 100))
}

export function formatBytes(n) {
  const v = Number(n) || 0
  if (v < 1024) return `${v} B`
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(0)} KB`
  if (v < 1024 * 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(1)} MB`
  return `${(v / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

/** Days since a time, or Infinity when unknown. */
export function daysSince(iso, now = Date.now()) {
  if (!iso) return Infinity
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return Infinity
  return (now - t) / 86400000
}

/** Offline data unused for longer than the clear-after days is wiped on app start (F6). */
export function shouldClear(lastSignInIso, clearAfterDays, now = Date.now()) {
  if (!lastSignInIso) return false
  return daysSince(lastSignInIso, now) > (Number(clearAfterDays) || 30)
}

/** Records kept in a pack: still open, or changed within the window (the server applies the same rule). */
const CLOSED = ['closed', 'completed', 'complete', 'done', 'resolved', 'cancelled', 'rejected', 'archived', 'verified']
export function inPackWindow(record, windowDays, now = Date.now()) {
  const open = !CLOSED.includes(String(record?.status || '').toLowerCase())
  return open || daysSince(record?.updated_at, now) <= (Number(windowDays) || 90)
}
