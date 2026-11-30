import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFrom = vi.fn()

vi.mock('../supabase/supabaseClient', () => ({
  platformDb: {
    from: (...a) => mockFrom(...a),
    auth: { getUser: vi.fn() },
  },
}))

import * as managerAssignmentService from '../managerAssignmentService'

function chainSingle(data, error = null) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error }),
    single: vi.fn().mockResolvedValue({ data, error }),
  }
}

function chainList(data, error = null) {
  const result = { data, error }
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue(result),
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected)
    },
  }
  chain.select.mockReturnValue(chain)
  chain.eq.mockReturnValue(chain)
  chain.in.mockReturnValue(chain)
  chain.is.mockReturnValue(chain)
  chain.or.mockReturnValue(chain)
  return chain
}

describe('managerAssignmentService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('getSystemAssignmentLimit parses the platform default', async () => {
    mockFrom.mockReturnValue(chainList([{ setting_value: '12', account_id: null }]))
    const n = await managerAssignmentService.getSystemAssignmentLimit()
    expect(n).toBe(12)
    expect(mockFrom).toHaveBeenCalledWith('system_settings')
  })

  it("getSystemAssignmentLimit prefers the organisation's own value (v1362)", async () => {
    mockFrom.mockReturnValue(chainList([{ setting_value: '12', account_id: null }, { setting_value: '3', account_id: 'org-1' }]))
    const n = await managerAssignmentService.getSystemAssignmentLimit()
    expect(n).toBe(3)
  })

  it('getSystemAssignmentLimit defaults to 5 when missing', async () => {
    mockFrom.mockReturnValue(chainList([]))
    const n = await managerAssignmentService.getSystemAssignmentLimit()
    expect(n).toBe(5)
  })

  it('updateSystemAssignmentLimit rejects out of range', async () => {
    await expect(managerAssignmentService.updateSystemAssignmentLimit(0)).rejects.toThrow()
    await expect(managerAssignmentService.updateSystemAssignmentLimit(1000)).rejects.toThrow()
  })

  it("updateSystemAssignmentLimit updates the organisation's own row (v1362)", async () => {
    const eq = vi.fn().mockResolvedValue({ error: null })
    const update = vi.fn().mockReturnValue({ eq })
    mockFrom
      .mockReturnValueOnce(chainList([{ id: 'def', account_id: null }, { id: 'own', account_id: 'org-1' }]))
      .mockReturnValueOnce({ update })
    await managerAssignmentService.updateSystemAssignmentLimit(7)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ setting_value: '7' }))
    expect(eq).toHaveBeenCalledWith('id', 'own')
  })

  it('updateSystemAssignmentLimit creates the organisation row on first save, never changing the default (v1362)', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null })
    mockFrom
      .mockReturnValueOnce(chainList([{ id: 'def', account_id: null, setting_name: 'PM limit' }]))
      .mockReturnValueOnce({ insert })
    await managerAssignmentService.updateSystemAssignmentLimit(7)
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ setting_key: 'pm_max_concurrent_assignments', setting_value: '7', setting_name: 'PM limit' }))
  })

  it('listProgrammesForPortfolioManager returns empty when userId missing', async () => {
    const rows = await managerAssignmentService.listProgrammesForPortfolioManager('')
    expect(rows).toEqual([])
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('listProgrammesForPortfolioManager queries portfolios then programmes', async () => {
    mockFrom
      .mockReturnValueOnce(chainList([{ id: 'port-1' }]))
      .mockReturnValueOnce(
        chainList([
          {
            id: 'prog-1',
            programme_code: 'P1',
            programme_name: 'Alpha',
            programme_manager_user_id: null,
          },
        ])
      )
    const rows = await managerAssignmentService.listProgrammesForPortfolioManager('user-1')
    expect(rows).toHaveLength(1)
    expect(rows[0].programme_code).toBe('P1')
    expect(mockFrom).toHaveBeenNthCalledWith(1, 'portfolios')
    expect(mockFrom).toHaveBeenNthCalledWith(2, 'programmes')
  })

  it('listProjectsForProgrammeManager returns empty when no programmes', async () => {
    mockFrom.mockReturnValueOnce(chainList([]))
    const rows = await managerAssignmentService.listProjectsForProgrammeManager('user-2')
    expect(rows).toEqual([])
  })
})
