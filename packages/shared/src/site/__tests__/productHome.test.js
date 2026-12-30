import { describe, it, expect, vi, afterEach } from 'vitest'
import { PRODUCT_HOME_SLUGS, fetchPublishedProductSections } from '../productHome.js'

afterEach(() => vi.unstubAllGlobals())

describe('product home slugs', () => {
  it('names the three product homepage pages', () => {
    expect(PRODUCT_HOME_SLUGS).toEqual({
      platform: 'platform-home',
      simulator: 'simulator-home',
      planner: 'planner-home',
    })
  })
})

describe('fetchPublishedProductSections', () => {
  it('returns only that page, in order', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ([
        { page_slug: 'platform-home', section_key: 'faq', section_type: 'faq', sort_order: 20, is_active: true, items: [{ title: 'Q', text: 'A' }] },
        { page_slug: 'platform-home', section_key: 'hero', section_type: 'hero', sort_order: 10, is_active: true, heading: 'Hello' },
        { page_slug: 'simulator-home', section_key: 'hero', section_type: 'hero', sort_order: 10, is_active: true, heading: 'Other' },
      ]),
    })))
    const rows = await fetchPublishedProductSections({
      baseUrl: 'https://example.supabase.co',
      anonKey: 'anon',
      pageSlug: 'platform-home',
    })
    expect(rows.map((r) => r.section_key)).toEqual(['hero', 'faq'])
  })

  it('throws when the query fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })))
    await expect(fetchPublishedProductSections({
      baseUrl: 'https://example.supabase.co',
      anonKey: 'anon',
      pageSlug: 'platform-home',
    })).rejects.toThrow()
  })
})
