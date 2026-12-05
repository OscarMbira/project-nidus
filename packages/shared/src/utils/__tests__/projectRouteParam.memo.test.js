import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockPlatformDb } = vi.hoisted(() => ({ mockPlatformDb: { from: vi.fn() } }))
vi.mock('@nidus/supabase', () => ({ platformDb: mockPlatformDb }))

import {
  resolveProjectIdFromRouteSegment,
  resolveProjectRouteKeyFromId,
  clearProjectKeyMemo,
} from '../projectRouteParam'

const PROJECT_ID = '6a758aab-af7e-4cd6-b65f-e81872a0bbb7'

function projectsQuery(result) {
  const q = {}
  for (const m of ['select', 'eq', 'ilike']) q[m] = vi.fn(() => q)
  q.maybeSingle = vi.fn(() => Promise.resolve(result))
  return q
}

describe('project key resolution is remembered briefly (v1360 F45)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearProjectKeyMemo()
  })
  afterEach(() => vi.useRealTimers())

  it('simultaneous callers share one request for the same project code', async () => {
    mockPlatformDb.from.mockReturnValue(projectsQuery({ data: { id: PROJECT_ID }, error: null }))
    const ids = await Promise.all([1, 2, 3, 4].map(() => resolveProjectIdFromRouteSegment('PRJ-001')))
    expect(ids.every((id) => id === PROJECT_ID)).toBe(true)
    expect(mockPlatformDb.from).toHaveBeenCalledTimes(1)
  })

  it('a later call within a minute reuses the answer; after a minute it looks again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    mockPlatformDb.from.mockReturnValue(projectsQuery({ data: { id: PROJECT_ID, project_code: 'PRJ-001' }, error: null }))
    expect(await resolveProjectRouteKeyFromId(PROJECT_ID)).toBe('PRJ-001')
    expect(await resolveProjectRouteKeyFromId(PROJECT_ID)).toBe('PRJ-001')
    expect(mockPlatformDb.from).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + 61_000)
    await resolveProjectRouteKeyFromId(PROJECT_ID)
    expect(mockPlatformDb.from).toHaveBeenCalledTimes(2)
  })

  it('a project that is not found is not remembered', async () => {
    mockPlatformDb.from.mockReturnValue(projectsQuery({ data: null, error: null }))
    expect(await resolveProjectIdFromRouteSegment(PROJECT_ID)).toBe(null)
    mockPlatformDb.from.mockReturnValue(projectsQuery({ data: { id: PROJECT_ID }, error: null }))
    expect(await resolveProjectIdFromRouteSegment(PROJECT_ID)).toBe(PROJECT_ID)
  })
})
