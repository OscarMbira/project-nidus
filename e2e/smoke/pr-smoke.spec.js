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
