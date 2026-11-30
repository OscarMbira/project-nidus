import { describe, it, expect, vi, beforeEach } from 'vitest'

// menu_items is a shared public table: getMenuLabel always reads it with platformDb (v1360 F29).
const maybeSingle = vi.fn()
const from = vi.fn(() => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle }) }) }) }))
vi.mock('@nidus/supabase', () => ({ platformDb: { from: (...a) => from(...a) } }))

const { getMenuLabel } = await import('../menuLabelService.js')

describe('getMenuLabel', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('returns the fallback when menuCode is missing', async () => {
    expect(await getMenuLabel(null, null, 'Fallback')).toBe('Fallback')
    expect(from).not.toHaveBeenCalled()
  })

  it('returns the DB menu_label when found, from platformDb whatever client the caller passes', async () => {
    maybeSingle.mockResolvedValue({ data: { menu_label: 'Renamed by PMO Admin' }, error: null })
    const simDb = { from: vi.fn() }
    const result = await getMenuLabel(simDb, 'sim_tpl_library', 'Fallback')
    expect(result).toBe('Renamed by PMO Admin')
    expect(from).toHaveBeenCalledWith('menu_items')
    expect(simDb.from).not.toHaveBeenCalled()
  })

  it('returns the fallback when no row is found', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })
    expect(await getMenuLabel(null, 'plat_tpl_library', 'Fallback')).toBe('Fallback')
  })

  it('returns the fallback if the query throws (never breaks the page)', async () => {
    maybeSingle.mockRejectedValue(new Error('boom'))
    expect(await getMenuLabel(null, 'plat_tpl_library', 'Fallback')).toBe('Fallback')
  })
})
