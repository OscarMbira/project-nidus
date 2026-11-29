import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getScenarios, getScenario } from '../planScenarioService'

const mockFrom = vi.fn()

vi.mock('@nidus/supabase', () => ({
  platformDb: {
    from: (...args) => mockFrom(...args),
  },
}))

// The project code in ?projectId= resolves to the project UUID first.
vi.mock('@nidus/shared/utils/projectRouteParam', () => ({
  resolveProjectIdFromRouteSegment: async (key) => (key === 'PRJ-1' ? 'p1' : key || null),
}))

describe('planScenarioService', () => {
  beforeEach(() => {
    mockFrom.mockReset()
  })

  it('getScenarios queries plan_scenarios by project_id', async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    }
    mockFrom.mockReturnValue(chain)
    await getScenarios('p1')
    expect(mockFrom).toHaveBeenCalledWith('plan_scenarios')
    expect(chain.eq).toHaveBeenCalledWith('project_id', 'p1')
  })

  it('getScenarios resolves a project code to the project id', async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    }
    mockFrom.mockReturnValue(chain)
    await getScenarios('PRJ-1')
    expect(chain.eq).toHaveBeenCalledWith('project_id', 'p1')
  })

  it('getScenarios returns nothing when the project is not found', async () => {
    expect(await getScenarios('')).toEqual([])
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('getScenario selects scenario with snapshots', async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 's1', project_id: 'p1', plan_scenario_task_snapshots: [] },
        error: null,
      }),
    }
    mockFrom.mockReturnValue(chain)
    const row = await getScenario('s1')
    expect(chain.select).toHaveBeenCalled()
    expect(row.id).toBe('s1')
  })
})
