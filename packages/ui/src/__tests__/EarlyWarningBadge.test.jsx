/** v1365 — early-warning level chip: one label per level, nothing without a level, optional link. */
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import EarlyWarningBadge from '../EarlyWarningBadge.jsx'

describe('EarlyWarningBadge', () => {
  it('shows each level', () => {
    const { rerender } = render(<EarlyWarningBadge level="at_risk" />)
    expect(screen.getByText('At risk')).toBeInTheDocument()
    rerender(<EarlyWarningBadge level="watch" />)
    expect(screen.getByText('Watch')).toBeInTheDocument()
    rerender(<EarlyWarningBadge level="on_track" />)
    expect(screen.getByText('On track')).toBeInTheDocument()
  })

  it('renders nothing without a known level', () => {
    const { container } = render(<EarlyWarningBadge level={null} />)
    expect(container).toBeEmptyDOMElement()
    const other = render(<EarlyWarningBadge level="not_checked" />)
    expect(other.container).toBeEmptyDOMElement()
  })

  it('links to the Early Warning page when given a path', () => {
    render(<MemoryRouter><EarlyWarningBadge level="watch" to="/pm/planning/early-warning?projectId=PRJ-001" /></MemoryRouter>)
    expect(screen.getByRole('link')).toHaveAttribute('href', '/pm/planning/early-warning?projectId=PRJ-001')
  })
})
