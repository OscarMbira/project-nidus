/** v1370 — pure helpers: links, full-record paths, RAG labels, highlight report starting point. */
import { describe, expect, it } from 'vitest'
import {
  APPROVAL_TYPES, approvalsBase, fullRecordPath, highlightPrefill, itemPath, looksLikeE164, ragLabel,
} from '../approvalLinks.js'

describe('approvalLinks', () => {
  it('has the seven approval types (M1)', () => {
    expect(APPROVAL_TYPES).toHaveLength(7)
  })

  it('builds the phone approvals paths per app, encoding references', () => {
    expect(approvalsBase('platform')).toBe('/platform/phone-approvals')
    expect(approvalsBase('simulator')).toBe('/simulator/phone-approvals')
    expect(itemPath('platform', 'change_request', 'CR/7')).toBe('/platform/phone-approvals/change_request/CR%2F7')
  })

  it('opens each type on its own existing page', () => {
    const item = (t) => ({ item_type: t, record_id: 'r1', project_code: 'PRJ-01' })
    expect(fullRecordPath('platform', item('mandate'))).toBe('/platform/mandates/r1/view')
    expect(fullRecordPath('platform', item('change_request'))).toBe('/platform/change-requests/r1')
    expect(fullRecordPath('platform', item('benefits_review_plan'))).toBe('/pm/initiation/benefits-review-plan?projectId=PRJ-01')
    expect(fullRecordPath('platform', item('stage_gate'))).toBe('/platform/stage-gates/r1')
    expect(fullRecordPath('platform', item('work_authorisation'))).toBe('/platform/work-authorisations/r1')
    expect(fullRecordPath('simulator', item('change_request'))).toBe('/simulator/practice-change-requests/r1')
    expect(fullRecordPath('simulator', item('mandate'))).toBeNull()
    expect(fullRecordPath('platform', null)).toBeNull()
  })

  it('labels RAG and checks phone numbers', () => {
    expect(ragLabel('amber')).toBe('Amber')
    expect(ragLabel('x')).toBe('')
    expect(looksLikeE164('+44 20 7946 0123')).toBe(true)
    expect(looksLikeE164('020 7946 0123')).toBe(false)
  })

  it('starts a highlight report from the latest status update without overwriting typed text (M9)', () => {
    const update = { rag: 'red', note: 'Supplier late on steel', status_reference: 'PSU-0003' }
    expect(highlightPrefill(update, {})).toEqual({ fields: { stage_status: 'off_track', overall_status_summary: 'Supplier late on steel' }, reference: 'PSU-0003' })
    expect(highlightPrefill(update, { stage_status: 'at_risk', overall_status_summary: 'Mine' })).toBeNull()
    expect(highlightPrefill(update, {}, { textField: 'executive_summary', statusField: null }))
      .toEqual({ fields: { executive_summary: 'Supplier late on steel' }, reference: 'PSU-0003' })
    expect(highlightPrefill(null)).toBeNull()
    expect(highlightPrefill({ rag: 'purple' })).toBeNull()
  })
})
