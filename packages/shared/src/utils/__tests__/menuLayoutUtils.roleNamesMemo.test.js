import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockPlatformDb } = vi.hoisted(() => ({ mockPlatformDb: { from: vi.fn() } }))
vi.mock('@nidus/supabase', () => ({ platformDb: mockPlatformDb }))
vi.mock('../internalUserId', () => ({ getInternalUserIdForAuthUser: vi.fn(async () => 'user-row-1') }))

import { fetchUserRoleNamesForAuthUser, clearRoleNamesMemo } from '../menuLayoutUtils'

function query(result) {
  const q = {}
  for (const m of ['select', 'eq', 'in']) q[m] = vi.fn(() => q)
  q.then = (resolve) => Promise.resolve(result).then(resolve)
  return q
}

function rolesAre(names) {
  mockPlatformDb.from.mockImplementation((table) => {
    if (table === 'user_roles') return query({ data: names.map((_, i) => ({ role_id: `r${i}`, is_deleted: false, is_active: true })) })
    if (table === 'roles') return query({ data: names.map((role_name) => ({ role_name })) })
    throw new Error(`unexpected table ${table}`)
  })
}

describe('fetchUserRoleNamesForAuthUser memory (v1360 F45)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearRoleNamesMemo()
  })

  it('simultaneous and later callers share one lookup', async () => {
    rolesAre(['project_manager'])
    const all = await Promise.all([1, 2, 3].map(() => fetchUserRoleNamesForAuthUser({ id: 'auth-1' })))
    expect(all.every((names) => names[0] === 'project_manager')).toBe(true)
    await fetchUserRoleNamesForAuthUser({ id: 'auth-1' })
    expect(mockPlatformDb.from).toHaveBeenCalledTimes(2) // user_roles + roles, once
  })

  it('an empty answer is not kept, so a role granted just now shows on the next call', async () => {
    rolesAre([])
    expect(await fetchUserRoleNamesForAuthUser({ id: 'auth-1' })).toEqual([])
    rolesAre(['account_owner'])
    expect(await fetchUserRoleNamesForAuthUser({ id: 'auth-1' })).toEqual(['account_owner'])
  })

  it('answers are kept per login', async () => {
    rolesAre(['project_manager'])
    await fetchUserRoleNamesForAuthUser({ id: 'auth-1' })
    rolesAre(['team_member'])
    expect(await fetchUserRoleNamesForAuthUser({ id: 'auth-2' })).toEqual(['team_member'])
  })
})
