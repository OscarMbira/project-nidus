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
 * Wait until the sidebar menu has finished loading: no loading bars, at least one page link, and the links and
 * section buttons unchanged for `quietMs`. A zone tab opens a new page whose sidebar loads its menu again from the
 * database; "a link exists" was already true for the old sidebar or the first rows of the new one, so a slow load
 * (Firefox owner crawl, 2026-12-09: 69 of 220 links) was read half-built (v1360 F82).
 */
export async function waitForMenuSettled(page, { timeout = 30_000, quietMs = 1_000 } = {}) {
  const nav = page.locator(NAV)
  const deadline = Date.now() + timeout
  let last = ''
  let since = Date.now()
  while (Date.now() < deadline) {
    const sig = await nav.evaluate((el) => {
      if (el.querySelector('div.animate-pulse')) return 'loading'
      const links = el.querySelectorAll('a[href]:not([href="#"])').length
      if (!links) return 'empty'
      const expanders = el.querySelectorAll('button[aria-expanded], [aria-label="Expand submenu"], a[href="#"]').length
      return `${links}/${expanders}`
    }, null, { timeout: 2_000 }).catch(() => 'gone')
    if (sig !== last) { last = sig; since = Date.now() }
    else if (!['loading', 'empty', 'gone'].includes(sig) && Date.now() - since >= quietMs) return true
    await page.waitForTimeout(200)
  }
  return false
}

/**
 * Expand every collapsed section (accordion: opening one may close another, so links are collected after each
 * click) and return [{ label, path, href }] in sidebar order.
 */
export async function collectSidebarLinks(page, { maxClicks = 400 } = {}) {
  const nav = page.locator(NAV)
  await nav.waitFor({ state: 'visible', timeout: 30_000 })
  // The menu loads from the database after the sidebar frame appears: wait until it has finished loading.
  await waitForMenuSettled(page)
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
    const before = page.url()
    await nav.locator('[role="tab"]').filter({ hasText: zone }).first().click({ timeout: 5_000 }).catch(() => {})
    // The zone's landing page mounts a new sidebar: wait for the page change, then for its menu to finish loading.
    await page.waitForURL((u) => u.href !== before, { timeout: 10_000 }).catch(() => {})
    await waitForMenuSettled(page)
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
