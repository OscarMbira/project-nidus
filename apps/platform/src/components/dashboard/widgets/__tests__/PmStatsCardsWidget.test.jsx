/**
 * PmStatsCardsWidget — the four stat cards (Open Risks / Open Issues moved to the health summary
 * widget on 2026-09-08). v1360 F77: the figures come from one shared request (SQL v1683); the four
 * separate counts run only while that function is missing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../../lib/CurrentProjectContext', () => ({
  useCurrentProject: () => ({ currentProjectId: 'proj-1', currentProject: { projectCode: 'PRJ-001' } }),
}))

const { mockSupabase, loadCounts } = vi.hoisted(() => {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    then: (resolve) => Promise.resolve({ count: 3, error: null }).then(resolve),
  }
  return { mockSupabase: { from: vi.fn(() => chain), _chain: chain }, loadCounts: vi.fn() }
})
vi.mock('../../../../services/supabaseClient', () => ({ supabase: mockSupabase }))
vi.mock('../../../../services/pmDashboardCountsService', async (orig) => ({ ...(await orig()), loadPmDashboardCounts: loadCounts }))

import PmStatsCardsWidget from '../PmStatsCardsWidget'

const LABELS = ['Active Work Packages', 'Quality Activities', 'Pending Reports', 'Lessons Logged']

describe('PmStatsCardsWidget', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows the four cards from the one shared request, with no separate counts', async () => {
    loadCounts.mockResolvedValue({ project_id: 'proj-1', work_packages_active: 4, quality_activities: 7, pending_reports: 2, lessons_logged: 9 })
    render(<MemoryRouter><PmStatsCardsWidget /></MemoryRouter>)
    await waitFor(() => expect(screen.getByText('9')).toBeInTheDocument())
    for (const label of LABELS) expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(loadCounts).toHaveBeenCalledWith('proj-1')
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  it('falls back to the four separate counts, scoped to the project, while SQL v1683 is missing', async () => {
    loadCounts.mockResolvedValue(null)
    render(<MemoryRouter><PmStatsCardsWidget /></MemoryRouter>)
    await waitFor(() => expect(mockSupabase.from).toHaveBeenCalledWith('lessons_learned'))
    expect(mockSupabase.from.mock.calls.map((c) => c[0])).toEqual(['work_packages', 'quality_activities_view', 'checkpoint_reports', 'lessons_learned'])
    expect(mockSupabase._chain.eq).toHaveBeenCalledWith('project_id', 'proj-1')
    await waitFor(() => expect(screen.getAllByText('3')).toHaveLength(4))
  })
})
