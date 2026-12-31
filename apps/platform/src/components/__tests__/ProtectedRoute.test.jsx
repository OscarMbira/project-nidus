/**
 * ProtectedRoute — v1360 PS01-03 / PS01-23: a network failure is not a sign-out, and the last good result
 * is reused (and dropped on sign-out).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const { auth, state } = vi.hoisted(() => {
  const state = { authCallback: null, getUser: null, session: null }
  const auth = {
    getUser: vi.fn(() => state.getUser()),
    getSession: vi.fn(() => Promise.resolve({ data: { session: state.session } })),
    onAuthStateChange: vi.fn((cb) => { state.authCallback = cb; return { data: { subscription: { unsubscribe() {} } } } }),
  }
  return { auth, state }
})

vi.mock('../../services/supabaseClient', () => ({
  supabase: { auth, rpc: vi.fn(() => Promise.resolve({ data: null, error: null })) },
}))
vi.mock('../../services/unifiedSubscriptionService', () => ({
  hasRegisteredForPlatform: vi.fn(() => Promise.resolve(true)),
  canAccessPlatform: vi.fn(() => Promise.resolve(true)),
  updatePlatformAccess: vi.fn(() => Promise.resolve()),
}))
vi.mock('../../services/postLoginRouter', () => ({
  checkOrganisationStatusByAuthId: vi.fn(() => Promise.resolve({ exists: true })),
}))
vi.mock('../PlatformSelectionModal', () => ({ default: () => null }))
vi.mock('@nidus/ui/organisationData/OrganisationLockGate.jsx', () => ({ default: ({ children }) => children }))

import ProtectedRoute from '../ProtectedRoute'

function renderAt() {
  return render(
    <MemoryRouter initialEntries={['/page']}>
      <Routes>
        <Route path="/page" element={<ProtectedRoute><p>Protected page</p></ProtectedRoute>} />
        <Route path="/platform/login" element={<p>Sign-in page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

const signedIn = () => Promise.resolve({ data: { user: { id: 'auth-1' } }, error: null })

describe('ProtectedRoute (v1360)', () => {
  beforeEach(() => {
    state.authCallback?.('SIGNED_OUT', null) // start each test with no reused result
    auth.getUser.mockClear()
  })

  it('shows Retry, not the sign-in page, when the auth request fails on the network', async () => {
    const err = Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 })
    state.getUser = () => Promise.resolve({ data: { user: null }, error: err })
    renderAt()
    expect(await screen.findByText(/Connection timed out/)).toBeTruthy()
    expect(screen.queryByText('Sign-in page')).toBeNull()
  })

  it('v1369: with no signal, opens the page on the session kept on this device', async () => {
    const err = Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 })
    state.getUser = () => Promise.resolve({ data: { user: null }, error: err })
    state.session = { user: { id: 'auth-offline-1' } }
    renderAt()
    expect(await screen.findByText('Protected page')).toBeTruthy()
    expect(screen.queryByText(/Connection timed out/)).toBeNull()
    state.session = null
  })

  it('sends a signed-out user to the sign-in page', async () => {
    state.getUser = () => Promise.resolve({ data: { user: null }, error: null })
    renderAt()
    expect(await screen.findByText('Sign-in page')).toBeTruthy()
  })

  it('reuses the last good result, and drops it on sign-out', async () => {
    state.getUser = signedIn
    const first = renderAt()
    expect(await screen.findByText('Protected page')).toBeTruthy()
    first.unmount()

    // Next page: shown at once from the reused result, while the check runs again in the background.
    state.getUser = () => new Promise(() => {})
    const second = renderAt()
    expect(screen.getByText('Protected page')).toBeTruthy()
    second.unmount()

    // After sign-out nothing is reused: the page waits for the check.
    state.authCallback('SIGNED_OUT', null)
    renderAt()
    expect(screen.queryByText('Protected page')).toBeNull()
    expect(screen.getByText(/Checking authentication/)).toBeTruthy()
  })
})
