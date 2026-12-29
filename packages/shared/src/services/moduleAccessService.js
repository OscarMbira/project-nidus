/**
 * v1363 Step 0 — module access (which add-on modules the signed-in person can use in this app).
 *
 * One server call per page load: public.module_access_for_me(p_app) (SQL v1684) returns
 *   { app, modules: { <code>: true|false }, allowances: { <code>: int|null }, hidden_menu_item_ids: [uuid] }
 * combining the module's Admin flag, the organisation's (or Simulator learner's) plan and any Admin
 * early-access setting. Read through platformDb in every app (the function lives in public; p_app says
 * which app's rules apply).
 *
 * Fail-closed: any error (for example SQL v1684 not run yet) means every module is off and no menu
 * item is hidden — pages that belong to modules only exist once their module ships.
 *
 * Cache (rule 66): sessionStorage per app + auth user, kept for CACHE_TTL_MS, so a switch in Admin
 * shows within a few minutes without signing out; clearModuleAccessCache() forces a fresh read
 * (e.g. after switching organisation).
 */
import { platformDb } from '@nidus/supabase'

const CACHE_PREFIX = 'nidus:moduleAccess:v1:'
export const CACHE_TTL_MS = 5 * 60 * 1000

export const EMPTY_MODULE_ACCESS = Object.freeze({ modules: {}, allowances: {}, hiddenMenuItemIds: [] })

const inFlight = new Map()

function cacheKey(app, authUserId) {
  return `${CACHE_PREFIX}${app}:${authUserId}`
}

function readCache(key, now) {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (parsed && parsed.at && now - parsed.at < CACHE_TTL_MS && parsed.value) return parsed.value
  } catch { /* ignore */ }
  return null
}

function writeCache(key, value, now) {
  try { sessionStorage.setItem(key, JSON.stringify({ at: now, value })) } catch { /* quota / private mode */ }
}

/** Server reply → { modules, allowances, hiddenMenuItemIds }. Pure; exported for tests. */
export function normaliseModuleAccess(data) {
  if (!data || typeof data !== 'object') return EMPTY_MODULE_ACCESS
  const modules = {}
  for (const [code, on] of Object.entries(data.modules || {})) modules[code] = on === true
  return {
    modules,
    allowances: { ...(data.allowances || {}) },
    hiddenMenuItemIds: Array.isArray(data.hidden_menu_item_ids) ? data.hidden_menu_item_ids.map(String) : [],
  }
}

/** True only when the module is on for this person. Pure; exported for tests. */
export function isModuleAvailable(access, code) {
  return !!access?.modules && access.modules[code] === true
}

/** Drop menu rows the server marked hidden (module off). Pure; exported for tests. */
export function filterMenuRowsByModuleAccess(rows, access) {
  const hidden = access?.hiddenMenuItemIds
  if (!Array.isArray(rows) || !hidden?.length) return rows
  const set = new Set(hidden.map(String))
  return rows.filter((r) => !set.has(String(r?.id)))
}

/** Forget cached access (all apps and users in this tab). */
export function clearModuleAccessCache() {
  inFlight.clear()
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = sessionStorage.key(i)
      if (k && k.startsWith(CACHE_PREFIX)) sessionStorage.removeItem(k)
    }
  } catch { /* ignore */ }
}

async function currentAuthUserId(db) {
  try {
    const { data } = await db.auth.getSession()
    return data?.session?.user?.id || null
  } catch {
    return null
  }
}

/**
 * The signed-in person's module access for an app ('platform' | 'simulator' | 'planner').
 * Never throws; signed out or on error → EMPTY_MODULE_ACCESS.
 */
export async function loadModuleAccess(app, { db = platformDb, authUserId, now = Date.now() } = {}) {
  const userId = authUserId || (await currentAuthUserId(db))
  if (!userId || !app) return EMPTY_MODULE_ACCESS
  const key = cacheKey(app, userId)
  const cached = readCache(key, now)
  if (cached) return cached
  if (inFlight.has(key)) return inFlight.get(key)

  const request = (async () => {
    try {
      const { data, error } = await db.rpc('module_access_for_me', { p_app: app })
      if (error) return EMPTY_MODULE_ACCESS
      const value = normaliseModuleAccess(data)
      writeCache(key, value, now)
      return value
    } catch {
      return EMPTY_MODULE_ACCESS
    } finally {
      inFlight.delete(key)
    }
  })()
  inFlight.set(key, request)
  return request
}
