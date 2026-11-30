/**
 * Read a role's rendered sidebar (v1360 S2): open every section, collect every page link, as a user would see them.
 * The rendered sidebar is the truth for a role (role grants, industry, placements, per-project switch-off), so the
 * crawler never reads the menu tables itself.
 */

const NAV = 'aside[aria-label="Sidebar navigation"]'

/** Visible text of a sidebar row, without badge counts and "[ABC]" track badges. */
export function cleanLabel(text) {
  return String(text || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b\d+\+?\s*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Only in-app pages: same origin, not "#", not sign-out, not a file download. */
export function isCrawlable(href, origin) {
  if (!href) return false
  let url
  try { url = new URL(href, origin) } catch { return false }
  if (url.origin !== new URL(origin).origin) return false
  if (url.hash && url.pathname === new URL(origin).pathname && !url.search) return false
  if (/\/(logout|sign-?out)\b/i.test(url.pathname)) return false
  if (/\.(pdf|zip|csv|xlsx?|docx?|pptx?)$/i.test(url.pathname)) return false
  return true
}

/** Path + query, which identifies a page (the same page under two menus is visited once). */
export const pageKey = (href, origin) => {
  const u = new URL(href, origin)
  return `${u.pathname.replace(/\/+$/, '') || '/'}${u.search}`
}

/**
 * Expand every collapsed section (accordion: opening one may close another, so links are collected after each
 * click) and return [{ label, path, href }] in sidebar order.
 */
export async function collectSidebarLinks(page, { maxClicks = 400 } = {}) {
  const nav = page.locator(NAV)
  await nav.waitFor({ state: 'visible', timeout: 30_000 })
  // The menu loads from the database after the sidebar frame appears: wait for its first page link.
  await nav.locator('a[href]:not([href="#"])').first().waitFor({ state: 'attached', timeout: 30_000 }).catch(() => {})
  const origin = new URL(page.url()).origin
  const links = new Map()
  const clicked = new Set()

  const harvest = async () => {
    const rows = await nav.locator('a[href]').evaluateAll((els) => els.map((a) => ({ href: a.getAttribute('href'), text: a.innerText })))
    for (const r of rows) {
      if (!isCrawlable(r.href, origin)) continue
      const key = pageKey(r.href, origin)
      if (!links.has(key)) links.set(key, { label: cleanLabel(r.text), path: key, href: new URL(r.href, origin).toString() })
    }
  }

  const EXPANDERS = 'button[aria-expanded="false"], [aria-label="Expand submenu"], a[href="#"]'
  const expandAll = async (zone) => {
    await harvest()
    for (let i = 0; i < maxClicks; i += 1) {
      // Collapsed section buttons, "Expand submenu" chevrons, and section rows linking to "#".
      const candidates = await nav.locator(EXPANDERS).evaluateAll((els) =>
        els.map((el, idx) => ({ idx, key: `${el.tagName}:${(el.closest('a,button')?.innerText || el.innerText || '').trim()}` })))
      const next = candidates.find((c) => !clicked.has(`${zone}|${c.key}`))
      if (!next) break
      clicked.add(`${zone}|${next.key}`)
      await nav.locator(EXPANDERS).nth(next.idx).click({ timeout: 5_000 }).catch(() => {})
      await page.waitForTimeout(150)
      await harvest()
    }
  }

  await expandAll('start')
  // Zone tabs (v982: My Work / Delivery / Organisation) each swap the whole menu, and may navigate to the zone's
  // landing page: open every zone and read it too.
  const zoneNames = await nav.locator('[role="tab"]').evaluateAll((els) => els.map((el) => el.innerText.trim()).filter(Boolean))
  for (const zone of zoneNames) {
    await nav.locator('[role="tab"]').filter({ hasText: zone }).first().click({ timeout: 5_000 }).catch(() => {})
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
    await nav.locator('a[href]:not([href="#"])').first().waitFor({ state: 'attached', timeout: 15_000 }).catch(() => {})
    await expandAll(zone)
  }
  return [...links.values()]
}

/** In-app page links in the page header (the Simulator's main navigation: Scenarios, My Simulations, …). */
export async function collectHeaderLinks(page) {
  const origin = new URL(page.url()).origin
  const rows = await page.locator('header a[href]').evaluateAll((els) => els.map((a) => ({ href: a.getAttribute('href'), text: a.innerText })))
  const links = new Map()
  for (const r of rows) {
    if (!isCrawlable(r.href, origin)) continue
    const key = pageKey(r.href, origin)
    if (!links.has(key)) links.set(key, { label: cleanLabel(r.text), path: key, href: new URL(r.href, origin).toString() })
  }
  return [...links.values()]
}
