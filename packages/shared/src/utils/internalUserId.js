/**
 * public.users.id for an auth user, looked up once per login (v1360 F45).
 *
 * A Project Manager's sign-in ran the same `users?select=id&auth_user_id=eq.…` query 15 times
 * (menu, dashboard, programme / portfolio context, notifications, regional settings, …), and on the
 * smallest database size every extra request queues behind the others. users.id never changes
 * for a login, so a found id is kept in sessionStorage per auth user (tab-scoped, keyed by the
 * auth user, so another login never reads it), and callers asking at the same moment share one
 * request. A user with no linked row yet is not kept, so linking later (link_auth_account) is
 * picked up on the next call.
 */
import { platformDb } from '@nidus/supabase'

const USER_ID_CACHE_PREFIX = 'nidus:uid:'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const inFlight = new Map()

export function readCachedInternalUserId(authUserId) {
  if (typeof sessionStorage === 'undefined' || !authUserId) return null
  const cached = sessionStorage.getItem(`${USER_ID_CACHE_PREFIX}${authUserId}`)
  return cached && UUID_RE.test(cached) ? cached : null
}

export function writeCachedInternalUserId(authUserId, userId) {
  if (typeof sessionStorage === 'undefined' || !authUserId || !userId || !UUID_RE.test(String(userId))) return
  sessionStorage.setItem(`${USER_ID_CACHE_PREFIX}${authUserId}`, userId)
}

/**
 * @param {string} authUserId auth.users.id
 * @returns {Promise<string|null>} public.users.id, or null when no row is linked to that login
 */
export async function getInternalUserIdForAuthUser(authUserId) {
  if (!authUserId) return null
  const cached = readCachedInternalUserId(authUserId)
  if (cached) return cached
  const pending = inFlight.get(authUserId)
  if (pending) return pending
  const lookup = (async () => {
    // Prefer limit(1) over maybeSingle(): an empty result must be HTTP 200 [], not a
    // PostgREST object-shape 406/404 that the E2E crawl treats as a failed request
    // (Simulator learners often have sim.users only, not public.users).
    const { data } = await platformDb.from('users').select('id').eq('auth_user_id', authUserId).limit(1)
    const id = data?.[0]?.id || null
    if (id) writeCachedInternalUserId(authUserId, id)
    return id
  })().finally(() => inFlight.delete(authUserId))
  inFlight.set(authUserId, lookup)
  return lookup
}
