// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import ProductHomeSections from '../ProductHomeSections.jsx'

afterEach(() => vi.unstubAllGlobals())

describe('ProductHomeSections', () => {
  it('renders published sections', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ([{
        page_slug: 'platform-home', section_key: 'hero', section_type: 'hero', sort_order: 10, is_active: true,
        heading: 'Run live delivery', primary_cta: { label: 'Start a free project', href: '/platform/register' },
      }]),
    })))
    render(<ProductHomeSections pageSlug="platform-home" fallback={<p>Interim</p>} />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Run live delivery' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Start a free project' }).getAttribute('href')).toBe('/platform/register')
    expect(screen.queryByText('Interim')).toBeNull()
  })

  it('shows the interim page when nothing is published', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [] })))
    render(<ProductHomeSections pageSlug="platform-home" fallback={<p>Interim homepage</p>} />)
    expect(await screen.findByText('Interim homepage')).toBeTruthy()
  })

  it('shows an error when the query fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })))
    render(<ProductHomeSections pageSlug="platform-home" fallback={<p>Interim homepage</p>} />)
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(screen.queryByText('Interim homepage')).toBeNull()
  })
})
