import { test, expect } from '../fixtures/evidence.js'
import { LOGIN_PATHS, credentials, hasCredentials, skipWithoutCredentials } from '../helpers/env.js'
import { fillLogin, submitPlatformLogin, expectValidationOrNoSuccess } from '../helpers/forms.js'
import { BUDGETS, assertWithinBudget } from '../fixtures/budgets.js'

test.describe('PR smoke', () => {
  test('login + empty create validation smoke', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'PR smoke')

    const t0 = Date.now()
    await page.goto(LOGIN_PATHS.platform)
    await evidence.stepScreenshot('PR-01-login')
    const { email, password } = credentials('E2E_PLATFORM')
    await fillLogin(page, email, password)
    await submitPlatformLogin(page)
    await expect(page.locator('nav, [data-sidebar], aside').first()).toBeVisible({ timeout: 45_000 })
    assertWithinBudget(Date.now() - t0, BUDGETS.authShellMs, 'auth shell')
    await evidence.stepScreenshot('PR-02-shell')
    evidence.assertNoPageErrors()

    // Prefer projects create; fall back to risks create path if create project not reachable
    const createPath = process.env.E2E_SMOKE_CREATE_PATH || '/platform/projects/create'
    await page.goto(createPath)
    await evidence.stepScreenshot('PR-03-create-form')
    const save = page.getByRole('button', { name: /^(Save|Create|Submit)$/i }).or(page.locator('button[type="submit"]')).first()
    if (await save.count()) {
      await save.click()
      await expectValidationOrNoSuccess(page)
      await evidence.stepScreenshot('PR-04-validation')
    }
    evidence.assertNoPageErrors()
  })
})

// v1360 S10 G2: with the app's service worker active, a reload / deep link must load the app, not the offline page
// (the worker's navigateFallback used to be offline.html, which answered every page load). No sign-in needed.
test.describe('PWA reload with the service worker active', () => {
  test.use({ serviceWorkers: 'allow' })

  test('reload and deep link load the app, not the offline page', async ({ page }) => {
    await page.goto(LOGIN_PATHS.platform)
    // Wait until the worker controls this page (clientsClaim) — only then are page loads served by it.
    // Vite `dev` often never claims clients; production/preview builds do. Always assert no offline shell.
    const controlled = await page.waitForFunction(
      () => 'serviceWorker' in navigator && navigator.serviceWorker.controller !== null,
      null,
      { timeout: 15_000 },
    ).then(() => true).catch(() => false)
    if (process.env.E2E_SERVE !== 'dev') {
      expect(controlled, 'the app service worker should take control of the page (PWA, rule 39)').toBe(true)
    }

    for (const target of [LOGIN_PATHS.platform, '/platform/dashboard']) {
      await page.goto(target)
      await expect(page.getByText(/You are offline/i)).toHaveCount(0, { timeout: 5_000 })
      await expect(page.locator('#root > *').first(), `the app should render for ${target}`).toBeVisible({ timeout: 30_000 })
    }
  })
})
