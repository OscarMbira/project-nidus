/**
 * createLesson — uses the lessons log id the RPC returns (v1360 PS01-23: the read-back with .single()
 * failed with 406 and the lesson was never saved).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockDb, inserted, state } = vi.hoisted(() => {
  const inserted = []
  const state = { rpcId: 'log-1', readBack: null }
  function makeBuilder(table) {
    const result = () => {
      if (table === 'users') return { data: { id: 'user-1' }, error: null }
      if (table === 'lessons_logs') return { data: state.readBack, error: null }
      return { data: { id: 'lesson-1' }, error: null }
    }
    const builder = {
      select: vi.fn(() => builder),
      insert: vi.fn((row) => { if (table === 'lessons_learned') inserted.push(row); return builder }),
      eq: vi.fn(() => builder),
      single: vi.fn(() => Promise.resolve(result())),
      maybeSingle: vi.fn(() => Promise.resolve(result())),
    }
    return builder
  }
  return {
    inserted,
    state,
    mockDb: {
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: { id: 'auth-1' } } })) },
      from: vi.fn((table) => makeBuilder(table)),
      rpc: vi.fn(() => Promise.resolve({ data: state.rpcId, error: null })),
    },
  }
})

vi.mock('../supabase/supabaseClient', () => ({ platformDb: mockDb }))

import { createLesson } from '../lessonService'

describe('createLesson lessons log (v1360 PS01-23)', () => {
  beforeEach(() => {
    inserted.length = 0
    state.rpcId = 'log-1'
    state.readBack = null
  })

  it('uses the id the RPC returns, without reading the log back', async () => {
    const res = await createLesson({ project_id: 'p-1', lesson_title: 'Cutover buffer' })
    expect(res.success).toBe(true)
    expect(inserted[0].lessons_log_id).toBe('log-1')
  })

  it('falls back to reading the log when the RPC returns nothing', async () => {
    state.rpcId = null
    state.readBack = { id: 'log-2' }
    await createLesson({ project_id: 'p-1', lesson_title: 'Cutover buffer' })
    expect(inserted[0].lessons_log_id).toBe('log-2')
  })

  it('fills the older required columns from what the form captures', async () => {
    await createLesson({ project_id: 'p-1', lesson_title: 'Cutover buffer', what_happened: 'Cutover overran', recommendations: 'Add a buffer day' })
    expect(inserted[0].situation_description).toBe('Cutover overran')
    expect(inserted[0].lesson_learned).toBe('Add a buffer day')
  })

  it('keeps older columns the caller gave', async () => {
    await createLesson({ project_id: 'p-1', lesson_title: 'X', what_happened: 'A', situation_description: 'S', lesson_learned: 'L' })
    expect(inserted[0].situation_description).toBe('S')
    expect(inserted[0].lesson_learned).toBe('L')
  })

  it('reports a clear error when no log can be opened', async () => {
    state.rpcId = null
    const res = await createLesson({ project_id: 'p-1', lesson_title: 'Cutover buffer' })
    expect(res.success).toBe(false)
    expect(res.error).toMatch(/lessons log/i)
    expect(inserted).toHaveLength(0)
  })
})
