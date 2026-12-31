import { useEffect, useState, useCallback, useRef } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { supabase } from '../services/supabaseClient'
import { hasRegisteredForPlatform, canAccessPlatform, updatePlatformAccess } from '../services/unifiedSubscriptionService'
import { checkOrganisationStatusByAuthId } from '../services/postLoginRouter'
import { peekSignInContext } from '@nidus/shared/utils/signInContext'
import PlatformSelectionModal from './PlatformSelectionModal'
import OrganisationLockGate from '@nidus/ui/organisationData/OrganisationLockGate.jsx'

const AUTH_CHECK_TIMEOUT_MS = 15000

// `<ProtectedRoute><Layout>...</Layout></ProtectedRoute>` is the `element` of every individual
// <Route>, not a single shared parent — React Router therefore unmounts/remounts this whole tree
// (auth check AND the sidebar layout nested inside it) on every in-app navigation. That's a
// routing-structure fact this component can't change on its own. What it CAN fix: a fresh mount
// doesn't need to re-run the full async auth/org/platform check chain and block the sidebar
// behind a spinner every time — only the first check in a while needs to be blocking. Later
// mounts within AUTH_CACHE_TTL_MS reuse the last result instantly and revalidate silently in the
// background, so a real logout/access change is still caught, just without a visible flash.
// v1360 PS01-03 / PS01-23: with a 60 s window, every page opened more than a minute after the last check
// ran the whole check chain blocking, and on a slow connection a signed-in user saw "Connection timed out"
// in place of the page. The last good result of this session is now reused for 30 minutes (the check
// still runs in the background on every page), and it is dropped when the user signs out or changes.
const AUTH_CACHE_TTL_MS = 30 * 60_000
const authResultCache = new Map() // key: requiredPlatform || 'none' -> { authenticated, currentUser, redirectTo, showPlatformModal, timestamp }

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT') { authResultCache.clear(); return }
  const userId = session?.user?.id
  for (const entry of authResultCache.values()) {
    if (entry.currentUser?.id && entry.currentUser.id !== userId) { authResultCache.clear(); return }
  }
})

function getCachedAuth(cacheKey) {
  const entry = authResultCache.get(cacheKey)
  if (!entry || Date.now() - entry.timestamp > AUTH_CACHE_TTL_MS) return null
  return entry
}

/** supabase-js reports a failed request ("Failed to fetch") as AuthRetryableFetchError / status 0. */
function isNetworkAuthError(error) {
  return Boolean(error) && (error.name === 'AuthRetryableFetchError' || error.status === 0)
}

function delay(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('Auth check timeout')), ms))
}

export default function ProtectedRoute({
  children,
  requiredRoles = [],
  requiredPlatform = null  // 'platform' or 'simulator'
}) {
  const cacheKey = requiredPlatform || 'none'
  const cached = getCachedAuth(cacheKey)

  const [loading, setLoading] = useState(!cached)
  const [authTimeout, setAuthTimeout] = useState(false)
  const [authenticated, setAuthenticated] = useState(cached?.authenticated ?? false)
  const [userRoles, setUserRoles] = useState([])
  const [showPlatformModal, setShowPlatformModal] = useState(cached?.showPlatformModal ?? false)
  const [currentUser, setCurrentUser] = useState(cached?.currentUser ?? null)
  const [redirectTo, setRedirectTo] = useState(cached?.redirectTo ?? null)
  const location = useLocation()
  // Snapshot of the pathname this instance first mounted on — used only to
  // decide whether the *landing* route is an onboarding route. Deliberately
  // NOT the live location.pathname: a live dependency here would re-run the
  // entire auth/org/platform check chain on every single click.
  const initialPathnameRef = useRef(location.pathname)
  // Captured once at mount — whether THIS instance can skip the blocking spinner and revalidate
  // silently in the background. Deliberately not re-evaluated on later renders of the same
  // instance (cache staleness between renders of one mount isn't the scenario we're solving).
  const wasCachedOnMountRef = useRef(Boolean(cached))

  const checkAuth = useCallback(async ({ silent = false } = {}) => {
    setAuthTimeout(false)
    if (!silent) setLoading(true)
    try {
      const authPromise = (async () => {
        // Step 1: Auth check (must be first)
        // v1369: with no signal, trust the session kept on this device so offline pages still open (F1).
        const offlineSession = async () => {
          let sessionUser = null
          try {
            const { data } = await supabase.auth.getSession()
            sessionUser = data?.session?.user || null
          } catch {
            return false
          }
          if (!sessionUser) return false
          setCurrentUser(sessionUser)
          setAuthenticated(true)
          setLoading(false)
          return true
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false && await offlineSession()) return

        const { data: { user }, error: authError } = await supabase.auth.getUser()

        // A network failure is not a sign-out: use the device's session, else show Retry (or keep the page, when checking in the background).
        if (isNetworkAuthError(authError)) {
          if (await offlineSession()) return
          throw new Error('Auth check timeout')
        }
        if (authError || !user) {
          setAuthenticated(false)
          setLoading(false)
          authResultCache.delete(cacheKey)
          return
        }

        setCurrentUser(user)
        setAuthenticated(true)

        const onboardingRoutes = ['/onboarding', '/auth', '/register', '/login', '/verify-organisation']
        const isOnboardingRoute = onboardingRoutes.some(route => initialPathnameRef.current.startsWith(route))
        const needsOrgCheck = !isOnboardingRoute && requiredPlatform === 'platform'
        const needsPlatformCheck = !!requiredPlatform

        // Step 2: Run org check + platform access update in PARALLEL (saves ~200ms)
        const [orgStatus, edition] = await Promise.all([
          needsOrgCheck
            ? checkOrganisationStatusByAuthId(user.id).catch(e => { console.error('Org check error:', e); return null })
            : Promise.resolve(null),
          needsPlatformCheck
            ? updatePlatformAccess(user.id, requiredPlatform).catch(e => console.error('Platform access update error:', e))
            : Promise.resolve(),
          // v1239 Slice 8.2: a Project Planner workspace opens the Planner's upgrade page, not the
          // PMIS. Skipped (null) when the RPC is not installed yet or fails.
          !isOnboardingRoute
            ? peekSignInContext(user.id)
                // v1360 F75: the edition arrived with the sign-in look-up a moment ago (SQL v1680).
                .then(ctx => (ctx ? ctx.edition : supabase.rpc('auth_user_account_edition').then(r => (r.error ? null : r.data))))
                .catch(() => null)
            : Promise.resolve(null)
        ])

        if (edition === 'planner') {
          const plannerUrl = import.meta.env.VITE_PLANNER_URL || 'http://localhost:5176'
          window.location.replace(`${plannerUrl}/app/upgrade`)
          return
        }

        if (needsOrgCheck && orgStatus && !orgStatus.exists) {
          setRedirectTo('/onboarding/organisation-setup')
          setLoading(false)
          authResultCache.set(cacheKey, { authenticated: true, currentUser: user, redirectTo: '/onboarding/organisation-setup', showPlatformModal: false, timestamp: Date.now() })
          return
        }

        // Invited team members (PMs, etc.) don't own an org and haven't gone through
        // the subscription flow. Skip the registration/access modal for them.
        const isInvitedMember = orgStatus?.isInvitedMember === true

        // Step 3: Run registration + subscription checks in PARALLEL (saves ~200ms)
        if (needsPlatformCheck && !isInvitedMember) {
          try {
            const [hasRegistered, hasAccess] = await Promise.all([
              hasRegisteredForPlatform(user.id, requiredPlatform),
              canAccessPlatform(user.id, requiredPlatform)
            ])

            if (!hasRegistered || !hasAccess) {
              setShowPlatformModal(true)
              setLoading(false)
              authResultCache.set(cacheKey, { authenticated: true, currentUser: user, redirectTo: null, showPlatformModal: true, timestamp: Date.now() })
              return
            }
          } catch (platformError) {
            console.error('Error checking platform access:', platformError)
            // Don't block access on error
          }
        }

        setLoading(false)
        authResultCache.set(cacheKey, { authenticated: true, currentUser: user, redirectTo: null, showPlatformModal: false, timestamp: Date.now() })
      })()

      await Promise.race([authPromise, delay(AUTH_CHECK_TIMEOUT_MS)])
    } catch (error) {
      if (silent) {
        // A background revalidation hiccup (timeout/transient network error) shouldn't disrupt
        // an already-working session — just leave the cached state in place and try again later.
        return
      }
      if (error?.message === 'Auth check timeout') {
        setAuthTimeout(true)
      } else {
        console.error('Error checking authentication:', error)
        setAuthenticated(false)
      }
      setLoading(false)
    }
  }, [requiredPlatform, cacheKey])

  useEffect(() => {
    checkAuth({ silent: wasCachedOnMountRef.current })
  }, [checkAuth])

  const handleClosePlatformModal = () => {
    setShowPlatformModal(false)
    // Don't redirect - let user stay on current page
    // They can navigate away manually if needed
  }

  if (loading || authTimeout) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900">
        <div className="text-center">
          {authTimeout ? (
            <>
              <p className="text-gray-600 dark:text-gray-400">Connection timed out. Check your network and try again.</p>
              <button
                type="button"
                onClick={checkAuth}
                className="mt-4 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 focus:ring-2 focus:ring-blue-500"
              >
                Retry
              </button>
            </>
          ) : (
            <>
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto" aria-hidden="true" />
              <p className="mt-4 text-gray-600 dark:text-gray-400">Checking authentication...</p>
            </>
          )}
        </div>
      </div>
    )
  }

  if (!authenticated) {
    // Redirect to login page
    // Store the attempted location so we can redirect back after login
    return <Navigate to="/platform/login" state={{ from: location }} replace />
  }

  // Handle redirects set during auth check
  if (redirectTo) {
    return <Navigate to={redirectTo} replace />
  }

  // Show platform selection modal if user needs to register for this platform
  if (showPlatformModal && requiredPlatform && currentUser) {
    return (
      <>
        <PlatformSelectionModal
          isOpen={showPlatformModal}
          onClose={handleClosePlatformModal}
          platform={requiredPlatform}
          userId={currentUser.id}
        />
        {/* Show a placeholder while modal is open */}
        <div className="flex items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900">
          <div className="text-center">
            <p className="text-gray-600 dark:text-gray-400">Checking platform access...</p>
          </div>
        </div>
      </>
    )
  }

  // v1358: an organisation locked for deletion keeps members out (the owner keeps Data export & deletion).
  // Simulator routes are not organisation data (learners own their practice data), so they are not gated.
  if (requiredPlatform === 'simulator') return children
  return (
    <OrganisationLockGate
      allowPath="/platform/organisation/data-export"
      onSignOut={async () => { await supabase.auth.signOut(); window.location.assign('/platform/login') }}
    >
      {children}
    </OrganisationLockGate>
  )
}

