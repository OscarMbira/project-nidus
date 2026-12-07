import { describe, it, expect, vi, beforeEach } from 'vitest'

const { from, peek } = vi.hoisted(() => ({ from: vi.fn(), peek: vi.fn() }))
vi.mock('../supabase/supabaseClient', () => ({ platformDb: { from, auth: { getUser: vi.fn() } } }))
vi.mock('@nidus/shared/utils/internalUserId', () => ({ getInternalUserIdForAuthUser: vi.fn(async () => 'user-1') }))
vi.mock('@nidus/shared/utils/signInContext', async (orig) => ({ ...(await orig()), peekSignInContext: peek }))
vi.mock('../roleRouter', () => ({ getDashboardRouteByRole: vi.fn(async () => '/pm/dashboard') }))
vi.mock('../billingAccessService', () => ({
  resolveBillingAccess: vi.fn(),
  getSubscriptionBillingAlert: vi.fn(),
  resolveAccountIdForUser: vi.fn(async () => null),
}))
vi.mock('@nidus/config/platformBillingFeatures.js', () => ({ isPlatformBillingEnabled: () => false }))
vi.mock('@nidus/shared/utils/menuLayoutUtils.js', () => ({ inferLayoutScopeFromPathname: () => null, persistMenuLayoutScope: vi.fn() }))

import { getPostLoginRoute, checkOrganisationStatusByAuthId } from '../postLoginRouter'

const ctx = (over) => ({ authUserId: 'auth-1', userId: 'user-1', platforms: [], ownedAccounts: [], invitedAccountId: null, edition: null, ...over })

function accountsQuery(row) {
  const q = {}
  for (const m of ['select', 'eq', 'limit']) q[m] = vi.fn(() => q)
  q.maybeSingle = vi.fn(async () => ({ data: row, error: null }))
  q.then = (resolve) => Promise.resolve({ data: [], error: null }).then(resolve)
  return q
}

describe('post-login route reuses the sign-in look-up (v1360 F71)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('a verified owned organisation from the sign-in look-up needs no further read', async () => {
    peek.mockResolvedValue(ctx({ ownedAccounts: [{ id: 'acc-1', organisation_verified: true, is_deleted: false }] }))
    expect(await getPostLoginRoute('auth-1')).toMatchObject({ route: '/pm/dashboard' })
    expect(from).not.toHaveBeenCalled()
  })

  it('an invited member (owns nothing) is routed from the accepted invitation', async () => {
    peek.mockResolvedValue(ctx({ invitedAccountId: 'acc-9' }))
    expect(await checkOrganisationStatusByAuthId('auth-1')).toEqual({ exists: true, verified: true, orgId: 'acc-9', isInvitedMember: true })
    expect(from).not.toHaveBeenCalled()
  })

  it('"no organisation yet" is read fresh, so one created a moment ago is seen', async () => {
    peek.mockResolvedValue(ctx())
    from.mockReturnValue(accountsQuery({ id: 'acc-new', organisation_verified: true }))
    expect(await checkOrganisationStatusByAuthId('auth-1')).toMatchObject({ exists: true, orgId: 'acc-new' })
    expect(from).toHaveBeenCalledWith('accounts')
  })

  it('an unverified organisation is read fresh', async () => {
    peek.mockResolvedValue(ctx({ ownedAccounts: [{ id: 'acc-1', organisation_verified: false, is_deleted: false }] }))
    from.mockReturnValue(accountsQuery({ id: 'acc-1', organisation_verified: true }))
    expect(await checkOrganisationStatusByAuthId('auth-1')).toMatchObject({ verified: true })
    expect(from).toHaveBeenCalledWith('accounts')
  })

  it('without the sign-in look-up (SQL v1680 not run) the organisation is read as before', async () => {
    peek.mockResolvedValue(null)
    from.mockReturnValue(accountsQuery(null))
    expect(await getPostLoginRoute('auth-1')).toMatchObject({ route: '/onboarding/organisation-setup', reason: 'no_organisation' })
  })
})
