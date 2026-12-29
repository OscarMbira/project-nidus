/** @vitest-environment jsdom */
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@nidus/supabase', () => ({ platformDb: {} }))

import {
  CACHE_TTL_MS,
  EMPTY_MODULE_ACCESS,
  clearModuleAccessCache,
  filterMenuRowsByModuleAccess,
  isModuleAvailable,
  loadModuleAccess,
  normaliseModuleAccess,
} from '../moduleAccessService.js'

const reply = {
  app: 'platform',
  modules: { early_warning: true, delay_claims: false },
  allowances: { early_warning: 250 },
  hidden_menu_item_ids: ['m-2'],
}

function fakeDb(result) {
  return { rpc: vi.fn().mockResolvedValue(result), auth: { getSession: vi.fn() } }
}

beforeEach(() => {
  sessionStorage.clear()
  clearModuleAccessCache()
})

describe('normaliseModuleAccess', () => {
  it('maps the server reply', () => {
    expect(normaliseModuleAccess(reply)).toEqual({
      modules: { early_warning: true, delay_claims: false },
      allowances: { early_warning: 250 },
      hiddenMenuItemIds: ['m-2'],
    })
  })
  it('treats anything but true as off, and a missing reply as empty', () => {
    expect(normaliseModuleAccess({ modules: { a: 'true', b: 1 } }).modules).toEqual({ a: false, b: false })
    expect(normaliseModuleAccess(null)).toBe(EMPTY_MODULE_ACCESS)
  })
})

describe('isModuleAvailable', () => {
  it('is true only for a module switched on', () => {
    const access = normaliseModuleAccess(reply)
    expect(isModuleAvailable(access, 'early_warning')).toBe(true)
    expect(isModuleAvailable(access, 'delay_claims')).toBe(false)
    expect(isModuleAvailable(access, 'unknown')).toBe(false)
    expect(isModuleAvailable(null, 'early_warning')).toBe(false)
  })
})

describe('filterMenuRowsByModuleAccess', () => {
  const rows = [{ id: 'm-1' }, { id: 'm-2' }, { id: 'm-3' }]
  it('drops hidden menu items', () => {
    expect(filterMenuRowsByModuleAccess(rows, normaliseModuleAccess(reply)).map((r) => r.id)).toEqual(['m-1', 'm-3'])
  })
  it('keeps every row when nothing is hidden or access failed', () => {
    expect(filterMenuRowsByModuleAccess(rows, EMPTY_MODULE_ACCESS)).toBe(rows)
    expect(filterMenuRowsByModuleAccess(rows, null)).toBe(rows)
  })
})

describe('loadModuleAccess', () => {
  it('calls the server once and caches per app and user', async () => {
    const db = fakeDb({ data: reply, error: null })
    const first = await loadModuleAccess('platform', { db, authUserId: 'u1', now: 1000 })
    const second = await loadModuleAccess('platform', { db, authUserId: 'u1', now: 2000 })
    expect(first.modules.early_warning).toBe(true)
    expect(second).toEqual(first)
    expect(db.rpc).toHaveBeenCalledTimes(1)
    expect(db.rpc).toHaveBeenCalledWith('module_access_for_me', { p_app: 'platform' })
  })

  it('reads again after the cache expires, and per app', async () => {
    const db = fakeDb({ data: reply, error: null })
    await loadModuleAccess('platform', { db, authUserId: 'u1', now: 1000 })
    await loadModuleAccess('platform', { db, authUserId: 'u1', now: 1000 + CACHE_TTL_MS + 1 })
    await loadModuleAccess('simulator', { db, authUserId: 'u1', now: 1000 })
    expect(db.rpc).toHaveBeenCalledTimes(3)
  })

  it('fails closed on a server error and does not cache it', async () => {
    const db = fakeDb({ data: null, error: { message: 'function does not exist' } })
    expect(await loadModuleAccess('platform', { db, authUserId: 'u1' })).toBe(EMPTY_MODULE_ACCESS)
    await loadModuleAccess('platform', { db, authUserId: 'u1' })
    expect(db.rpc).toHaveBeenCalledTimes(2)
  })

  it('returns empty access when signed out', async () => {
    const db = fakeDb({ data: reply, error: null })
    db.auth.getSession.mockResolvedValue({ data: { session: null } })
    expect(await loadModuleAccess('platform', { db })).toBe(EMPTY_MODULE_ACCESS)
    expect(db.rpc).not.toHaveBeenCalled()
  })
})
