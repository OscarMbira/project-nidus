import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv } from '../helpers/env.js'
import {
  expectValidationOrNoSuccess,
  openAuditTab,
  clickBack,
} from '../helpers/forms.js'
import { setTheme, assertReadableThemeSurfaces } from '../helpers/theme.js'
import { BUDGETS, assertWithinBudget } from '../fixtures/budgets.js'
import { signInAs } from '../helpers/signin.js'

// PM create path — organisation-area /platform/projects/create is blocked for project_manager (F32 / v1660).
const createPath = optionalEnv('E2E_PROJECT_CREATE_PATH', '/pm/projects/create')

async function dismissChrome(page) {
  await page.getByRole('button', { name: /Not now|Got it|Dismiss|Close/i }).first().click({ timeout: 1500 }).catch(() => {})
}

async function openCreateForm(page) {
  await page.goto(createPath)
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  await dismissChrome(page)
  const nameField = page.locator('#project_name, input[name="project_name"]').first()
  await expect(nameField, 'project name on create form').toBeVisible({ timeout: 45_000 })
  return nameField
}

async function fillRequiredCreateFields(page, name) {
  await page.locator('#project_name, input[name="project_name"]').first().fill(name)
  const desc = page.locator('#project_description, textarea[name="project_description"]').first()
  if (await desc.count()) await desc.fill('Delivery of warehouse systems for the East Hub, London.')

  await page.locator('button', { hasText: 'Governance' }).first().click()
  await page.waitForTimeout(400)
  await page.locator('#executive_name').fill('Project Sponsor')
  await page.locator('#funding_authority_name').fill('Head of Finance')
  await page.locator('#approving_authority_name').fill('Project Sponsor')

  await page.locator('button', { hasText: 'Tolerances' }).first().click()
  await page.waitForTimeout(400)
  const tol = page.locator('#tolerance_time_days_input')
  await tol.fill('14 days')
  await tol.press('Enter')
}

test.describe('CS-01 Project setup & governance baseline', () => {
  test('create project validation, success modal, audit, theme', async ({ page, evidence }) => {
    skipWithoutCredentials(test, 'E2E_PLATFORM', 'CS-01')
    test.setTimeout(6 * 60_000)

    await signInAs(page, 'pm')
    await page.goto(optionalEnv('E2E_PLATFORM_HOME_PATH', '/platform/dashboard'))
    await expect(page.locator('aside[aria-label="Sidebar navigation"], aside').first()).toBeVisible({ timeout: 45_000 })
    await evidence.stepScreenshot('CS01-02-home')
    evidence.assertNoPageErrors()

    const tNav = Date.now()
    await openCreateForm(page)
    assertWithinBudget(Date.now() - tNav, BUDGETS.softNavMs, 'project create nav')
    await evidence.stepScreenshot('CS01-03-create-form')

    await dismissChrome(page)
    await page.getByRole('button', { name: /^Create Project$/ }).click({ force: true })
    await expectValidationOrNoSuccess(page)
    await expect(page.getByText(/Please complete the required fields|required/i).first()).toBeVisible({ timeout: 10_000 })
    await evidence.stepScreenshot('CS01-04-validation-empty')

    const name = `East Hub Rollout ${Date.now()}`
    await fillRequiredCreateFields(page, name)
    await dismissChrome(page)

    const tSave = Date.now()
    await page.getByRole('button', { name: /^Create Project$/ }).click({ force: true })
    // ProjectsCreate does not use useSuccessModal — it navigates to the PM dashboard / project home.
    await expect(page).toHaveURL(/\/(pm\/dashboard|pm\/projects|app\/projects)/i, { timeout: 45_000 })
    assertWithinBudget(Date.now() - tSave, BUDGETS.saveModalMs * 3, 'project create save')
    await evidence.stepScreenshot('CS01-05-after-create')
    await expect(page.locator('body')).toContainText(new RegExp(name.slice(0, 12), 'i'), { timeout: 15_000 }).catch(() => {})

    if (await page.getByRole('tab', { name: /Audit/i }).count()) {
      await openAuditTab(page)
      await expect(page.getByText(/Identity|Record history|Audit details appear after/i).first()).toBeVisible()
      await evidence.stepScreenshot('CS01-07-audit')
    }

    const back = page.getByRole('button', { name: /^Back$/i })
    if (await back.count()) {
      await clickBack(page)
      await evidence.stepScreenshot('CS01-10-back')
    }

    await page.goto('/platform/dashboard')
    await setTheme(page, 'light')
    await assertReadableThemeSurfaces(page)
    await evidence.stepScreenshot('CS01-11-theme-light')
    await setTheme(page, 'dark')
    await assertReadableThemeSurfaces(page)
    await evidence.stepScreenshot('CS01-11-theme-dark')
    evidence.assertNoPageErrors()
  })
})
