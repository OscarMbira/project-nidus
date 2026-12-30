/**
 * v1364 — Load published (or preview) sections for a product homepage.
 * REST + anon key, same as the public header. Throws on failure (rule 26).
 */
import { sectionsForPage } from './siteSections.js'

export const PRODUCT_HOME_SLUGS = {
  platform: 'platform-home',
  simulator: 'simulator-home',
  planner: 'planner-home',
}

export const SECTION_COLUMNS =
  'id,page_slug,section_key,section_type,heading,subheading,body,primary_cta,secondary_cta,image_url,image_alt,items,sort_order,is_active'

async function getJson(url, anonKey, init) {
  const res = await fetch(url, {
    ...init,
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, ...(init?.headers || {}) },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.message || body.error || `HTTP ${res.status}`)
  }
  return res.json()
}

export async function fetchPublishedProductSections({ baseUrl, anonKey, pageSlug }) {
  if (!baseUrl || !anonKey) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set')
  const url = `${String(baseUrl).replace(/\/$/, '')}/rest/v1/site_sections?select=${encodeURIComponent(SECTION_COLUMNS)}&page_slug=eq.${encodeURIComponent(pageSlug)}`
  const rows = await getJson(url, anonKey)
  return sectionsForPage(rows, pageSlug)
}

export async function fetchPreviewProductSections({ baseUrl, anonKey, pageSlug, token }) {
  if (!baseUrl || !anonKey) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set')
  const url = `${String(baseUrl).replace(/\/$/, '')}/rest/v1/rpc/site_preview_sections`
  const rows = await getJson(url, anonKey, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token }),
  })
  return sectionsForPage(Array.isArray(rows) ? rows : [], pageSlug)
}
