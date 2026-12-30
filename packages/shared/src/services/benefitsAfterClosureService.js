/**
 * v1368 — Benefits that survive closure (module 3, 'benefits_after_closure'): client calls and pure helpers.
 *
 * Every call takes the app's database client (platformDb for Platform, simDb for the Simulator —
 * useAppConfig().db). The same function names exist in both schemas (SQL v1706). The server checks the module,
 * the reader's access to each benefit (owner / PMO / viewer, B3) and works out due states; these helpers label,
 * count, filter and validate for display, with the same rules as the server.
 */

export const FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'annually', 'on_demand']

const FREQUENCY_LABELS = {
  weekly: 'Every week',
  monthly: 'Every month',
  quarterly: 'Every quarter',
  annually: 'Every year',
  on_demand: 'Only when asked',
}

export const DUE_STATES = ['overdue', 'due', 'review', 'due_soon', 'on_track', 'awaiting_confirmation', 'ended']

const DUE_STATE_LABELS = {
  overdue: 'Overdue',
  due: 'Due',
  review: 'Review due',
  due_soon: 'Due soon',
  on_track: 'On track',
  awaiting_confirmation: 'Awaiting confirmation',
  ended: 'Ended',
}

/** Tailwind classes per due state, light + dark (rule 28.1). */
const DUE_STATE_TONES = {
  overdue: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  due: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  review: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200',
  due_soon: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  on_track: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  awaiting_confirmation: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200',
  ended: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
}

export const END_STATUSES = ['realized', 'partially_realized', 'lost']

const STATUS_LABELS = {
  identified: 'Identified',
  planned: 'Planned',
  in_progress: 'In progress',
  realized: 'Realised',
  partially_realized: 'Partly realised',
  lost: 'Not realised',
  cancelled: 'Cancelled',
}

export const DATA_QUALITY = ['excellent', 'good', 'fair', 'poor', 'unknown']

const QUALITY_LABELS = { excellent: 'Excellent', good: 'Good', fair: 'Fair', poor: 'Poor', unknown: 'Not known' }

const EVENT_LABELS = {
  handover: 'Handed over',
  measurement: 'Measurement recorded',
  extend: 'Tracking extended',
  end_proposed: 'End of tracking proposed',
  end_confirmed: 'End of tracking confirmed',
  end_sent_back: 'Sent back to the owner',
  owner_reassigned: 'Owner changed',
  advance: 'Advanced one period (practice)',
}

const TRANSITION_LABELS = { not_started: 'Not started', in_progress: 'In progress', complete: 'Complete' }

export const frequencyLabel = (code) => FREQUENCY_LABELS[code] || FREQUENCY_LABELS.monthly
export const dueStateLabel = (code) => DUE_STATE_LABELS[code] || '—'
export const dueStateTone = (code) => DUE_STATE_TONES[code] || DUE_STATE_TONES.ended
export const benefitStatusLabel = (code) => STATUS_LABELS[code] || String(code || '—').replace(/_/g, ' ')
export const dataQualityLabel = (code) => QUALITY_LABELS[code] || '—'
export const eventLabel = (code) => EVENT_LABELS[code] || String(code || '').replace(/_/g, ' ')
export const transitionLabel = (code) => TRANSITION_LABELS[code] || '—'

// ── Dates (YYYY-MM-DD strings, calendar maths in UTC like the server's DATE type) ──

function parseDate(value) {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value))
  if (!m) return null
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
}

const pad = (n) => String(n).padStart(2, '0')
const toIso = (dt) => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`

export function addDays(value, days) {
  const p = parseDate(value)
  if (!p) return null
  return toIso(new Date(Date.UTC(p.y, p.m - 1, p.d + Number(days || 0))))
}

/** Add months, keeping the day but never past the month's end (2027-01-31 + 1 month = 2027-02-28), as Postgres does. */
export function addMonths(value, months) {
  const p = parseDate(value)
  if (!p) return null
  const total = p.y * 12 + (p.m - 1) + Number(months || 0)
  const y = Math.floor(total / 12)
  const m = total - y * 12
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return toIso(new Date(Date.UTC(y, m, Math.min(p.d, last))))
}

/** Same as public.bac_next_due: the measurement date plus one tracking period; on demand → null. */
export function nextDueDate(frequency, fromDate) {
  if (!fromDate) return null
  switch (frequency || 'monthly') {
    case 'weekly':
      return addDays(fromDate, 7)
    case 'monthly':
      return addMonths(fromDate, 1)
    case 'quarterly':
      return addMonths(fromDate, 3)
    case 'annually':
      return addMonths(fromDate, 12)
    default:
      return null
  }
}

/** Same order as public.bac_due_state (B4). */
export function dueState({ state, next_due_date, review_by_date }, today, { lead_days = 7, escalation_days = 14 } = {}) {
  if (state === 'ended') return 'ended'
  if (state === 'end_proposed') return 'awaiting_confirmation'
  if (next_due_date && today > addDays(next_due_date, escalation_days)) return 'overdue'
  if (next_due_date && today >= next_due_date) return 'due'
  if (review_by_date && today >= review_by_date) return 'review'
  if (next_due_date && today >= addDays(next_due_date, -lead_days)) return 'due_soon'
  return 'on_track'
}

// ── Lists, counts and filters (cards are clickable, rule 64) ────────────────────

export const LIST_FILTERS = ['all', 'due', 'overdue', 'awaiting', 'realised_this_year']

/** Rows that need the owner now: due, overdue or at the review-by date. */
const NEEDS_ACTION = new Set(['due', 'overdue', 'review'])

function realisedThisYear(row, year) {
  if (row?.state !== 'ended') return false
  if (!['realized', 'partially_realized'].includes(row?.benefit_status)) return false
  const when = String(row?.decided_at || '').slice(0, 4)
  return when === String(year)
}

export function filterRows(rows = [], filter, { year = new Date().getUTCFullYear() } = {}) {
  switch (filter) {
    case 'due':
      return rows.filter((r) => NEEDS_ACTION.has(r.due_state) || r.due_state === 'due_soon')
    case 'overdue':
      return rows.filter((r) => r.due_state === 'overdue')
    case 'awaiting':
      return rows.filter((r) => r.due_state === 'awaiting_confirmation')
    case 'realised_this_year':
      return rows.filter((r) => realisedThisYear(r, year))
    case 'open':
      return rows.filter((r) => r.state !== 'ended')
    default:
      return rows
  }
}

export function countRows(rows = [], opts) {
  return {
    all: rows.length,
    due: filterRows(rows, 'due', opts).length,
    overdue: filterRows(rows, 'overdue', opts).length,
    awaiting: filterRows(rows, 'awaiting', opts).length,
    realised_this_year: filterRows(rows, 'realised_this_year', opts).length,
  }
}

/** Number of the owner's benefits that need a measurement or a decision now (home card). */
export function countNeedingAction(rows = []) {
  return rows.filter((r) => NEEDS_ACTION.has(r.due_state)).length
}

/** "12,500 → 30,000 Per month" style progress text. */
export function progressText(row, format = (n) => String(n)) {
  const has = (v) => v !== null && v !== undefined && v !== ''
  const cur = has(row?.current_value) ? format(Number(row.current_value)) : '—'
  const tgt = has(row?.target_value) ? format(Number(row.target_value)) : '—'
  return `${cur} of ${tgt}${row?.unit ? ` ${row.unit}` : ''}`
}

// ── Validation (same rules as the server; '' when fine, else the message) ──────

export function validateHandoverRow(row, { today, frequency } = {}) {
  if (!row?.owner_id) return 'Choose an owner.'
  const freq = frequency || row.frequency || 'monthly'
  if (freq !== 'on_demand' && !row.next_due_date) return 'Choose the first measurement date.'
  if (!row.review_by_date) return 'Choose a review-by date.'
  if (today && row.review_by_date < today) return 'The review-by date is in the past.'
  if (freq !== 'on_demand' && row.next_due_date && row.next_due_date > row.review_by_date) {
    return 'The first measurement is after the review-by date.'
  }
  return ''
}

export function validateMeasurement({ measurement_date, measurement_value, data_quality, notes }, { today } = {}) {
  if (!measurement_date) return 'Enter the date.'
  if (today && measurement_date > today) return 'The measurement date cannot be in the future.'
  if (measurement_value === '' || measurement_value === null || measurement_value === undefined || !Number.isFinite(Number(measurement_value))) {
    return 'Enter the value as a number.'
  }
  if (data_quality && !DATA_QUALITY.includes(data_quality)) return 'Choose a data quality.'
  if (String(notes || '').length > 2000) return 'Keep the note to 2000 characters.'
  return ''
}

export function validateProposeEnd(status, note) {
  if (!END_STATUSES.includes(status)) return 'Choose the outcome.'
  const text = String(note || '').trim()
  if (!text) return 'Add a closing note.'
  if (text.length > 2000) return 'Keep the closing note to 2000 characters.'
  return ''
}

export function validateDecision(comment) {
  const text = String(comment || '').trim()
  if (!text) return 'Add a comment.'
  if (text.length > 2000) return 'Keep the comment to 2000 characters.'
  return ''
}

export function validateExtend(newDate, reason, { current, today } = {}) {
  const floor = [current, today].filter(Boolean).sort().pop()
  if (!newDate || (floor && newDate <= floor)) return 'Choose a new review-by date after the current one.'
  const text = String(reason || '').trim()
  if (!text) return 'Give a reason for extending.'
  if (text.length > 1000) return 'Keep the reason to 1000 characters.'
  return ''
}

export function validateSettings({ review_by_months, lead_days, escalation_days }) {
  const months = Number(review_by_months)
  const lead = Number(lead_days)
  const esc = Number(escalation_days)
  if (!Number.isInteger(months) || months < 1 || months > 120) return 'Review tracking after must be a whole number of months from 1 to 120.'
  if (!Number.isInteger(lead) || lead < 0 || lead > 60) return 'Remind owners before must be a whole number of days from 0 to 60.'
  if (!Number.isInteger(esc) || esc < 1 || esc > 120) return 'Tell the PMO after must be a whole number of days from 1 to 120.'
  return ''
}

/** A handover row ready to edit: keeps saved values, else sensible defaults (B2). */
export function defaultHandoverRow(benefit, { today, defaultReviewBy } = {}) {
  const freq = benefit?.frequency || 'monthly'
  return {
    benefit_id: benefit?.benefit_id,
    owner_id: benefit?.owner_id || '',
    next_due_date: benefit?.next_due_date || (freq === 'on_demand' ? '' : nextDueDate(freq, today) || ''),
    review_by_date: benefit?.review_by_date || defaultReviewBy || '',
  }
}

/**
 * B9a: what the AI summary may see — figures only (name, project, unit, values, status, dates, due state).
 * Notes, comments, owners and people are never sent.
 */
export function summaryPayload(rows = []) {
  return rows.slice(0, 60).map((r) => ({
    benefit: r.name,
    project: r.project_name,
    unit: r.unit || null,
    baseline: r.baseline_value ?? null,
    target: r.target_value ?? null,
    current: r.current_value ?? null,
    realised: r.realized_value ?? null,
    status: r.benefit_status,
    due_state: r.due_state,
    next_due: r.next_due_date || null,
    review_by: r.review_by_date || null,
    last_measured: r.last_measured_date || null,
  }))
}

// ── Paths (rule 16.1: display IDs in URLs) ──────────────────────────────────────

export function myBenefitsPath(app, filter) {
  const base = app === 'simulator' ? '/simulator/benefits/my-benefits' : '/platform/benefits/my-benefits'
  return filter && filter !== 'all' ? `${base}?filter=${encodeURIComponent(filter)}` : base
}

export function benefitPath(app, benefitRef) {
  return `${myBenefitsPath(app)}/${encodeURIComponent(benefitRef)}`
}

export function pmoPagePath(app, filter) {
  const base = app === 'simulator' ? '/simulator/pmo/oversight/benefits-after-closure' : '/pmo/oversight/benefits-after-closure'
  return filter && filter !== 'all' ? `${base}?filter=${encodeURIComponent(filter)}` : base
}

// ── Server calls ───────────────────────────────────────────────────────────────

async function call(db, fn, args) {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(error.message || 'Something went wrong. Please try again.')
  return data
}

export const getHandover = (db, projectRef) => call(db, 'benefits_after_closure_handover_list', { p_project: projectRef })

export async function saveHandover(db, projectRef, rows) {
  const clean = (rows || []).map((r) => ({
    benefit_id: r.benefit_id,
    owner_id: r.owner_id || null,
    next_due_date: r.next_due_date || null,
    review_by_date: r.review_by_date || null,
  }))
  if (clean.length === 0) throw new Error('Nothing to save.')
  return call(db, 'benefits_after_closure_handover_save', { p_project: projectRef, p_rows: clean })
}

export const getMyBenefits = (db) => call(db, 'benefits_after_closure_my_list', {}).then((d) => d || { rows: [] })
export const getBenefitsAfterClosure = (db) =>
  call(db, 'benefits_after_closure_list', {}).then((d) => d || { rows: [], incomplete_closures: [] })
export const getBenefit = (db, benefitRef) => call(db, 'benefits_after_closure_get', { p_benefit: benefitRef })

export async function recordMeasurement(db, benefitRef, values, { today } = {}) {
  const problem = validateMeasurement(values, { today })
  if (problem) throw new Error(problem)
  return call(db, 'benefits_after_closure_record', {
    p_benefit: benefitRef,
    p_date: values.measurement_date,
    p_value: Number(values.measurement_value),
    p_quality: values.data_quality || 'good',
    p_note: String(values.notes || '').trim() || null,
  })
}

export const reassignOwner = (db, benefitRef, ownerId) =>
  call(db, 'benefits_after_closure_reassign', { p_benefit: benefitRef, p_owner: ownerId })

export async function proposeEnd(db, benefitRef, status, note) {
  const problem = validateProposeEnd(status, note)
  if (problem) throw new Error(problem)
  return call(db, 'benefits_after_closure_propose_end', { p_benefit: benefitRef, p_status: status, p_note: String(note).trim() })
}

export async function decideEnd(db, benefitRef, confirm, comment) {
  const problem = validateDecision(comment)
  if (problem) throw new Error(problem)
  return call(db, 'benefits_after_closure_decide_end', { p_benefit: benefitRef, p_confirm: Boolean(confirm), p_comment: String(comment).trim() })
}

export async function extendTracking(db, benefitRef, newDate, reason, opts) {
  const problem = validateExtend(newDate, reason, opts)
  if (problem) throw new Error(problem)
  return call(db, 'benefits_after_closure_extend', { p_benefit: benefitRef, p_review_by: newDate, p_reason: String(reason).trim() })
}

/** Simulator only (B11). */
export const advancePeriod = (db, projectRef) => call(db, 'benefits_after_closure_advance', { p_project: projectRef })

export const getSettings = (db) => call(db, 'benefits_after_closure_settings_get', {})

export async function saveSettings(db, values, { inherit = false } = {}) {
  if (!inherit) {
    const problem = validateSettings(values)
    if (problem) throw new Error(problem)
  }
  return call(db, 'benefits_after_closure_settings_set', {
    p_review_by_months: inherit ? null : Number(values.review_by_months),
    p_lead_days: inherit ? null : Number(values.lead_days),
    p_escalation_days: inherit ? null : Number(values.escalation_days),
    p_inherit: Boolean(inherit),
  })
}
