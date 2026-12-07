import { describe, it, expect, vi, beforeEach } from 'vitest'

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }))
vi.mock('../../services/supabaseClient', () => ({ platformDb: { rpc, from }, supabase: { rpc, from }, appDb: { rpc, from } }))

import { fetchRoleMenuRowsForRoles } from '../useMenu'

/** A paged role_menu_items stand-in that serves `rows` by range. */
function pagedTable(rows) {
  const q = {}
  for (const m of ['select', 'in', 'eq', 'order']) q[m] = vi.fn(() => q)
  q.range = vi.fn(async (a, b) => ({ data: rows.slice(a, b + 1), error: null }))
  return q
}

describe('role menu grants in one call (v1360 F76)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('uses the single call when SQL v1682 is installed — no page requests', async () => {
    const grants = Array.from({ length: 1021 }, (_, i) => ({ menu_item_id: `m${i}`, can_use: true }))
    rpc.mockResolvedValue({ data: grants, error: null })
    const res = await fetchRoleMenuRowsForRoles(['r1', 'r1', null])
    expect(rpc).toHaveBeenCalledWith('role_menu_item_grants', { p_role_ids: ['r1'] })
    expect(res).toEqual({ data: grants, error: null })
    expect(from).not.toHaveBeenCalled()
  })

  it('falls back to the paged reads while the function is missing', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'not found' } })
    const rows = Array.from({ length: 30 }, (_, i) => ({ menu_item_id: `m${i}`, can_use: false }))
    from.mockImplementation(() => pagedTable(rows))
    const res = await fetchRoleMenuRowsForRoles(['r1'])
    expect(from).toHaveBeenCalledWith('role_menu_items')
    expect(res.data).toHaveLength(30)
  })

  it('an answer of the wrong shape is not used', async () => {
    rpc.mockResolvedValue({ data: ['m1', 'm2'], error: null })
    from.mockImplementation(() => pagedTable([{ menu_item_id: 'm9', can_use: true }]))
    expect((await fetchRoleMenuRowsForRoles(['r1'])).data).toEqual([{ menu_item_id: 'm9', can_use: true }])
  })

  it('no roles: no request at all', async () => {
    expect(await fetchRoleMenuRowsForRoles([])).toEqual({ data: [], error: null })
    expect(rpc).not.toHaveBeenCalled()
  })
})
