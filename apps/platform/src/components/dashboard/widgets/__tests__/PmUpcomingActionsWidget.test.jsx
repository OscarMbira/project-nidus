/**
 * PmUpcomingActionsWidget — a failed load (e.g. a statement timeout, v1360 G4 / F45) shows a message
 * instead of an unhandled error and a card stuck on "Loading…".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../../lib/CurrentProjectContext', () => ({
  useCurrentProject: () => ({ currentProjectId: 'proj-1' }),
}))

const { getGovernanceActions } = vi.hoisted(() => ({ getGovernanceActions: vi.fn() }))
vi.mock('../../../../services/governanceActionService', () => ({ getGovernanceActions }))

import PmUpcomingActionsWidget from '../PmUpcomingActionsWidget'

describe('PmUpcomingActionsWidget', () => {
  beforeEach(() => {
    getGovernanceActions.mockReset()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('lists pending actions for the current project', async () => {
    getGovernanceActions.mockResolvedValue([
      { action_type: 'issue', action_id: 'a1', record_label: 'Supplier delay — chase quote', due_date: '2027-01-10', view_path: null },
    ])
    render(<MemoryRouter><PmUpcomingActionsWidget /></MemoryRouter>)
    expect(await screen.findByText('Supplier delay — chase quote')).toBeInTheDocument()
    expect(getGovernanceActions).toHaveBeenCalledWith({ projectId: 'proj-1', status: 'pending', limit: 5 })
  })

  it('shows a message when the load fails, not an endless loading state', async () => {
    getGovernanceActions.mockRejectedValue({ code: '57014', message: 'canceling statement due to statement timeout' })
    render(<MemoryRouter><PmUpcomingActionsWidget /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('Upcoming actions could not be loaded')
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
  })
})
