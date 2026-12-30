/**
 * v1365 Slice 8 — PMO overview: count cards filter the list (rule 64), an inbound ?level= pre-filters,
 * and the page shows the module-off notice when Early Warning is not on.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const access = { available: true, loading: false }
vi.mock('@nidus/shared/hooks/useModuleAccess', () => ({ useModuleAccess: () => access, default: () => access }))
vi.mock('@nidus/shared/context/AppConfigContext.jsx', () => ({ useAppConfig: () => ({ app: 'platform', db: {} }) }))
vi.mock('@nidus/shared/hooks/useRegionalFormatSettings', () => ({ useRegionalFormatSettings: () => ({}) }))
vi.mock('@nidus/planning/context/PlanningContext.jsx', () => ({ usePlanning: () => ({ basePath: '/pm/planning', isSim: false }) }))

const ROWS = [
  { project_id: 'p1', project_code: 'PRJ-001', project_name: 'Bridge Upgrade', level: 'at_risk', at_risk_count: 2, watch_count: 0, acknowledged_count: 0, top_reason: 'Two milestones overdue' },
  { project_id: 'p2', project_code: 'PRJ-002', project_name: 'Data Centre Move', level: 'watch', at_risk_count: 0, watch_count: 1, acknowledged_count: 0, top_reason: 'Float is getting low' },
  { project_id: 'p3', project_code: 'PRJ-003', project_name: 'Office Refit', level: 'on_track', at_risk_count: 0, watch_count: 0, acknowledged_count: 0, top_reason: null },
  { project_id: 'p4', project_code: 'PRJ-004', project_name: 'Payroll Rollout', level: 'not_checked', at_risk_count: 0, watch_count: 0, acknowledged_count: 0, top_reason: null },
]
vi.mock('@nidus/shared/services/earlyWarningService', async (orig) => {
  const real = await orig()
  return { ...real, getOverview: vi.fn(async () => ROWS) }
})

import EarlyWarningOverviewPage from '../EarlyWarningOverviewPage.jsx'

const renderAt = (url = '/pmo/planning/early-warning/overview') =>
  render(<MemoryRouter initialEntries={[url]}><EarlyWarningOverviewPage /></MemoryRouter>)

describe('EarlyWarningOverviewPage', () => {
  beforeEach(() => { access.available = true; localStorage.clear() })

  it('lists every project and filters when a count card is chosen', async () => {
    renderAt()
    expect((await screen.findAllByText('Bridge Upgrade')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('Office Refit')).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /^At risk\s*1$/ }))
    await waitFor(() => expect(screen.queryAllByText('Office Refit')).toHaveLength(0))
    expect(screen.getAllByText('Bridge Upgrade').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
    await waitFor(() => expect(screen.getAllByText('Office Refit').length).toBeGreaterThan(0))
  })

  it('pre-filters from ?level=watch', async () => {
    renderAt('/pmo/planning/early-warning/overview?level=watch')
    await waitFor(() => expect(screen.getAllByText('Data Centre Move').length).toBeGreaterThan(0))
    expect(screen.queryAllByText('Bridge Upgrade')).toHaveLength(0)
  })

  it('shows the module-off notice when Early Warning is not on', () => {
    access.available = false
    renderAt()
    expect(screen.getByText(/Early Warning is not switched on/)).toBeInTheDocument()
  })
})
