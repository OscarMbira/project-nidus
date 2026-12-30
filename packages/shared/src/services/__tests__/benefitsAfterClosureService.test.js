import { describe, expect, it, vi } from 'vitest'
import {
  addDays,
  addMonths,
  benefitPath,
  countNeedingAction,
  countRows,
  defaultHandoverRow,
  dueState,
  filterRows,
  myBenefitsPath,
  nextDueDate,
  progressText,
  recordMeasurement,
  saveHandover,
  saveSettings,
  summaryPayload,
  validateDecision,
  validateExtend,
  validateHandoverRow,
  validateMeasurement,
  validateProposeEnd,
  validateSettings,
} from '../benefitsAfterClosureService'

const dbWith = (data = {}, error = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) })

describe('dates', () => {
  it('adds days across a month end', () => {
    expect(addDays('2027-01-30', 3)).toBe('2027-02-02')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  })
  it('adds months without passing the month end, like Postgres', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2027-11-15', 3)).toBe('2028-02-15')
  })
  it('works out the next due date per frequency', () => {
    expect(nextDueDate('weekly', '2027-01-01')).toBe('2027-01-08')
    expect(nextDueDate('monthly', '2027-01-31')).toBe('2027-02-28')
    expect(nextDueDate('quarterly', '2027-01-01')).toBe('2027-04-01')
    expect(nextDueDate('annually', '2027-01-01')).toBe('2028-01-01')
    expect(nextDueDate('on_demand', '2027-01-01')).toBeNull()
    expect(nextDueDate('monthly', '')).toBeNull()
  })
})

describe('dueState (same order as bac_due_state)', () => {
  const opts = { lead_days: 7, escalation_days: 14 }
  const t = (row, today) => dueState({ state: 'tracking', ...row }, today, opts)
  it('ended and awaiting come first', () => {
    expect(dueState({ state: 'ended', next_due_date: '2020-01-01' }, '2027-01-01')).toBe('ended')
    expect(dueState({ state: 'end_proposed', next_due_date: '2020-01-01' }, '2027-01-01')).toBe('awaiting_confirmation')
  })
  it('overdue only after the escalation days', () => {
    expect(t({ next_due_date: '2027-01-01' }, '2027-01-15')).toBe('due')
    expect(t({ next_due_date: '2027-01-01' }, '2027-01-16')).toBe('overdue')
  })
  it('due on the day, due soon within the lead days, else on track', () => {
    expect(t({ next_due_date: '2027-01-10' }, '2027-01-10')).toBe('due')
    expect(t({ next_due_date: '2027-01-10' }, '2027-01-03')).toBe('due_soon')
    expect(t({ next_due_date: '2027-01-10' }, '2027-01-02')).toBe('on_track')
  })
  it('review when the review-by date is reached and nothing is due', () => {
    expect(t({ next_due_date: null, review_by_date: '2027-01-01' }, '2027-01-01')).toBe('review')
    expect(t({ next_due_date: '2027-03-01', review_by_date: '2027-01-01' }, '2027-02-01')).toBe('review')
  })
})

describe('lists and counts', () => {
  const rows = [
    { due_state: 'overdue', state: 'tracking' },
    { due_state: 'due', state: 'tracking' },
    { due_state: 'due_soon', state: 'tracking' },
    { due_state: 'review', state: 'tracking' },
    { due_state: 'on_track', state: 'tracking' },
    { due_state: 'awaiting_confirmation', state: 'end_proposed' },
    { due_state: 'ended', state: 'ended', benefit_status: 'realized', decided_at: '2027-05-01T10:00:00Z' },
    { due_state: 'ended', state: 'ended', benefit_status: 'lost', decided_at: '2027-05-01T10:00:00Z' },
    { due_state: 'ended', state: 'ended', benefit_status: 'partially_realized', decided_at: '2026-05-01T10:00:00Z' },
  ]
  it('filters each card the same way', () => {
    expect(filterRows(rows, 'due')).toHaveLength(4)
    expect(filterRows(rows, 'overdue')).toHaveLength(1)
    expect(filterRows(rows, 'awaiting')).toHaveLength(1)
    expect(filterRows(rows, 'realised_this_year', { year: 2027 })).toHaveLength(1)
    expect(filterRows(rows, 'open')).toHaveLength(6)
    expect(filterRows(rows, 'all')).toHaveLength(9)
  })
  it('counts every filter', () => {
    expect(countRows(rows, { year: 2027 })).toEqual({ all: 9, due: 4, overdue: 1, awaiting: 1, realised_this_year: 1 })
  })
  it('home card counts only rows that need action now', () => {
    expect(countNeedingAction(rows)).toBe(3)
  })
  it('progress text', () => {
    expect(progressText({ current_value: 5, target_value: 10, unit: 'days' })).toBe('5 of 10 days')
    expect(progressText({ current_value: null, target_value: 10 })).toBe('— of 10')
  })
})

describe('validation', () => {
  const today = '2027-01-10'
  it('handover row', () => {
    const ok = { owner_id: 'u1', next_due_date: '2027-02-10', review_by_date: '2028-01-10' }
    expect(validateHandoverRow(ok, { today })).toBe('')
    expect(validateHandoverRow({ ...ok, owner_id: '' }, { today })).toMatch(/owner/)
    expect(validateHandoverRow({ ...ok, next_due_date: '' }, { today })).toMatch(/first measurement/)
    expect(validateHandoverRow({ ...ok, next_due_date: '' }, { today, frequency: 'on_demand' })).toBe('')
    expect(validateHandoverRow({ ...ok, review_by_date: '2027-01-01' }, { today })).toMatch(/past/)
    expect(validateHandoverRow({ ...ok, next_due_date: '2029-01-01' }, { today })).toMatch(/after the review-by/)
  })
  it('measurement', () => {
    const ok = { measurement_date: today, measurement_value: 0, data_quality: 'good', notes: '' }
    expect(validateMeasurement(ok, { today })).toBe('')
    expect(validateMeasurement({ ...ok, measurement_date: '2027-01-11' }, { today })).toMatch(/future/)
    expect(validateMeasurement({ ...ok, measurement_value: '' }, { today })).toMatch(/number/)
    expect(validateMeasurement({ ...ok, measurement_value: 'abc' }, { today })).toMatch(/number/)
    expect(validateMeasurement({ ...ok, data_quality: 'great' }, { today })).toMatch(/quality/)
    expect(validateMeasurement({ ...ok, notes: 'x'.repeat(2001) }, { today })).toMatch(/2000/)
  })
  it('propose end, decision and extend', () => {
    expect(validateProposeEnd('realized', 'Target met')).toBe('')
    expect(validateProposeEnd('in_progress', 'x')).toMatch(/outcome/)
    expect(validateProposeEnd('lost', '  ')).toMatch(/closing note/)
    expect(validateDecision('')).toMatch(/comment/)
    expect(validateDecision('Agreed')).toBe('')
    expect(validateExtend('2027-06-01', 'More data needed', { current: '2027-05-01', today })).toBe('')
    expect(validateExtend('2027-05-01', 'x', { current: '2027-05-01', today })).toMatch(/after the current/)
    expect(validateExtend('2027-06-01', '', { current: '2027-05-01', today })).toMatch(/reason/)
  })
  it('settings', () => {
    expect(validateSettings({ review_by_months: 12, lead_days: 0, escalation_days: 14 })).toBe('')
    expect(validateSettings({ review_by_months: 0, lead_days: 7, escalation_days: 14 })).toMatch(/1 to 120/)
    expect(validateSettings({ review_by_months: 12, lead_days: 61, escalation_days: 14 })).toMatch(/0 to 60/)
    expect(validateSettings({ review_by_months: 12, lead_days: 7, escalation_days: 0 })).toMatch(/1 to 120/)
  })
})

describe('defaults, payload and paths', () => {
  it('default handover row keeps saved values, else defaults', () => {
    expect(defaultHandoverRow({ benefit_id: 'b', frequency: 'monthly' }, { today: '2027-01-31', defaultReviewBy: '2028-01-31' }))
      .toEqual({ benefit_id: 'b', owner_id: '', next_due_date: '2027-02-28', review_by_date: '2028-01-31' })
    expect(defaultHandoverRow({ benefit_id: 'b', frequency: 'on_demand' }, { today: '2027-01-31' }).next_due_date).toBe('')
    expect(defaultHandoverRow({ benefit_id: 'b', owner_id: 'u', next_due_date: '2027-05-01', review_by_date: '2027-12-01' }, { today: '2027-01-31' }))
      .toMatchObject({ owner_id: 'u', next_due_date: '2027-05-01', review_by_date: '2027-12-01' })
  })
  it('summary payload holds figures only and at most 60 rows', () => {
    const row = { name: 'Faster invoices', project_name: 'P1', owner_name: 'Head of Finance', closing_note: 'secret', notes: 'n', current_value: 3 }
    const out = summaryPayload(Array.from({ length: 70 }, () => row))
    expect(out).toHaveLength(60)
    const text = JSON.stringify(out[0])
    expect(text).not.toMatch(/Head of Finance|secret/)
    expect(out[0]).toMatchObject({ benefit: 'Faster invoices', project: 'P1', current: 3 })
  })
  it('paths use the display ID and the app prefix', () => {
    expect(myBenefitsPath('platform')).toBe('/platform/benefits/my-benefits')
    expect(myBenefitsPath('simulator', 'overdue')).toBe('/simulator/benefits/my-benefits?filter=overdue')
    expect(benefitPath('platform', 'BEN-0001')).toBe('/platform/benefits/my-benefits/BEN-0001')
  })
})

describe('server calls', () => {
  it('saveHandover sends clean rows and refuses an empty list', async () => {
    const db = dbWith({ saved: 1 })
    await saveHandover(db, 'PRJ-1', [{ benefit_id: 'b', owner_id: 'u', next_due_date: '', review_by_date: '2028-01-01', extra: 1 }])
    expect(db.rpc).toHaveBeenCalledWith('benefits_after_closure_handover_save', {
      p_project: 'PRJ-1',
      p_rows: [{ benefit_id: 'b', owner_id: 'u', next_due_date: null, review_by_date: '2028-01-01' }],
    })
    await expect(saveHandover(db, 'PRJ-1', [])).rejects.toThrow(/Nothing/)
  })
  it('recordMeasurement validates before calling', async () => {
    const db = dbWith({ next_due_date: '2027-02-10' })
    await expect(recordMeasurement(db, 'BEN-1', { measurement_date: '', measurement_value: 1 }, { today: '2027-01-10' })).rejects.toThrow(/date/)
    expect(db.rpc).not.toHaveBeenCalled()
    await recordMeasurement(db, 'BEN-1', { measurement_date: '2027-01-10', measurement_value: '12.5', notes: ' ' }, { today: '2027-01-10' })
    expect(db.rpc).toHaveBeenCalledWith('benefits_after_closure_record', {
      p_benefit: 'BEN-1', p_date: '2027-01-10', p_value: 12.5, p_quality: 'good', p_note: null,
    })
  })
  it('saveSettings can go back to the system defaults', async () => {
    const db = dbWith({})
    await saveSettings(db, {}, { inherit: true })
    expect(db.rpc).toHaveBeenCalledWith('benefits_after_closure_settings_set', {
      p_review_by_months: null, p_lead_days: null, p_escalation_days: null, p_inherit: true,
    })
  })
  it('passes server errors on', async () => {
    const db = dbWith(null, { message: 'Not allowed' })
    await expect(saveSettings(db, { review_by_months: 12, lead_days: 7, escalation_days: 14 })).rejects.toThrow('Not allowed')
  })
})
