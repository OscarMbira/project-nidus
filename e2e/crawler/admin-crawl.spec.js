/**
 * Admin crawler (v1360 S2 remaining) — sign in with TOTP and visit a bounded set of Admin sidebar pages.
 */
import { test, expect } from '../fixtures/evidence.js'
import { signInAdminApp } from '../helpers/signin.js'
import { LIMITS } from '../helpers/vitals.js'

const ADMIN_URL = process.env.E2E_ADMIN_URL || 'http://localhost:5175'
const LIMIT = Number(process.env.E2E_CRAWL_LIMIT || 12)
const CRASH = /Something went wrong|Page failed to load|Module unavailable|Unexpected Application Error/i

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
    }, { limitMs: LIMITS.navMs })

    const links = await page.locator('aside a[href], nav a[href]').evaluateAll((els) =>
      [...new Set(els.map((a) => a.getAttribute('href')).filter((h) => h && h.startsWith('/')))]
        .slice(0, Number(process.env.E2E_CRAWL_LIMIT || 12))
        .map((path) => ({ path, href: path })),
    ).catch(() => [])

    if (!links.length) {
      // Fallback sample Admin routes
      for (const path of ['/', '/system/feature-flags', '/system/background-jobs', '/organisations'].slice(0, LIMIT)) {
        links.push({ path, href: path })
      }
    }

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
