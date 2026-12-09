/**
 * PmHealthSummaryWidget — v1360: while the figures load, the widget draws the same cards with "…"
 * figures, so the dashboard below does not jump down when they arrive (sign-in layout shift).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../../lib/CurrentProjectContext', () => ({
  useCurrentProject: () => ({ currentProjectId: 'proj-1', currentProject: { projectCode: 'PRJ-001' } }),
}))

const { getSummary } = vi.hoisted(() => ({ getSummary: vi.fn() }))
vi.mock('../../../../services/projectHealthSummaryService', () => ({ getProjectHealthSummary: getSummary }))

import PmHealthSummaryWidget from '../PmHealthSummaryWidget'

const CARDS = ['Schedule Summary', 'Cost Summary', 'RAID Summary', 'Change Summary', 'Quality Summary', 'Testing Summary', 'Resource Summary']

const SUMMARY = {
  projectHealth: { rag: 'green' },
  schedule: { rag: 'green', spi: 1.02 },
  cost: { rag: 'amber', cpi: 0.95, bac: 250000 },
  raid: { rag: 'green', risks: { total: 5 }, issues: { total: 2 } },
  change: { open: 3, pendingApproval: 1 },
  quality: { open: 4 },
  testing: { rag: null, defects: { total: 6 } },
  resources: { teamSize: 8 },
}

describe('PmHealthSummaryWidget', () => {
  beforeEach(() => vi.clearAllMocks())

  it('draws every summary card while the figures load', () => {
    getSummary.mockReturnValue(new Promise(() => {}))
    render(<MemoryRouter><PmHealthSummaryWidget /></MemoryRouter>)
    expect(screen.getByText('Project Health')).toBeInTheDocument()
    for (const title of CARDS) expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.getAllByText('…').length).toBeGreaterThanOrEqual(10)
  })

  it('fills the same cards with the loaded figures', async () => {
    getSummary.mockResolvedValue(SUMMARY)
    render(<MemoryRouter><PmHealthSummaryWidget /></MemoryRouter>)
    await waitFor(() => expect(screen.getByText('1.02')).toBeInTheDocument())
    for (const title of CARDS) expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.queryByText('…')).not.toBeInTheDocument()
    expect(screen.getByText('0.95')).toBeInTheDocument()
    expect(screen.getByText('8')).toBeInTheDocument()
    expect(getSummary).toHaveBeenCalledWith('proj-1')
  })
})
