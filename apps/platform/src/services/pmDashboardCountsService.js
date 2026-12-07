/**
 * The Platform PM dashboard's figures for one project in one request (v1360 F77, SQL v1683).
 *
 * The health summary widget and the stat cards widget used to send 13 separate requests between
 * them at sign-in. `public.pm_dashboard_counts(project)` returns the same figures, with the same
 * filters, under the caller's own row-level rules. Both widgets ask at the same moment, so they
 * share one request; the answer is kept for 10 seconds.
 *
 * `null` means the function is not installed yet (or failed): callers then use their separate
 * reads as before.
 */
import { platformDb } from './supabase/supabaseClient'

const KEEP_MS = 10 * 1000
const _entries = new Map()

/**
 * @param {string} projectId
 * @returns {Promise<object|null>}
 */
export function loadPmDashboardCounts(projectId) {
  if (!projectId) return Promise.resolve(null)
  const hit = _entries.get(projectId)
  if (hit && (hit.pending || Date.now() - hit.at < KEEP_MS)) return hit.promise

  const entry = { pending: true, at: 0, promise: null }
  entry.promise = platformDb
    .rpc('pm_dashboard_counts', { p_project_id: projectId })
    .then(({ data, error }) => (!error && data && typeof data === 'object' && data.project_id === projectId ? data : null))
    .catch(() => null)
    .then((counts) => {
      if (_entries.get(projectId) === entry) {
        if (counts) Object.assign(entry, { pending: false, at: Date.now() })
        else _entries.delete(projectId)
      }
      return counts
    })
  _entries.set(projectId, entry)
  return entry.promise
}

/** Forget kept answers (tests; after a save that changes a dashboard figure, if ever needed). */
export function clearPmDashboardCounts() {
  _entries.clear()
}

/** A count from the answer as a number (0 when missing). */
export function countOf(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}
