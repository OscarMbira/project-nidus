/**
 * The signed-in user's sign-in facts in one request (v1360 F75, SQL v1680).
 *
 * A sign-in used to ask, one after another, for the user's row, platform access (twice), the
 * subscription status, the owned organisation (three times), accepted invitations and the account
 * edition (~0.27 s each). `public.auth_sign_in_context()` returns them in one call. It runs with the
 * caller's own row-level rules, like the separate reads it replaces.
 *
 * The answer is kept for one minute per login, and callers asking at once share one request, so
 * the login page, the post-login router and the route guard all reuse it. If the function is not
 * installed yet (or fails) the answer is `null` and callers use their separate reads as before.
 *
 * @typedef {{
 *   authUserId: string,
 *   userId: string|null,
 *   platforms: object[],
 *   ownedAccounts: Array<{ id: string, organisation_verified: boolean, is_deleted: boolean }>,
 *   invitedAccountId: string|null,
 *   edition: string|null,
 * }} SignInContext
 */
import { platformDb } from '@nidus/supabase'
import { writeCachedInternalUserId } from './internalUserId'

const TTL_MS = 60 * 1000
const _entries = new Map()

/**
 * @param {string} authUserId
 * @returns {Promise<SignInContext|null>}
 */
export function loadSignInContext(authUserId) {
  if (!authUserId) return Promise.resolve(null)
  const hit = _entries.get(authUserId)
  if (hit && (hit.pending || Date.now() - hit.at < TTL_MS)) return hit.promise

  const entry = { pending: true, at: 0, promise: null }
  entry.promise = readSignInContext(authUserId).then((ctx) => {
    if (_entries.get(authUserId) === entry) {
      if (ctx) Object.assign(entry, { pending: false, at: Date.now() })
      else _entries.delete(authUserId)
    }
    return ctx
  })
  _entries.set(authUserId, entry)
  return entry.promise
}

/** The kept answer for this login, if one arrived less than a minute ago (no request). */
export async function peekSignInContext(authUserId) {
  const hit = authUserId ? _entries.get(authUserId) : null
  if (!hit || (!hit.pending && Date.now() - hit.at >= TTL_MS)) return null
  return hit.promise
}

/** Forget kept answers (sign-out, organisation created / switched, tests). */
export function clearSignInContext() {
  _entries.clear()
}

async function readSignInContext(authUserId) {
  try {
    const { data, error } = await platformDb.rpc('auth_sign_in_context')
    if (error || !data || data.auth_user_id !== authUserId) return null
    const ctx = {
      authUserId,
      userId: data.user_id || null,
      platforms: Array.isArray(data.platforms) ? data.platforms : [],
      ownedAccounts: Array.isArray(data.owned_accounts) ? data.owned_accounts : [],
      invitedAccountId: data.invited_account_id || null,
      edition: data.edition ?? null,
    }
    if (ctx.userId) writeCachedInternalUserId(authUserId, ctx.userId)
    return ctx
  } catch {
    return null
  }
}

/** The organisation the user owns and has not deleted, if any. */
export function activeOwnedAccount(ctx) {
  return ctx?.ownedAccounts?.find((a) => !a.is_deleted) || null
}
