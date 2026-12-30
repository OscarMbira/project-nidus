import { describe, expect, it, vi } from 'vitest'
import {
  acceptPath,
  applyAiWording,
  countReuse,
  dismissLesson,
  dismissReasonLabel,
  filterReuse,
  isOftenDismissed,
  mapLessonToRisk,
  matchReasonsText,
  scorePercent,
  shouldSuggestPromote,
  validateDismiss,
  validateSettings,
} from '../lessonsToRisksService'

const prefill = {
  title: 'Key supplier delivered late',
  summary: 'Equipment arrived six weeks late.',
  recommendations: 'Put delivery dates in the contract.',
  risk: { cause_description: 'Dates agreed verbally', effect_description: 'Testing delayed' },
}

describe('mapLessonToRisk', () => {
  it('fills the Platform risk form from the lesson', () => {
    const v = mapLessonToRisk(prefill, 'platform')
    expect(v.risk_title).toBe('Key supplier delivered late')
    expect(v.risk_type).toBe('threat')
    expect(v.event_description).toBe('Equipment arrived six weeks late.')
    expect(v.cause_description).toBe('Dates agreed verbally')
    expect(v.effect_description).toBe('Testing delayed')
    expect(v.response_strategy).toBe('Put delivery dates in the contract.')
  })
  it('fills the Simulator form with title and description only', () => {
    expect(mapLessonToRisk(prefill, 'simulator')).toEqual({
      risk_title: 'Key supplier delivered late',
      risk_description: 'Equipment arrived six weeks late.',
    })
  })
  it('keeps titles within 200 characters and copes with nothing', () => {
    expect(mapLessonToRisk({ title: 'x'.repeat(300) }).risk_title).toHaveLength(200)
    expect(mapLessonToRisk(null).risk_title).toBe('')
  })
})

describe('applyAiWording', () => {
  const values = { risk_title: 'Old', cause_description: 'c', event_description: 'e', effect_description: 'f', risk_description: 'd' }
  it('replaces only the parts the AI returned', () => {
    const v = applyAiWording(values, { risk_title: 'New title', cause: '', event: 'Supplier is late', effect: '  ' })
    expect(v).toMatchObject({ risk_title: 'New title', cause_description: 'c', event_description: 'Supplier is late', effect_description: 'f' })
  })
  it('puts the statement in the Simulator description', () => {
    expect(applyAiWording(values, { statement: 'There is a risk that…' }, 'simulator').risk_description).toBe('There is a risk that…')
  })
  it('changes nothing without a result', () => {
    expect(applyAiWording(values, null)).toBe(values)
  })
})

describe('dismiss', () => {
  it('needs a known reason, and a note for Other', () => {
    expect(validateDismiss('', '')).toMatch(/reason/)
    expect(validateDismiss('other', '  ')).toMatch(/note/)
    expect(validateDismiss('other', 'Covered by contract')).toBe('')
    expect(validateDismiss('not_relevant', '')).toBe('')
    expect(validateDismiss('already_covered', 'x'.repeat(1001))).toMatch(/1000/)
  })
  it('labels reasons', () => {
    expect(dismissReasonLabel('already_covered')).toBe('Already covered by a risk')
  })
  it('refuses on the client before calling the server', async () => {
    const db = { rpc: vi.fn() }
    await expect(dismissLesson(db, 'P-1', 'L-1', 'other', '')).rejects.toThrow(/note/)
    expect(db.rpc).not.toHaveBeenCalled()
  })
})

describe('display helpers', () => {
  it('formats scores and reasons', () => {
    expect(scorePercent(0.456)).toBe('46%')
    expect(scorePercent(2)).toBe('100%')
    expect(scorePercent('x')).toBe('—')
    expect(matchReasonsText(['same_industry', 'similar_words'])).toContain(' · ')
  })
})

describe('reuse filters', () => {
  const rows = [
    { lesson_id: 'a', used_on: 3, dismissed: 0, promoted: false },
    { lesson_id: 'b', used_on: 0, dismissed: 2, promoted: false },
    { lesson_id: 'c', used_on: 4, dismissed: 1, promoted: true },
    { lesson_id: 'd', used_on: 1, dismissed: 1, promoted: false },
  ]
  it('flags often dismissed and promotion candidates', () => {
    expect(isOftenDismissed(rows[1])).toBe(true)
    expect(isOftenDismissed(rows[3])).toBe(false)
    expect(shouldSuggestPromote(rows[0], 3)).toBe(true)
    expect(shouldSuggestPromote(rows[2], 3)).toBe(false)
  })
  it('counts and filters consistently (rule 64 cards)', () => {
    const counts = countReuse(rows, 3)
    expect(counts).toEqual({ all: 4, reused: 3, often_dismissed: 1, suggest_promote: 1 })
    for (const f of ['reused', 'often_dismissed', 'suggest_promote']) {
      expect(filterReuse(rows, f, 3)).toHaveLength(counts[f])
    }
    expect(filterReuse(rows, 'all', 3)).toHaveLength(4)
  })
})

describe('validateSettings', () => {
  it('matches the server ranges', () => {
    expect(validateSettings({ max_suggestions: 10, min_score: 0.35, promote_threshold: 3 })).toBe('')
    expect(validateSettings({ max_suggestions: 51, min_score: 0.35, promote_threshold: 3 })).toMatch(/50/)
    expect(validateSettings({ max_suggestions: 10, min_score: -0.1, promote_threshold: 3 })).toMatch(/0 and 1/)
    expect(validateSettings({ max_suggestions: 10, min_score: 0.3, promote_threshold: 0 })).toMatch(/100/)
  })
})

describe('acceptPath', () => {
  it('opens the Simulator create page', () => {
    expect(acceptPath({ app: 'simulator', projectRef: 'abc', lessonRef: 'LIB-001' }))
      .toBe('/simulator/practice-risk-register/create?projectId=abc&fromLesson=LIB-001')
  })
  it('keeps the Platform query and adds create + fromLesson', () => {
    expect(acceptPath({ app: 'platform', basePathname: '/pm/controls/risk-register', search: '?projectId=PRJ-1&view=lessons', lessonRef: 'LL-9' }))
      .toBe('/pm/controls/risk-register?projectId=PRJ-1&view=lessons&create=1&fromLesson=LL-9')
  })
})
