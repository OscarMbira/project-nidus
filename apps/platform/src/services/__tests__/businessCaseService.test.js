/**
 * Business case service — create / update payload (v1360 F46).
 * A blank Start / End date arrived as '' and Postgres refused it (22007); the reference column is NOT NULL and is
 * filled by the Admin ID trigger only when the insert sends '' (rule 16.2).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockDb, inserted, updated } = vi.hoisted(() => {
  const inserted = []
  const updated = []
  function makeBuilder(table) {
    const result = table === 'users' ? { data: { id: 'user-1', first_name: 'Head', last_name: 'Of Finance' }, error: null } : { data: { id: 'bc-1', case_reference: 'BC-0001', document_status: 'draft', version_number: '1.0' }, error: null }
    const builder = {
      select: vi.fn(() => builder),
      insert: vi.fn((row) => { if (table === 'business_cases') inserted.push(row); return builder }),
      update: vi.fn((row) => { if (table === 'business_cases') updated.push(row); return builder }),
      eq: vi.fn(() => builder),
      single: vi.fn(() => Promise.resolve(result)),
      maybeSingle: vi.fn(() => Promise.resolve(result)),
      then: (resolve) => Promise.resolve(result).then(resolve),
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

vi.mock('../supabase/supabaseClient', () => ({ platformDb: mockDb }))

import { createBusinessCase, updateBusinessCase } from '../businessCaseService'

describe('businessCaseService payload (v1360 F46)', () => {
  beforeEach(() => {
    inserted.length = 0
    updated.length = 0
  })

  it('sends null for blank fields and a blank reference on create', async () => {
    await createBusinessCase({ case_title: 'Warehouse system', start_date: '', end_date: '2027-03-31', executive_summary: '', overall_risk_rating: '' })
    expect(inserted).toHaveLength(1)
    const row = inserted[0]
    expect(row.start_date).toBeNull()
    expect(row.end_date).toBe('2027-03-31')
    expect(row.case_reference).toBe('')
    expect(row.overall_risk_rating).toBeNull()
    // Any field left blank is sent as null (checked lists such as overall_risk_rating refuse '').
    expect(row.executive_summary).toBeNull()
  })

  it('keeps a reference that was given', async () => {
    await createBusinessCase({ case_title: 'Warehouse system', case_reference: 'BC-0099' })
    expect(inserted[0].case_reference).toBe('BC-0099')
  })

  it('sends null for blank fields on update', async () => {
    await updateBusinessCase('bc-1', { start_date: '', end_date: '' })
    expect(updated[0].start_date).toBeNull()
    expect(updated[0].end_date).toBeNull()
  })
})
