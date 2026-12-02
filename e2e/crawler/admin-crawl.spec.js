/**
 * Admin crawler (v1360 S2 remaining) — sign in with TOTP and visit a bounded set of Admin sidebar pages.
 */
import { test, expect } from '../fixtures/evidence.js'
import { generateTotp } from '../helpers/totp.js'
import { LIMITS } from '../helpers/vitals.js'

const ADMIN_URL = process.env.E2E_ADMIN_URL || 'http://localhost:5175'
const LIMIT = Number(process.env.E2E_CRAWL_LIMIT || 12)

test.describe('Admin crawl', () => {
  test('sign in with TOTP and visit sidebar pages', async ({ page, evidence }) => {
    test.setTimeout(60 * 60_000)
    const user = process.env.E2E_ADMIN_USER
    const password = process.env.E2E_ADMIN_PASSWORD
    const secret = process.env.E2E_ADMIN_TOTP_SECRET
    test.skip(!user || !password || !secret, 'Admin credentials not configured')

    await evidence.step('Admin sign-in', async () => {
      await page.goto(`${ADMIN_URL}/login`)
      await page.locator('#email, input[name="email"], input[type="email"]').first().fill(user)
      await page.locator('#password, input[name="password"], input[type="password"]').first().fill(password)
      await page.getByRole('button', { name: /Sign in|Log in|Continue/i }).first().click()
      const totp = page.locator('#totp, input[name="totp"], input[name="code"], input[autocomplete="one-time-code"]').first()
      if (await totp.count()) {
        await totp.fill(generateTotp(secret))
        await page.getByRole('button', { name: /Verify|Continue|Sign in|Submit/i }).first().click()
      }
      await expect(page).not.toHaveURL(/\/login/i, { timeout: 60_000 })
    }, { soft: true, limitMs: LIMITS.navMs })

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
        await expect(page.locator('body')).toBeVisible()
      }, { soft: true, a11y: 'advisory', limitMs: LIMITS.pageChangeMs })
    }
  })
})
