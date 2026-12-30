/**
 * v1365 — Early warning (module 1, 'early_warning'): client calls and pure helpers.
 *
 * Every call takes the app's database client (platformDb for Platform / Planner, simDb for the Simulator —
 * useAppConfig().db). The same function names exist in both schemas (SQL v1691), and the server checks the
 * module, the reader's access and the organisation on every call. Levels, warnings and thresholds are
 * worked out on the server (SQL v1690); these helpers only label, count, filter and validate for display.
 */

export const LEVELS = ['at_risk', 'watch', 'on_track']

const LEVEL_LABELS = { at_risk: 'At risk', watch: 'Watch', on_track: 'On track', not_checked: 'Not checked yet' }
const RESULT_LABELS = { ...LEVEL_LABELS, not_measured: 'Not measured', off: 'Switched off', not_checked: 'Not checked yet' }

export function levelRank(level) {
  return { at_risk: 2, watch: 1, on_track: 0 }[level] ?? -1
}

export function levelLabel(level) {
  return LEVEL_LABELS[level] || LEVEL_LABELS.not_checked
}

export function resultLabel(result) {
  return RESULT_LABELS[result] || RESULT_LABELS.not_checked
}

/** Tailwind classes for a level chip (light and dark, rule 28.1). */
export function levelClasses(level) {
  switch (level) {
    case 'at_risk':
      return 'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/40 dark:text-red-200 dark:border-red-800'
    case 'watch':
      return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-800'
    case 'on_track':
      return 'bg-green-100 text-green-800 border-green-200 dark:bg-green-900/40 dark:text-green-200 dark:border-green-800'
    default:
      return 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700'
  }
}

export function formatSignalValue(value, unit) {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (Number.isNaN(n)) return String(value)
  switch (unit) {
    case 'days':
      return `${n} ${Math.abs(n) === 1 ? 'day' : 'days'}`
    case 'percent':
      return `${n}%`
    case 'ratio':
      return n.toFixed(2)
    case 'flag':
      return n > 0 ? 'Yes' : 'No'
    default:
      return String(n)
  }
}

/** Counts per level for the overview cards. */
export function countByLevel(rows = []) {
  const out = { at_risk: 0, watch: 0, on_track: 0, not_checked: 0, total: rows.length }
  for (const r of rows) {
    const key = LEVELS.includes(r.level) ? r.level : 'not_checked'
    out[key] += 1
  }
  return out
}

/** The rows behind a count card (rule 64). 'all' or anything unknown keeps every row. */
export function filterByLevel(rows = [], level) {
  if (!level || level === 'all') return rows
  if (level === 'not_checked') return rows.filter((r) => !LEVELS.includes(r.level))
  if (!LEVELS.includes(level)) return rows
  return rows.filter((r) => r.level === level)
}

/** Same checks as the server (ew_thresholds_save_impl). Returns '' when fine, else a message. */
export function validateThreshold(signal, watch, atRisk) {
  const w = watch === '' || watch === null || watch === undefined ? null : Number(watch)
  const a = atRisk === '' || atRisk === null || atRisk === undefined ? null : Number(atRisk)
  if ((w !== null && Number.isNaN(w)) || (a !== null && Number.isNaN(a))) return 'Enter a number, or leave it blank.'
  if (['count', 'percent', 'ratio'].includes(signal?.unit) && ((w !== null && w < 0) || (a !== null && a < 0))) {
    return 'Values cannot be negative.'
  }
  if (w !== null && a !== null) {
    if (signal?.comparison === 'gte' && a < w) return 'The At-risk value must be at least the Watch value.'
    if ((signal?.comparison === 'lte' || signal?.comparison === 'lt') && a > w) return 'The At-risk value must be at most the Watch value.'
  }
  return ''
}

/**
 * Rows for early_warning_thresholds_save from the form's edits: { [signal_code]: { inherit } |
 * { is_enabled, watch_value, at_risk_value } }. Only signals with an edit are sent.
 */
export function buildThresholdRows(signals = [], edits = {}) {
  const rows = []
  for (const s of signals) {
    const e = edits[s.signal_code]
    if (!e) continue
    if (e.inherit) {
      rows.push({ signal_code: s.signal_code, inherit: true })
      continue
    }
    const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v))
    rows.push({
      signal_code: s.signal_code,
      inherit: false,
      is_enabled: e.is_enabled !== false,
      watch_value: num(e.watch_value),
      at_risk_value: num(e.at_risk_value),
    })
  }
  return rows
}

/** { signal_code: [{ date, value, result }] } in date order, for the trend charts. */
export function groupTrends(points = []) {
  const out = {}
  for (const p of points) {
    ;(out[p.signal_code] ||= []).push({ date: p.measured_on, value: p.value === null ? null : Number(p.value), result: p.result })
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => String(a.date).localeCompare(String(b.date)))
  return out
}

/** Plain text for the AI "Explain" summary (open warnings only; no names beyond the project's). */
export function buildExplainFindings(summary) {
  const open = (summary?.warnings || []).filter((w) => !w.closed_on)
  const lines = [
    `Project: ${summary?.project?.name || 'project'}`,
    `Early-warning level: ${levelLabel(summary?.level)}`,
    ...open.map((w) => `- ${w.signal_label} (${levelLabel(w.level)}): ${w.reason}${w.acknowledged_at ? ' [acknowledged]' : ''}`),
  ]
  if (!open.length) lines.push('- No open warnings.')
  return lines.join('\n')
}

/** Warning detail URL: display ID in the path (rule 16.1), the project kept as ?projectId=. */
export function warningPath(basePath, warning, projectRef) {
  const id = warning?.display_id || warning?.id
  const base = `${String(basePath || '').replace(/\/$/, '')}/early-warning/${encodeURIComponent(id)}`
  return projectRef ? `${base}?projectId=${encodeURIComponent(projectRef)}` : base
}

// ── Server calls ───────────────────────────────────────────────────────────────

async function call(db, fn, args) {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(error.message || 'Something went wrong. Please try again.')
  return data
}

export const getProjectSummary = (db, projectRef) => call(db, 'early_warning_project_summary', { p_project: projectRef })
export const checkNow = (db, projectRef) => call(db, 'early_warning_check_now', { p_project: projectRef })
export const getTrends = (db, projectRef, days = 56) => call(db, 'early_warning_trends', { p_project: projectRef, p_days: days }).then((d) => d || [])
export const getWarningDetail = (db, ref) => call(db, 'early_warning_warning_detail', { p_warning: ref })
export const getThresholds = (db, scope, projectRef = null) => call(db, 'early_warning_thresholds_get', { p_scope: scope, p_project: projectRef })
export const saveThresholds = (db, scope, projectRef, rows) =>
  call(db, 'early_warning_thresholds_save', { p_scope: scope, p_project: projectRef, p_rows: rows })
export const getOverview = (db) => call(db, 'early_warning_overview', {}).then((d) => d || [])

export async function acknowledgeWarning(db, warningId, note) {
  if (!String(note || '').trim()) throw new Error('Add a note saying what is being done about this warning.')
  return call(db, 'early_warning_acknowledge', { p_warning: warningId, p_note: String(note).trim() })
}

export async function getLevels(db, projectIds = []) {
  const ids = [...new Set((projectIds || []).filter(Boolean))]
  if (!ids.length) return []
  return (await call(db, 'early_warning_levels', { p_project_ids: ids })) || []
}
