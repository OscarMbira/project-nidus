import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockPlatformDb } = vi.hoisted(() => ({ mockPlatformDb: { rpc: vi.fn() } }))
vi.mock('@nidus/supabase', () => ({ platformDb: mockPlatformDb }))
vi.mock('../internalUserId', () => ({ writeCachedInternalUserId: vi.fn() }))

import { loadSignInContext, peekSignInContext, clearSignInContext, activeOwnedAccount } from '../signInContext'
import { writeCachedInternalUserId } from '../internalUserId'

const ROW = {
  auth_user_id: 'auth-1',
  user_id: 'user-1',
  platforms: [{ platform: 'platform', has_registered: true }],
  owned_accounts: [
    { id: 'acc-old', organisation_verified: true, is_deleted: true },
    { id: 'acc-1', organisation_verified: true, is_deleted: false },
  ],
  invited_account_id: null,
  edition: 'platform',
}

describe('signInContext (v1360 F75)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearSignInContext()
  })
  afterEach(() => vi.useRealTimers())

  it('reads the sign-in facts once for callers asking at once, and keeps the user row id', async () => {
    mockPlatformDb.rpc.mockResolvedValue({ data: ROW, error: null })
    const all = await Promise.all([loadSignInContext('auth-1'), loadSignInContext('auth-1'), peekSignInContext('auth-1')])
    expect(mockPlatformDb.rpc).toHaveBeenCalledTimes(1)
    expect(mockPlatformDb.rpc).toHaveBeenCalledWith('auth_sign_in_context')
    expect(all[0]).toMatchObject({ userId: 'user-1', edition: 'platform', invitedAccountId: null })
    expect(all[2]).toBe(all[0])
    expect(writeCachedInternalUserId).toHaveBeenCalledWith('auth-1', 'user-1')
  })

  it('keeps the answer for a minute, then peeking finds nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    mockPlatformDb.rpc.mockResolvedValue({ data: ROW, error: null })
    await loadSignInContext('auth-1')
    expect(await peekSignInContext('auth-1')).not.toBeNull()
    vi.setSystemTime(Date.now() + 61_000)
    expect(await peekSignInContext('auth-1')).toBeNull()
  })

  it('peeking never sends a request', async () => {
    expect(await peekSignInContext('auth-1')).toBeNull()
    expect(mockPlatformDb.rpc).not.toHaveBeenCalled()
  })

  it('a missing function (SQL v1680 not run) gives null and is not kept', async () => {
    mockPlatformDb.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'not found' } })
    expect(await loadSignInContext('auth-1')).toBeNull()
    mockPlatformDb.rpc.mockResolvedValue({ data: ROW, error: null })
    expect(await loadSignInContext('auth-1')).toMatchObject({ userId: 'user-1' })
  })

  it('an answer for another login is ignored', async () => {
    mockPlatformDb.rpc.mockResolvedValue({ data: { ...ROW, auth_user_id: 'auth-2' }, error: null })
    expect(await loadSignInContext('auth-1')).toBeNull()
  })

  it('the active owned organisation skips deleted ones', async () => {
    mockPlatformDb.rpc.mockResolvedValue({ data: ROW, error: null })
    expect(activeOwnedAccount(await loadSignInContext('auth-1'))).toMatchObject({ id: 'acc-1' })
    expect(activeOwnedAccount(null)).toBeNull()
  })
})
