/**
 * Practice business case service — create / update payload (v1360 F46, Simulator parity).
 * Blank dates and checked lists refuse '' in Postgres; they must be sent as null.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockDb, inserted, updated } = vi.hoisted(() => {
  const inserted = []
  const updated = []
  function makeBuilder(table) {
    const result = table === 'users' ? { data: { id: 'user-1' }, error: null } : { data: { id: 'pbc-1', case_title: 'Warehouse system' }, error: null }
    const builder = {
      select: vi.fn(() => builder),
      insert: vi.fn((row) => { if (table === 'practice_business_cases') inserted.push(row); return builder }),
      update: vi.fn((row) => { if (table === 'practice_business_cases') updated.push(row); return builder }),
      eq: vi.fn(() => builder),
      single: vi.fn(() => Promise.resolve(result)),
    }
    return builder
  }
  return {
    inserted,
    updated,
    mockDb: {
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: { id: 'auth-1' } }, error: null })) },
      from: vi.fn((table) => makeBuilder(table)),
    },
  }
})

vi.mock('../../supabase/supabaseClient', () => ({ simDb: mockDb }))

import { createPracticeBusinessCase, updatePracticeBusinessCase } from '../practiceBusinessCaseService'

describe('practiceBusinessCaseService payload (v1360 F46)', () => {
  beforeEach(() => {
    inserted.length = 0
    updated.length = 0
  })

  it('sends null for blank fields on create', async () => {
    const res = await createPracticeBusinessCase('pp-1', { case_title: 'Warehouse system', target_start_date: '', target_end_date: '2027-03-31', recommended_option: '' })
    expect(res.success).toBe(true)
    const row = inserted[0]
    expect(row.target_start_date).toBeNull()
    expect(row.target_end_date).toBe('2027-03-31')
    expect(row.recommended_option).toBeNull()
    expect(row.practice_project_id).toBe('pp-1')
  })

  it('sends null for blank fields on update', async () => {
    await updatePracticeBusinessCase('pbc-1', { target_start_date: '' })
    expect(updated[0].target_start_date).toBeNull()
  })
})
