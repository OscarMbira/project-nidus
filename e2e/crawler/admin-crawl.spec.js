/**
 * Admin crawler (v1360 S2 remaining) — sign in with TOTP and visit a bounded set of Admin sidebar pages.
 */
import { test, expect } from '../fixtures/evidence.js'
import { signInAdminApp } from '../helpers/signin.js'
import { LIMITS } from '../helpers/vitals.js'

const ADMIN_URL = process.env.E2E_ADMIN_URL || 'http://localhost:5175'
const LIMIT = Number(process.env.E2E_CRAWL_LIMIT || 12)
const CRASH = /Something went wrong|Page failed to load|Module unavailable|Unexpected Application Error/i

/**
 * Every page link in the Admin sidebar. The sidebar is an accordion (one section open, groups and sub-sections
 * collapsed), so links only exist in the page once their branch is open: open each collapsed branch in turn and
 * collect the links (v1360 S10: the old collector found none and the crawl fell back to 4 fixed routes).
 */
async function collectAdminSidebarLinks(page) {
  const nav = page.locator('aside nav').first()
  await nav.waitFor({ state: 'visible', timeout: 30_000 })
  const found = new Set()
  const collect = async () => {
    for (const href of await nav.locator('a[href]').evaluateAll((els) => els.map((a) => a.getAttribute('href')))) {
      if (href && href.startsWith('/')) found.add(href.split('#')[0])
    }
  }
  await collect()
  // Top-level sections, one at a time (opening one closes the others), then every branch inside it.
  const tops = nav.locator(':scope > div > button[aria-expanded]')
  const count = await tops.count()
  for (let i = 0; i < count; i += 1) {
    const top = tops.nth(i)
    if ((await top.getAttribute('aria-expanded')) !== 'true') await top.click()
    await page.waitForTimeout(150)
    await collect()
    const section = top.locator('xpath=..')
    const opened = new Set()
    for (let round = 0; round < 200; round += 1) {
      const closed = section.locator('button[aria-expanded="false"]')
      const labels = (await closed.allInnerTexts()).map((t) => t.trim())
      // Keyed by label: groups may close each other, so a path-based key would bounce between them.
      const next = labels.findIndex((l) => !opened.has(l))
      if (next < 0) break
      opened.add(labels[next])
      await closed.nth(next).click()
      await page.waitForTimeout(150)
      await collect()
    }
  }
  return [...found]
}

/** Problems on an Admin page: crash screen, or sent back to sign-in (v1360 S10 G1 — the page must really load). */
async function adminPageChecks(page) {
  const found = []
  const text = await page.locator('body').innerText().catch(() => '')
  if (CRASH.test(text)) found.push(`Crash screen: "${(text.match(CRASH) || [''])[0]}"`)
  if (/\/login\b/.test(new URL(page.url()).pathname)) found.push('Sent to the sign-in page (signed out or not allowed)')
  return found
}

test.describe('Admin crawl', () => {
  test('sign in with TOTP and visit sidebar pages', async ({ page, evidence }) => {
    test.setTimeout(60 * 60_000)
    const user = process.env.E2E_ADMIN_USER
    const password = process.env.E2E_ADMIN_PASSWORD
    const secret = process.env.E2E_ADMIN_TOTP_SECRET
    test.skip(!user || !password || !secret, 'Admin credentials not configured')

    await evidence.step('Admin sign-in', async () => {
      await signInAdminApp(page, { url: ADMIN_URL, user, password, secret })
    // Advisory like every Admin page below: the scan runs on whatever has loaded when sign-in ends (often the
    // home page), so a strict check here made the result depend on timing.
    }, { limitMs: LIMITS.navMs, a11y: 'advisory' })

    const all = await collectAdminSidebarLinks(page)
    expect(all.length, 'the Admin sidebar lists pages').toBeGreaterThan(0)
    const links = all.slice(0, LIMIT).map((path) => ({ path, href: path }))
    test.info().annotations.push({ type: 'note', description: `Admin sidebar: ${all.length} pages found, ${links.length} visited (E2E_CRAWL_LIMIT)` })

    for (const [i, link] of links.entries()) {
      await evidence.step(`Admin ${String(i + 1).padStart(3, '0')} ${link.path}`, async () => {
        await page.goto(`${ADMIN_URL}${link.href}`)
        await page.waitForLoadState('domcontentloaded')
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
      }, { soft: true, a11y: 'advisory', limitMs: LIMITS.pageChangeMs, check: () => adminPageChecks(page) })
    }

    // v1360 S10 G1: every visited page must have loaded without a crash screen or a bounce to sign-in.
    evidence.assertNoProblems()
  })
})
