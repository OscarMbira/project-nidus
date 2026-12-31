/**
 * v1370 — pure helpers for the approvals-on-the-move pages: base paths, links to the full record (M14 "Open full
 * record"), RAG labels and the highlight report starting text (M9).
 */

export const APPROVAL_TYPES = [
  'mandate', 'change_request', 'benefits_review_plan', 'record_signoff', 'stage_gate', 'timesheet', 'work_authorisation',
]

export const RAG_OPTIONS = [
  { value: 'green', label: 'Green — on track' },
  { value: 'amber', label: 'Amber — at risk' },
  { value: 'red', label: 'Red — in trouble' },
]

export function ragLabel(rag) {
  return RAG_OPTIONS.find((o) => o.value === rag)?.label.split(' — ')[0] || ''
}

/** Base path of Phone approvals per app. */
export function approvalsBase(app) {
  return app === 'simulator' ? '/simulator/phone-approvals' : '/platform/phone-approvals'
}

/** Link to one item's phone page; the reference may contain a slash. */
export function itemPath(app, type, ref) {
  return `${approvalsBase(app)}/${encodeURIComponent(type)}/${encodeURIComponent(ref)}`
}

/**
 * Where "Open full record" goes. Each type opens its own existing page, unchanged (M14). Items whose own page is a
 * project-scoped list carry the project as ?projectId=.
 */
export function fullRecordPath(app, item) {
  if (!item) return null
  const id = item.record_id
  const pid = item.project_code || item.project_id
  const q = pid ? `?projectId=${encodeURIComponent(pid)}` : ''
  if (app === 'simulator') {
    switch (item.item_type) {
      case 'change_request': return `/simulator/practice-change-requests/${id}`
      case 'benefits_review_plan': return `/simulator/practice-benefits-review-plans/${id}`
      case 'record_signoff': return '/simulator/pm/authorisation/queue'
      case 'work_authorisation': return `/simulator/pm/controls/work-authorisations/${id}`
      case 'timesheet': return '/simulator/reports/timesheet-overview'
      default: return null
    }
  }
  switch (item.item_type) {
    case 'mandate': return `/platform/mandates/${id}/view`
    case 'change_request': return `/platform/change-requests/${id}`
    case 'benefits_review_plan': return `/pm/initiation/benefits-review-plan${q}`
    case 'record_signoff': return '/platform/pm/authorisation/queue'
    case 'stage_gate': return `/platform/stage-gates/${id}`
    case 'timesheet': return '/platform/timesheets/team'
    case 'work_authorisation': return `/platform/work-authorisations/${id}`
    default: return null
  }
}

const RAG_TO_STAGE_STATUS = { green: 'on_track', amber: 'at_risk', red: 'off_track' }

/**
 * Highlight report starting point from the latest status update (M9): the stage status from its RAG and the
 * status text from its note. Only fills what the person has not typed yet. `textField` is the form's text field
 * (Platform overall_status_summary; Simulator executive_summary); `statusField` is null when the form has none.
 */
export function highlightPrefill(update, current = {}, { textField = 'overall_status_summary', statusField = 'stage_status' } = {}) {
  if (!update || !RAG_TO_STAGE_STATUS[update.rag]) return null
  const out = {}
  if (statusField && (!current[statusField] || current[statusField] === 'on_track')) out[statusField] = RAG_TO_STAGE_STATUS[update.rag]
  if (textField && !String(current[textField] || '').trim() && update.note) out[textField] = update.note
  return Object.keys(out).length ? { fields: out, reference: update.status_reference } : null
}

/** Phone number as typed → E.164 guess for the input hint (the server normalises and checks). */
export function looksLikeE164(phone) {
  return /^\+[1-9][0-9]{6,14}$/.test(String(phone || '').replace(/[\s().-]/g, ''))
}
