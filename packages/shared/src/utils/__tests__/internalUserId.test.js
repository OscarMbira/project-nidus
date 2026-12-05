import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockPlatformDb } = vi.hoisted(() => ({ mockPlatformDb: { from: vi.fn() } }))
vi.mock('@nidus/supabase', () => ({ platformDb: mockPlatformDb }))

import { getInternalUserIdForAuthUser, readCachedInternalUserId } from '../internalUserId'

const ROW_A = '0b8f6c1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e'

function usersQuery(result) {
  const q = {}
  for (const m of ['select', 'eq']) q[m] = vi.fn(() => q)
  q.maybeSingle = vi.fn(() => Promise.resolve(result))
  return q
}

describe('getInternalUserIdForAuthUser (v1360 F45)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
  })

  it('looks the id up once and keeps it for that login', async () => {
    mockPlatformDb.from.mockReturnValue(usersQuery({ data: { id: ROW_A }, error: null }))
    expect(await getInternalUserIdForAuthUser('auth-a')).toBe(ROW_A)
    expect(await getInternalUserIdForAuthUser('auth-a')).toBe(ROW_A)
    expect(mockPlatformDb.from).toHaveBeenCalledTimes(1)
    expect(readCachedInternalUserId('auth-a')).toBe(ROW_A)
  })

  it('callers asking at the same time share one request', async () => {
    mockPlatformDb.from.mockReturnValue(usersQuery({ data: { id: ROW_A }, error: null }))
    const ids = await Promise.all([1, 2, 3, 4, 5].map(() => getInternalUserIdForAuthUser('auth-a')))
    expect(ids.every((id) => id === ROW_A)).toBe(true)
    expect(mockPlatformDb.from).toHaveBeenCalledTimes(1)
  })

  it('another login never reads the kept id', async () => {
    mockPlatformDb.from.mockReturnValue(usersQuery({ data: { id: ROW_A }, error: null }))
    await getInternalUserIdForAuthUser('auth-a')
    mockPlatformDb.from.mockReturnValue(usersQuery({ data: null, error: null }))
    expect(await getInternalUserIdForAuthUser('auth-b')).toBe(null)
    expect(mockPlatformDb.from).toHaveBeenCalledTimes(2)
  })

  it('a login with no linked row is not kept, so a later link is picked up', async () => {
    mockPlatformDb.from.mockReturnValue(usersQuery({ data: null, error: null }))
    expect(await getInternalUserIdForAuthUser('auth-a')).toBe(null)
    mockPlatformDb.from.mockReturnValue(usersQuery({ data: { id: ROW_A }, error: null }))
    expect(await getInternalUserIdForAuthUser('auth-a')).toBe(ROW_A)
  })

  it('no auth id → null without a query', async () => {
    expect(await getInternalUserIdForAuthUser(null)).toBe(null)
    expect(mockPlatformDb.from).not.toHaveBeenCalled()
  })
})
