/**
 * v1367 — Lessons to Risks (module 2, 'lessons_to_risks'): client calls and pure helpers.
 *
 * Every call takes the app's database client (platformDb for Platform, simDb for the Simulator —
 * useAppConfig().db). The same function names exist in both schemas (SQL v1700). The server finds and
 * scores the lessons, checks the module, the reader's project and role, and returns only the allowed
 * lesson fields; these helpers label, filter, count and map for display.
 */

export const DISMISS_REASONS = ['not_relevant', 'already_covered', 'other']

const DISMISS_LABELS = {
  not_relevant: 'Not relevant to this project',
  already_covered: 'Already covered by a risk',
  other: 'Other',
}

const REASON_LABELS = {
  similar_description: 'Similar description',
  similar_words: 'Similar words',
  same_industry: 'Same industry',
  same_project_type: 'Same project type',
  same_methodology: 'Same methodology',
  promoted: 'Promoted lesson',
  example_library: 'Example lesson',
}

export function dismissReasonLabel(code) {
  return DISMISS_LABELS[code] || 'Other'
}

export function matchReasonLabel(code) {
  return REASON_LABELS[code] || String(code || '').replace(/_/g, ' ')
}

/** "Same industry · Similar words" for the "Why suggested" column. */
export function matchReasonsText(reasons = []) {
  return (reasons || []).map(matchReasonLabel).join(' · ')
}

/** 0.62 → "62%". */
export function scorePercent(score) {
  const n = Number(score)
  if (!Number.isFinite(n)) return '—'
  return `${Math.round(Math.max(0, Math.min(1, n)) * 100)}%`
}

/** Same checks as the server (ltr_dismiss_impl). Returns '' when fine, else a message. */
export function validateDismiss(reason, note) {
  if (!DISMISS_REASONS.includes(reason)) return 'Choose a reason.'
  const text = String(note || '').trim()
  if (reason === 'other' && !text) return 'Add a note when the reason is Other.'
  if (text.length > 1000) return 'Keep the note to 1000 characters.'
  return ''
}

/**
 * The risk form values to fill from a prefill result (L6). Platform's EnhancedRiskForm uses the cause →
 * event → effect fields; the Simulator's practice risk form has a title and a description.
 */
export function mapLessonToRisk(prefill, app = 'platform') {
  const r = prefill?.risk || {}
  const text = (v) => (v === null || v === undefined ? '' : String(v))
  if (app === 'simulator') {
    return {
      risk_title: text(r.risk_title || prefill?.title).slice(0, 200),
      risk_description: text(r.risk_description || prefill?.summary),
    }
  }
  return {
    risk_title: text(r.risk_title || prefill?.title).slice(0, 200),
    risk_type: 'threat',
    cause_description: text(r.cause_description),
    event_description: text(r.event_description || prefill?.summary),
    effect_description: text(r.effect_description),
    response_strategy: text(r.response_strategy || prefill?.recommendations),
    trigger_conditions: text(r.trigger_conditions),
  }
}

/** Fill the form from the AI wording result without losing anything the AI left empty. */
export function applyAiWording(values, wording, app = 'platform') {
  if (!wording) return values
  const keep = (next, current) => (String(next || '').trim() ? String(next).trim() : current)
  if (app === 'simulator') {
    return {
      ...values,
      risk_title: keep(wording.risk_title, values.risk_title),
      risk_description: keep(wording.statement, values.risk_description),
    }
  }
  return {
    ...values,
    risk_title: keep(wording.risk_title, values.risk_title),
    cause_description: keep(wording.cause, values.cause_description),
    event_description: keep(wording.event, values.event_description),
    effect_description: keep(wording.effect, values.effect_description),
  }
}

// ── PMO Lesson Reuse page (L8) ────────────────────────────────────────────────

export const REUSE_FILTERS = ['all', 'reused', 'often_dismissed', 'suggest_promote']

/** A lesson is "often dismissed" when it was dismissed at least twice and more often than it was used. */
export function isOftenDismissed(row) {
  const d = Number(row?.dismissed) || 0
  return d >= 2 && d > (Number(row?.used_on) || 0)
}

export function shouldSuggestPromote(row, threshold = 3) {
  return !row?.promoted && (Number(row?.used_on) || 0) >= (Number(threshold) || 3)
}

export function countReuse(rows = [], threshold = 3) {
  const out = { all: rows.length, reused: 0, often_dismissed: 0, suggest_promote: 0 }
  for (const r of rows) {
    if ((Number(r.used_on) || 0) > 0) out.reused += 1
    if (isOftenDismissed(r)) out.often_dismissed += 1
    if (shouldSuggestPromote(r, threshold)) out.suggest_promote += 1
  }
  return out
}

/** The rows behind a count card (rule 64). 'all' or anything unknown keeps every row. */
export function filterReuse(rows = [], filter, threshold = 3) {
  switch (filter) {
    case 'reused':
      return rows.filter((r) => (Number(r.used_on) || 0) > 0)
    case 'often_dismissed':
      return rows.filter(isOftenDismissed)
    case 'suggest_promote':
      return rows.filter((r) => shouldSuggestPromote(r, threshold))
    default:
      return rows
  }
}

/** Same checks as the server (ltr_settings_set_impl). Returns '' when fine, else a message. */
export function validateSettings({ max_suggestions, min_score, promote_threshold }) {
  const max = Number(max_suggestions)
  const min = Number(min_score)
  const thr = Number(promote_threshold)
  if (!Number.isInteger(max) || max < 1 || max > 50) return 'Number of suggestions must be a whole number between 1 and 50.'
  if (!Number.isFinite(min) || min < 0 || min > 1) return 'Minimum match must be between 0 and 1.'
  if (!Number.isInteger(thr) || thr < 1 || thr > 100) return 'Promotion threshold must be a whole number between 1 and 100.'
  return ''
}

// ── Server calls ───────────────────────────────────────────────────────────────

async function call(db, fn, args) {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(error.message || 'Something went wrong. Please try again.')
  return data
}

export const getSuggestions = (db, projectRef, includeDismissed = false) =>
  call(db, 'lessons_to_risks_suggestions', { p_project: projectRef, p_include_dismissed: Boolean(includeDismissed) })

export const getLessonPrefill = (db, projectRef, lessonRef) =>
  call(db, 'lessons_to_risks_lesson_prefill', { p_project: projectRef, p_lesson: lessonRef })

export const acceptLesson = (db, projectRef, lessonRef, riskId) =>
  call(db, 'lessons_to_risks_accept', { p_project: projectRef, p_lesson: lessonRef, p_risk: riskId })

export async function dismissLesson(db, projectRef, lessonRef, reason, note) {
  const problem = validateDismiss(reason, note)
  if (problem) throw new Error(problem)
  const text = String(note || '').trim()
  return call(db, 'lessons_to_risks_dismiss', { p_project: projectRef, p_lesson: lessonRef, p_reason: reason, p_note: text || null })
}

export const restoreLesson = (db, projectRef, lessonRef) =>
  call(db, 'lessons_to_risks_restore', { p_project: projectRef, p_lesson: lessonRef })

/** One-time notice after a project is created (L4). Never throws: no notice on any problem. */
export async function checkPrompt(db, projectRef) {
  try {
    return (await call(db, 'lessons_to_risks_prompt', { p_project: projectRef })) || { show: false }
  } catch {
    return { show: false }
  }
}

export const getRiskSource = (db, riskId) => call(db, 'lessons_to_risks_risk_source', { p_risk: riskId })
export const getLessonUsage = (db, lessonRef) => call(db, 'lessons_to_risks_lesson_usage', { p_lesson: lessonRef })
export const getReuse = (db) => call(db, 'lessons_to_risks_reuse', {}).then((d) => d || { rows: [], promote_threshold: 3 })
export const promoteLesson = (db, lessonRef, note) =>
  call(db, 'lessons_to_risks_promote', { p_lesson: lessonRef, p_note: String(note || '').trim() || null })
export const getSettings = (db) => call(db, 'lessons_to_risks_settings_get', {})

export async function saveSettings(db, values, { inherit = false } = {}) {
  if (!inherit) {
    const problem = validateSettings(values)
    if (problem) throw new Error(problem)
  }
  return call(db, 'lessons_to_risks_settings_set', {
    p_max: inherit ? null : Number(values.max_suggestions),
    p_min: inherit ? null : Number(values.min_score),
    p_threshold: inherit ? null : Number(values.promote_threshold),
    p_prompt: inherit ? null : Boolean(values.prompt_after_create),
    p_inherit: Boolean(inherit),
  })
}

/** Create-page URL from a suggestion (Platform register: ?create=1&fromLesson=; Simulator: the routed create page). */
export function acceptPath({ app, basePathname, search = '', projectRef, lessonRef }) {
  if (app === 'simulator') {
    return `/simulator/practice-risk-register/create?projectId=${encodeURIComponent(projectRef)}&fromLesson=${encodeURIComponent(lessonRef)}`
  }
  const params = new URLSearchParams(search)
  params.set('create', '1')
  params.set('fromLesson', lessonRef)
  return `${basePathname}?${params.toString()}`
}
