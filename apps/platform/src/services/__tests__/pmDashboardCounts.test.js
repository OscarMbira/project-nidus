import { describe, it, expect, vi, beforeEach } from 'vitest'

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }))
vi.mock('../supabase/supabaseClient', () => ({ platformDb: { rpc, from } }))

import { loadPmDashboardCounts, clearPmDashboardCounts } from '../pmDashboardCountsService'
import { getProjectHealthSummary } from '../projectHealthSummaryService'

const COUNTS = {
  project_id: 'p1',
  budget_amount: 1000,
  risks: { total: 5, critical: 1, high: 2 },
  issues: { total: 2, critical: 0, high: 1 },
  defects: { total: 3, critical: 0, high: 0 },
  evm_snapshot: { planned_value: 100, earned_value: 90, actual_cost: 100, period_date: '2026-11-30' },
  changes_open: 4,
  changes_pending_approval: 1,
  quality_open: 6,
  team_size: 8,
  work_packages_active: 3,
  quality_activities: 7,
  pending_reports: 2,
  lessons_logged: 9,
}

describe('PM dashboard figures in one call (v1360 F77)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearPmDashboardCounts()
  })

  it('the two widgets asking at once share one request', async () => {
    rpc.mockResolvedValue({ data: COUNTS, error: null })
    const [a, b] = await Promise.all([loadPmDashboardCounts('p1'), loadPmDashboardCounts('p1')])
    expect(a).toBe(b)
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('pm_dashboard_counts', { p_project_id: 'p1' })
  })

  it('a missing function gives null and is not kept', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202' } })
    expect(await loadPmDashboardCounts('p1')).toBeNull()
    rpc.mockResolvedValue({ data: COUNTS, error: null })
    expect(await loadPmDashboardCounts('p1')).toBe(COUNTS)
  })

  it('an answer for another project is ignored', async () => {
    rpc.mockResolvedValue({ data: { ...COUNTS, project_id: 'p2' }, error: null })
    expect(await loadPmDashboardCounts('p1')).toBeNull()
  })

  it('the health summary is built from the one answer, with no separate reads', async () => {
    rpc.mockResolvedValue({ data: COUNTS, error: null })
    const s = await getProjectHealthSummary('p1')
    expect(from).not.toHaveBeenCalled()
    expect(s.raid).toEqual({ rag: 'red', risks: { critical: 1, high: 2, total: 5 }, issues: { critical: 0, high: 1, total: 2 } })
    expect(s.change).toEqual({ open: 4, pendingApproval: 1 })
    expect(s.quality).toEqual({ open: 6 })
    expect(s.testing).toEqual({ rag: 'green', defects: { critical: 0, high: 0, total: 3 } })
    expect(s.resources).toEqual({ teamSize: 8 })
    expect(s.schedule.spi).toBeCloseTo(0.9)
    expect(s.schedule.rag).toBe('amber')
    expect(s.cost).toMatchObject({ cpi: 0.9, bac: 1000, rag: 'amber' })
    expect(s.projectHealth.rag).toBe('red')
  })
})
