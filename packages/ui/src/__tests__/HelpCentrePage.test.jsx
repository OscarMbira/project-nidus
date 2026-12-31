import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const listPublishedHelpArticles = vi.fn()
const listHelpCategories = vi.fn()
const searchPublishedHelpArticles = vi.fn()
const recordHelpSearchMiss = vi.fn()

vi.mock('@nidus/shared/services/helpCentreService', () => ({
  listPublishedHelpArticles: (...a) => listPublishedHelpArticles(...a),
  listHelpCategories: (...a) => listHelpCategories(...a),
  searchPublishedHelpArticles: (...a) => searchPublishedHelpArticles(...a),
  recordHelpSearchMiss: (...a) => recordHelpSearchMiss(...a),
}))

const { default: HelpCentrePage } = await import('../HelpCentrePage')

const article = {
  id: 'a1',
  slug: 'invite-a-member',
  title: 'Invite a member',
  excerpt: 'Send an invitation.',
  tags: ['app:platform', 'kind:howto'],
  help_categories: { category_name: 'How-to', slug: 'how-to' },
}

function renderHome() {
  return render(
    <MemoryRouter initialEntries={['/platform/help']}>
      <Routes>
        <Route path="/platform/help" element={<HelpCentrePage />} />
        <Route path="/platform/help/contact" element={<HelpCentrePage view="contact" />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('HelpCentrePage (v1366)', () => {
  beforeEach(() => {
    listPublishedHelpArticles.mockResolvedValue({ success: true, data: [article] })
    listHelpCategories.mockResolvedValue({ success: true, data: [{ category_name: 'How-to', slug: 'how-to' }] })
    searchPublishedHelpArticles.mockResolvedValue({ success: true, data: [] })
    recordHelpSearchMiss.mockResolvedValue({ success: true })
  })

  it('lists published articles', async () => {
    renderHome()
    expect(await screen.findByRole('heading', { name: 'Help' })).toBeInTheDocument()
    expect(await screen.findByText('Invite a member')).toBeInTheDocument()
  })

  it('offers Contact Support when search finds nothing', async () => {
    const user = userEvent.setup()
    renderHome()
    await screen.findByText('Invite a member')
    await user.type(screen.getByLabelText('Search Help'), 'zzzz-no-article')
    expect(await screen.findByText('No articles match that search.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Contact Support with this search' })).toHaveAttribute(
      'href',
      '/platform/help/contact?q=zzzz-no-article',
    )
    await waitFor(() => expect(recordHelpSearchMiss).toHaveBeenCalled())
  })

  it('shows a customer message when Help cannot load', async () => {
    listPublishedHelpArticles.mockResolvedValue({ success: false, error: 'JWT expired', data: [] })
    renderHome()
    expect(await screen.findByText(/Help is not available right now/)).toBeInTheDocument()
    expect(screen.queryByText('JWT expired')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
