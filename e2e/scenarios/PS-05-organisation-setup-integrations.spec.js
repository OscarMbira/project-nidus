/**
 * PS-05 — Organisation setup, integrations, Admin — v1360 S7.
 */
import { test, expect } from '../fixtures/evidence.js'
import { LIMITS } from '../helpers/vitals.js'
import {
  signInAs,
  signInLearner,
  dismissOverlays,
  goMenuOrUrl,
  mustSee,
  mustClick,
} from './helpers.js'
import { generateTotp } from '../helpers/totp.js'

async function signInOwner(page) {
  await signInAs(page, 'owner')
  await dismissOverlays(page)
}

async function signInAdmin(page) {
  const url = process.env.E2E_ADMIN_URL || 'http://localhost:5175'
  const user = process.env.E2E_ADMIN_USER
  const password = process.env.E2E_ADMIN_PASSWORD
  const secret = process.env.E2E_ADMIN_TOTP_SECRET
  test.skip(!user || !password || !secret, 'Set E2E_ADMIN_USER / PASSWORD / TOTP_SECRET')
  await page.goto(`${url}/login`)
  await page.locator('#email, input[name="email"], input[type="email"]').first().fill(user)
  await page.locator('#password, input[name="password"], input[type="password"]').first().fill(password)
  await page.getByRole('button', { name: /Sign in|Log in|Continue/i }).first().click()
  // TOTP step when shown
  const totp = page.locator('#totp, input[name="totp"], input[name="code"], input[autocomplete="one-time-code"]').first()
  if (await totp.count()) {
    const token = generateTotp(secret)
    await totp.fill(token)
    await page.getByRole('button', { name: /Verify|Continue|Sign in|Submit/i }).first().click()
  }
  await expect(page).not.toHaveURL(/\/login/i, { timeout: 45_000 })
}

test.describe('PS-05 Organisation setup and integrations', () => {
  test('regional settings, branding, integrations, Admin, Simulator, Planner', async ({ page, evidence, browser }) => {
    test.setTimeout(30 * 60_000)

    await evidence.step('PS05-01 regional settings', async () => {
      await signInOwner(page)
      await goMenuOrUrl(page, 'Organisation › Regional & Format Settings', '/platform/settings/regional-format')
      await mustSee(page.locator('body'), 'regional settings')
    }, { a11y: 'advisory', soft: true, limitMs: LIMITS.navMs })

    await evidence.step('PS05-02 branding', async () => {
      await goMenuOrUrl(page, 'Organisation › Branding', '/platform/settings/branding')
      await mustSee(page.locator('body'), 'branding page')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-03 manage roles', async () => {
      await goMenuOrUrl(page, 'Organisation › Manage Roles', '/platform/admin/manage-roles')
      await mustSee(page.locator('body'), 'manage roles')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-06 API keys page', async () => {
      await goMenuOrUrl(page, 'Integrations › API keys', '/platform/integrations/api-keys')
      await mustSee(page.locator('body'), 'API keys')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-07 webhooks page', async () => {
      await goMenuOrUrl(page, 'Integrations › Webhooks', '/platform/integrations/webhooks')
      await mustSee(page.locator('body'), 'webhooks')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-08 SSO page', async () => {
      await goMenuOrUrl(page, 'Integrations › Single sign-on', '/platform/integrations/sso')
      await mustSee(page.locator('body'), 'SSO')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-10 data export page', async () => {
      await goMenuOrUrl(page, 'Organisation › Data export & deletion', '/platform/organisation/data')
      await mustSee(page.locator('body'), 'data rights page')
    }, { a11y: 'advisory', soft: true })

    await evidence.step('PS05-12 Admin sign-in with TOTP', async () => {
      const adminUrl = process.env.E2E_ADMIN_URL || 'http://localhost:5175'
      const ctx = await browser.newContext({ baseURL: adminUrl, serviceWorkers: 'block' })
      const ap = await ctx.newPage()
      try {
        await signInAdmin(ap)
        await mustSee(ap.locator('body'), 'Admin app')
      } catch (e) {
        // Admin shell may not be running in this batch — record and continue
        test.info().annotations.push({ type: 'note', description: `Admin blocked: ${String(e.message || e).slice(0, 200)}` })
        throw e
      } finally {
        await ctx.close()
      }
    }, { soft: true, a11y: 'advisory' })

    await evidence.step('PS05-14 Simulator learner', async () => {
      const simUrl = process.env.E2E_SIMULATOR_URL || 'http://localhost:5174'
      const ctx = await browser.newContext({ baseURL: simUrl, serviceWorkers: 'block' })
      const sp = await ctx.newPage()
      await signInLearner(sp)
      await mustSee(sp.locator('body'), 'simulator')
      await ctx.close()
    }, { soft: true, a11y: 'advisory' })

    await evidence.step('PS05-15 Planner sign-in', async () => {
      const plannerUrl = process.env.E2E_PLANNER_URL || 'http://localhost:5176'
      const ctx = await browser.newContext({ baseURL: plannerUrl, serviceWorkers: 'block' })
      const pp = await ctx.newPage()
      await signInAs(pp, 'planner', { path: '/login', button: /Sign in/i })
      await mustSee(pp.locator('body'), 'planner')
      await ctx.close()
    }, { soft: true, a11y: 'advisory' })

    void mustClick
  })
})
